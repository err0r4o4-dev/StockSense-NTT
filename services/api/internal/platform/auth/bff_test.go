package auth

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// An expired/consumed code must be recoverable without treating it as an outage.
// Provider bodies and transport errors must never leak credentials into logs.
func TestCallbackTokenFailures(t *testing.T) {
	for _, tc := range []struct {
		name, body, reason         string
		providerStatus, wantStatus int
		clearState                 bool
	}{
		{"expired code", `{"error":"invalid_grant","error_description":"private-provider-detail"}`, "invalid_grant", 400, 400, true},
		{"client configuration", `{"error":"invalid_client","error_description":"private-provider-detail"}`, "invalid_client", 400, 502, false},
		{"provider outage", `private-provider-detail`, "rejected", 503, 502, false},
		{"unknown provider error", `{"error":"private-provider-detail"}`, "rejected", 400, 502, false},
		{"malformed success", `{"access_token":"private-access-token","expires_in":0}`, "invalid_response", 200, 502, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.Method != http.MethodPost || r.URL.Path != "/oauth2/token" {
					t.Error("wrong token endpoint request")
				}
				if err := r.ParseForm(); err != nil {
					t.Fatal(err)
				}
				if r.Form.Get("code") != "private-code" || r.Form.Get("code_verifier") != "private-verifier" || r.Form.Get("redirect_uri") != "http://app.example/auth/callback" {
					t.Error("code exchange lost its code, PKCE verifier or redirect URI")
				}
				w.WriteHeader(tc.providerStatus)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer provider.Close()
			svc, err := New(Config{Issuer: "https://issuer.example/pool", ClientID: "client", BaseURL: "http://app.example", CognitoDomain: provider.URL, SessionSecret: []byte(strings.Repeat("s", 32)), SessionStore: newMemoryStore()})
			if err != nil {
				t.Fatal(err)
			}
			signed, err := svc.signState(loginState{State: "private-state", Verifier: "private-verifier", ExpiresAt: time.Now().Add(time.Minute).Unix()})
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodGet, "/auth/callback?code=private-code&state=private-state", nil)
			request.AddCookie(&http.Cookie{Name: svc.stateCookieName(), Value: signed})
			var logs bytes.Buffer
			previous := slog.Default()
			slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
			defer slog.SetDefault(previous)
			response := httptest.NewRecorder()
			svc.callback(response, request)
			if response.Code != tc.wantStatus {
				t.Errorf("status = %d, want %d", response.Code, tc.wantStatus)
			}
			if calls != 1 {
				t.Errorf("code exchange attempted %d times; must not retry single-use codes", calls)
			}
			cleared := false
			for _, cookie := range response.Result().Cookies() {
				if cookie.Name == svc.cookieName {
					t.Error("failed login issued a session cookie")
				}
				if cookie.Name == svc.stateCookieName() && cookie.Path == "/auth/callback" && cookie.MaxAge < 0 {
					cleared = true
				}
			}
			if cleared != tc.clearState {
				t.Errorf("state cookie cleared = %v, want %v", cleared, tc.clearState)
			}
			if tc.clearState && !strings.Contains(response.Body.String(), "/auth/login") {
				t.Error("expired code response must tell user how to restart login")
			}
			var entry map[string]any
			if err := json.Unmarshal(logs.Bytes(), &entry); err != nil {
				t.Errorf("missing structured failure diagnostic: %v", err)
			}
			if entry["reason"] != tc.reason || entry["status"] != float64(tc.providerStatus) {
				t.Errorf("diagnostic = %v", entry)
			}
			for _, secret := range []string{"private-code", "private-state", "private-verifier", "private-provider-detail", "private-access-token", signed} {
				if strings.Contains(logs.String()+response.Body.String(), secret) {
					t.Error("failure disclosed sensitive input")
				}
			}
		})
	}
}

func TestCallbackCreatesSessionOnlyForVerifiedToken(t *testing.T) {
	key := testKey(t)
	for _, valid := range []bool{true, false} {
		t.Run(map[bool]string{true: "verified", false: "expired"}[valid], func(t *testing.T) {
			expires := time.Now().Add(time.Hour)
			if !valid {
				expires = time.Now().Add(-time.Hour)
			}
			token := testToken(t, key, map[string]any{"iss": "https://issuer.example/pool", "client_id": "client", "token_use": "access", "sub": "person", "exp": expires.Unix()})
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/jwks" {
					_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(&key.PublicKey, "key-1")}})
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"access_token": token, "refresh_token": "private-refresh-token", "expires_in": 3600})
			}))
			defer provider.Close()
			store := newMemoryStore()
			svc, err := New(Config{Issuer: "https://issuer.example/pool", ClientID: "client", BaseURL: "https://app.example", CognitoDomain: provider.URL, JWKSURL: provider.URL + "/jwks", SessionSecret: []byte(strings.Repeat("s", 32)), SessionStore: store})
			if err != nil {
				t.Fatal(err)
			}
			login := httptest.NewRecorder()
			svc.login(login, httptest.NewRequest(http.MethodGet, "/auth/login", nil))
			authorization, err := url.Parse(login.Header().Get("Location"))
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodGet, "/auth/callback?code=test-code&state="+authorization.Query().Get("state"), nil)
			request.AddCookie(login.Result().Cookies()[0])
			response := httptest.NewRecorder()
			svc.callback(response, request)
			if !valid {
				if response.Code != 401 || len(store.sessions) != 0 || len(response.Result().Cookies()) != 0 {
					t.Fatal("invalid token created a session")
				}
				return
			}
			if response.Code != 302 || response.Header().Get("Location") != "https://app.example/" {
				t.Fatalf("valid login status=%d", response.Code)
			}
			cookies := response.Result().Cookies()
			if len(cookies) != 2 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteLaxMode {
				t.Fatal("session cookie lost security attributes")
			}
			session, ok, err := store.Get(request.Context(), cookies[0].Value)
			if err != nil || !ok || session.Subject != "person" || session.RefreshToken != "private-refresh-token" {
				t.Fatal("verified session was not persisted")
			}
			if !session.AccessExpiresAt.Equal(expires.Truncate(time.Second)) {
				t.Fatal("session expiry did not come from verified JWT")
			}
		})
	}
}
