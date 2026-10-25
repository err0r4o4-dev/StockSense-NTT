package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
)

type retryableDeleteStore struct {
	*memoryStore
	failDelete bool
}

func (s *retryableDeleteStore) Delete(ctx context.Context, id string) error {
	if s.failDelete {
		return errors.New("session store unavailable")
	}
	return s.memoryStore.Delete(ctx, id)
}

func TestMiddlewareAcceptsVerifiedCognitoAccessToken(t *testing.T) {
	key := testKey(t)
	issuer := "https://cognito-idp.ap-southeast-1.amazonaws.com/pool"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/jwks" {
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()

	svc, err := New(Config{Issuer: issuer, ClientID: "client", JWKSURL: server.URL + "/jwks", BaseURL: "https://app.example", CognitoDomain: "https://cognito.example", SessionSecret: []byte(strings.Repeat("s", 32)), RequiredScopes: []string{"inventory.read"}, SessionStore: newMemoryStore()})
	if err != nil {
		t.Fatal(err)
	}
	token := testToken(t, key, map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "scope": "inventory.read", "exp": time.Now().Add(time.Minute).Unix()})

	protected := svc.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := Subject(r.Context()); got != "person-1" {
			t.Fatalf("Subject() = %q", got)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	protected.ServeHTTP(response, req)

	if response.Code != http.StatusNoContent {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestReauthenticateRequiresTheSameCurrentSessionSubject(t *testing.T) {
	store := newMemoryStore()
	svc, err := New(Config{Issuer: "https://issuer.example/pool", ClientID: "client", BaseURL: "https://app.example", CognitoDomain: "https://cognito.example", SessionSecret: []byte(strings.Repeat("s", 32)), SessionStore: store})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Create(context.Background(), Session{ID: "session-id", Subject: "person-1", AccessExpiresAt: time.Now().Add(time.Minute), ExpiresAt: time.Now().Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
	request.AddCookie(&http.Cookie{Name: svc.cookieName, Value: "session-id"})
	if status := svc.Reauthenticate(request, "person-1"); status != 0 {
		t.Fatalf("valid stream reauthentication status = %d", status)
	}
	if status := svc.Reauthenticate(request, "person-2"); status != http.StatusUnauthorized {
		t.Fatalf("changed subject status = %d, want 401", status)
	}
	if err := store.Delete(context.Background(), "session-id"); err != nil {
		t.Fatal(err)
	}
	if status := svc.Reauthenticate(request, "person-1"); status != http.StatusUnauthorized {
		t.Fatalf("revoked session status = %d, want 401", status)
	}
}

func TestMiddlewareRejectsAccessTokenWithoutConfiguredScope(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()
	svc, err := New(Config{Issuer: issuer, ClientID: "client", JWKSURL: server.URL, BaseURL: "https://app.example", CognitoDomain: "https://cognito.example", SessionSecret: []byte(strings.Repeat("s", 32)), RequiredScopes: []string{"inventory.write"}, SessionStore: newMemoryStore()})
	if err != nil {
		t.Fatal(err)
	}
	token := testToken(t, key, map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "scope": "inventory.read", "exp": time.Now().Add(time.Minute).Unix()})
	response := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil).WithContext(context.Background())
	req.Header.Set("Authorization", "Bearer "+token)
	svc.Middleware(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Fatal("handler must not run") })).ServeHTTP(response, req)

	if response.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestLogoutRejectsCrossOriginAndClearsSameOriginSession(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()
	store := &retryableDeleteStore{memoryStore: newMemoryStore(), failDelete: true}
	svc, err := New(Config{Issuer: issuer, ClientID: "client", JWKSURL: server.URL, BaseURL: "https://app.example", CognitoDomain: "https://cognito.example", SessionSecret: []byte(strings.Repeat("s", 32)), SessionStore: store})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.sessions.Create(context.Background(), Session{ID: "session-id", Subject: "person-1", AccessExpiresAt: time.Now().Add(time.Minute)}); err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	svc.RegisterRoutes(router)

	crossOrigin := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	crossOrigin.Header.Set("Origin", "https://attacker.example")
	crossOrigin.AddCookie(&http.Cookie{Name: svc.cookieName, Value: "session-id"})
	crossResponse := httptest.NewRecorder()
	router.ServeHTTP(crossResponse, crossOrigin)
	if crossResponse.Code != http.StatusForbidden {
		t.Fatalf("cross-origin status = %d", crossResponse.Code)
	}

	logout := func() *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
		request.Header.Set("Origin", "https://app.example")
		request.AddCookie(&http.Cookie{Name: svc.cookieName, Value: "session-id"})
		response := httptest.NewRecorder()
		router.ServeHTTP(response, request)
		return response
	}
	failed := logout()
	if failed.Code != http.StatusServiceUnavailable {
		t.Fatalf("failed logout status = %d", failed.Code)
	}
	if cookies := failed.Result().Cookies(); len(cookies) != 0 {
		t.Fatalf("failed logout cleared cookies: %+v", cookies)
	}
	if _, ok, err := svc.sessions.Get(context.Background(), "session-id"); err != nil || !ok {
		t.Fatalf("session was not retained after failed logout: ok=%v err=%v", ok, err)
	}

	store.failDelete = false
	sameOrigin := logout()
	if sameOrigin.Code != http.StatusNoContent {
		t.Fatalf("retried logout status = %d", sameOrigin.Code)
	}
	if cookies := sameOrigin.Result().Cookies(); len(cookies) != 1 || cookies[0].MaxAge >= 0 {
		t.Fatalf("retried logout did not clear the session cookie: %+v", cookies)
	}
	if _, ok, err := svc.sessions.Get(context.Background(), "session-id"); err != nil || ok {
		t.Fatalf("session was not deleted after retry: ok=%v err=%v", ok, err)
	}
}

