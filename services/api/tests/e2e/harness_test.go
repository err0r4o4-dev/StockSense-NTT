package e2e

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"stocksense/services/api/internal/platform/server"
)

func fixtureSubject(hint string) (string, bool) {
	switch hint {
	case "":
		return "browser-e2e-user", true
	case "browser-e2e-user", "browser-e2e-viewer", "browser-e2e-operator":
		return hint, true
	default:
		return "", false
	}
}

func TestBrowserFixture(t *testing.T) {
	if os.Getenv("STOCKSENSE_E2E") != "1" {
		t.Skip("explicit test-only external Cognito fixture; never a production entrypoint")
	}
	// Keep the owner URL available only to external fixture setup/migrations.
	// The HTTP server must exercise the same restricted-role guard as the API.
	databaseURL := os.Getenv("STOCKSENSE_E2E_RUNTIME_DATABASE_URL")
	if databaseURL == "" {
		t.Fatal("restricted STOCKSENSE_E2E_RUNTIME_DATABASE_URL required; owner fallback is forbidden")
	}
	pool, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	issuer := "http://127.0.0.1:9091"
	origin := "http://127.0.0.1:4175"
	encode := func(value any) string {
		data, _ := json.Marshal(value)
		return base64.RawURLEncoding.EncodeToString(data)
	}
	token := func(subject string) string {
		header := encode(map[string]string{"alg": "RS256", "kid": "e2e-only"})
		claims := encode(map[string]any{"iss": issuer, "client_id": "stocksense-e2e", "token_use": "access", "sub": subject, "exp": time.Now().Add(time.Hour).Unix(), "scope": "openid profile"})
		unsigned := header + "." + claims
		digest := sha256.Sum256([]byte(unsigned))
		signature, _ := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
		return unsigned + "." + base64.RawURLEncoding.EncodeToString(signature)
	}
	mux := http.NewServeMux()
	type authorizationCode struct {
		challenge string
		subject   string
	}
	codes := map[string]authorizationCode{}
	var lock sync.Mutex
	mux.HandleFunc("/.well-known/jwks.json", func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{"keys": []any{map[string]string{"kty": "RSA", "kid": "e2e-only", "alg": "RS256", "use": "sig", "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}}})
	})
	mux.HandleFunc("/oauth2/authorize", func(writer http.ResponseWriter, request *http.Request) {
		query := request.URL.Query()
		if query.Get("client_id") != "stocksense-e2e" || query.Get("redirect_uri") != origin+"/auth/callback" || query.Get("code_challenge_method") != "S256" {
			http.Error(writer, "invalid test authorization", 400)
			return
		}
		subject, allowed := fixtureSubject(query.Get("login_hint"))
		if !allowed {
			http.Error(writer, "unknown test identity", 400)
			return
		}
		code := fmt.Sprintf("test-code-%d", time.Now().UnixNano())
		lock.Lock()
		codes[code] = authorizationCode{challenge: query.Get("code_challenge"), subject: subject}
		lock.Unlock()
		callback := origin + "/auth/callback?" + url.Values{"state": {query.Get("state")}, "code": {code}}.Encode()
		http.Redirect(writer, request, callback, 302)
	})
	mux.HandleFunc("/oauth2/token", func(writer http.ResponseWriter, request *http.Request) {
		_ = request.ParseForm()
		digest := sha256.Sum256([]byte(request.Form.Get("code_verifier")))
		challenge := base64.RawURLEncoding.EncodeToString(digest[:])
		lock.Lock()
		expected, ok := codes[request.Form.Get("code")]
		delete(codes, request.Form.Get("code"))
		lock.Unlock()
		if !ok || expected.challenge != challenge {
			http.Error(writer, "invalid PKCE", 400)
			return
		}
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{"access_token": token(expected.subject), "refresh_token": "test-only-refresh-token", "expires_in": 3600, "token_type": "Bearer"})
	})
	external := &http.Server{Addr: "127.0.0.1:9091", Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	externalListener, err := net.Listen("tcp", external.Addr)
	if err != nil {
		t.Fatal(err)
	}
	defer external.Close()
	go external.Serve(externalListener)
	handler, err := server.New(pool, server.Config{Origin: origin, Issuer: issuer, ClientID: "stocksense-e2e", CognitoDomain: issuer, SessionSecret: strings.Repeat("test-only-session-key-", 3), WorkerURL: os.Getenv("STOCKSENSE_TEST_WORKER_URL"), WorkerToken: os.Getenv("AI_WORKER_TOKEN")})
	if err != nil {
		t.Fatal(err)
	}
	api := &http.Server{Addr: "127.0.0.1:8080", Handler: handler, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 110 * time.Second}
	listener, err := net.Listen("tcp", api.Addr)
	if err != nil {
		t.Fatal(err)
	}
	defer api.Close()
	go api.Serve(listener)
	t.Log("E2E fixture ready: real BFF, PostgreSQL and test-only external Cognito code/PKCE/JWKS adapter")
	<-time.After(15 * time.Minute)
}