func TestMiddlewareRejectsCookieAuthenticatedUnsafeAPIRequestWithoutTrustedOrigin(t *testing.T) {
	svc, err := New(Config{
		Issuer: "https://issuer.example/pool", ClientID: "client", JWKSURL: "https://issuer.example/jwks",
		BaseURL: "https://app.example", CognitoDomain: "https://cognito.example", SessionSecret: []byte(strings.Repeat("s", 32)),
		SessionStore: newMemoryStore(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.sessions.Create(context.Background(), Session{ID: "cookie-session", Subject: "person-1", AccessExpiresAt: time.Now().Add(time.Minute), ExpiresAt: time.Now().Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/v1/inventory/adjustments", nil)
	request.AddCookie(&http.Cookie{Name: svc.cookieName, Value: "cookie-session"})
	response := httptest.NewRecorder()
	svc.Middleware(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Fatal("handler must not run") })).ServeHTTP(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
}

func TestVerifierThrottlesUnknownKIDRefreshWithoutBlockingCachedKey(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()
	verifier := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Minute)
	claims := map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": time.Now().Add(time.Minute).Unix()}
	valid := testTokenWithKID(t, key, "key-1", claims)
	unknown := testTokenWithKID(t, key, "rotating-key", claims)
	if _, err := verifier.Verify(context.Background(), valid); err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.Verify(context.Background(), unknown); err == nil {
		t.Fatal("unknown key was accepted")
	}
	if _, err := verifier.Verify(context.Background(), unknown); err == nil {
		t.Fatal("unknown key was accepted")
	}
	if requests != 2 {
		t.Fatalf("JWKS requests = %d, want 2", requests)
	}
	if _, err := verifier.Verify(context.Background(), valid); err != nil {
		t.Fatal(err)
	}
	if requests != 2 {
		t.Fatalf("cached valid key triggered JWKS request: %d", requests)
	}
}

func TestVerifierReturnsSignedJWTExpiry(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()
	want := time.Now().Add(90 * time.Second).Truncate(time.Second)
	token := testToken(t, key, map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": want.Unix()})
	_, got, err := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Minute).verify(context.Background(), token)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Equal(want) {
		t.Fatalf("JWT expiry = %s, want %s", got, want)
	}
}

func TestVerifierGloballyThrottlesDistinctUnknownKIDsAfterRotationRefresh(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
	}))
	defer server.Close()
	verifier := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Minute)
	claims := map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": time.Now().Add(time.Minute).Unix()}
	if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, "key-1", claims)); err != nil {
		t.Fatal(err)
	}
	for _, kid := range []string{"rotating-1", "rotating-2", "rotating-3", "rotating-4"} {
		if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, kid, claims)); err == nil {
			t.Fatalf("unknown key %q was accepted", kid)
		}
	}
	if requests != 2 {
		t.Fatalf("JWKS requests = %d, want 2", requests)
	}
}

func TestVerifierThrottlesJWKSFailuresForUnknownKIDs(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if requests == 1 {
			_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
			return
		}
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()
	verifier := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Minute)
	claims := map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": time.Now().Add(time.Minute).Unix()}
	if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, "key-1", claims)); err != nil {
		t.Fatal(err)
	}
	for _, kid := range []string{"unavailable-1", "unavailable-2", "unavailable-3"} {
		if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, kid, claims)); err == nil {
			t.Fatalf("unknown key %q was accepted", kid)
		}
	}
	if requests != 2 {
		t.Fatalf("JWKS requests = %d, want 2", requests)
	}
}

func TestVerifierThrottlesColdJWKSFailures(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { requests++; w.WriteHeader(http.StatusServiceUnavailable) }))
	defer server.Close()
	verifier := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Minute)
	claims := map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": time.Now().Add(time.Minute).Unix()}
	for _, kid := range []string{"cold-1", "cold-2", "cold-3"} {
		if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, kid, claims)); err == nil {
			t.Fatalf("key %q was accepted", kid)
		}
	}
	if requests != 1 {
		t.Fatalf("JWKS requests = %d, want 1", requests)
	}
}

func TestVerifierThrottlesExpiredJWKSFailuresWhileUsingWarmCachedKeys(t *testing.T) {
	key := testKey(t)
	issuer := "https://issuer.example/pool"
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if requests == 1 {
			_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{testJWK(key.Public().(*rsa.PublicKey), "key-1")}})
			return
		}
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()
	verifier := newVerifier(issuer, "client", server.URL, nil, server.Client(), time.Nanosecond)
	claims := map[string]any{"iss": issuer, "client_id": "client", "token_use": "access", "sub": "person-1", "exp": time.Now().Add(time.Minute).Unix()}
	valid := testTokenWithKID(t, key, "key-1", claims)
	if _, err := verifier.Verify(context.Background(), valid); err != nil {
		t.Fatal(err)
	}
	time.Sleep(time.Millisecond)
	for _, kid := range []string{"expired-1", "expired-2"} {
		if _, err := verifier.Verify(context.Background(), testTokenWithKID(t, key, kid, claims)); err == nil {
			t.Fatalf("key %q was accepted", kid)
		}
	}
	if requests != 2 {
		t.Fatalf("JWKS requests = %d, want 2", requests)
	}
	if _, err := verifier.Verify(context.Background(), valid); err != nil {
		t.Fatal(err)
	}
	if requests != 2 {
		t.Fatalf("warm cached key retried JWKS: %d", requests)
	}
}

func testKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func testJWK(key *rsa.PublicKey, kid string) map[string]string {
	return map[string]string{"kty": "RSA", "kid": kid, "alg": "RS256", "use": "sig", "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}
}

func testToken(t *testing.T, key *rsa.PrivateKey, claims map[string]any) string {
	return testTokenWithKID(t, key, "key-1", claims)
}

func testTokenWithKID(t *testing.T, key *rsa.PrivateKey, kid string, claims map[string]any) string {
	t.Helper()
	header, err := json.Marshal(map[string]string{"alg": "RS256", "kid": kid, "typ": "JWT"})
	if err != nil {
		t.Fatal(err)
	}
	encodedHeader := base64.RawURLEncoding.EncodeToString(header)
	payload, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	encodedPayload := base64.RawURLEncoding.EncodeToString(payload)
	input := encodedHeader + "." + encodedPayload
	digest := sha256.Sum256([]byte(input))
	signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(signature)
}
