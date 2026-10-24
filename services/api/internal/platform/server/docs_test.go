package server

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalDocumentationIsAllowlistedAndSameOrigin(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"swagger.json", "swagger.yaml", "swagger-ui.html", "swagger-init.js", "swagger-ui.css", "swagger-ui-bundle.js", "swagger-ui-standalone-preset.js", "oauth2-redirect.html", "secret.txt"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("fixture:"+name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("STOCKSENSE_DOCS_DIR", root)
	t.Setenv("STOCKSENSE_CONTRACTS_DIR", root)
	t.Setenv("SWAGGER_UI_DIR", root)
	handler, err := New(nil, Config{ClientID: "public-client", Issuer: "https://issuer.example", CognitoDomain: "https://login.example", RequiredScopes: []string{"inventory/read"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/docs/", "/docs/swagger.json", "/docs/swagger.yaml", "/docs/swagger-ui.css", "/docs/swagger-ui-bundle.js", "/docs/swagger-init.js", "/docs/oauth2-redirect.html"} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest("GET", path, nil))
		if response.Code != 200 || !strings.HasPrefix(response.Body.String(), "fixture:") {
			t.Fatalf("%s => %d %s", path, response.Code, response.Body.String())
		}
		if !strings.Contains(response.Header().Get("Content-Security-Policy"), "script-src 'self'") {
			t.Fatal("documentation scripts are not same-origin restricted")
		}
		if !strings.Contains(response.Header().Get("Content-Security-Policy"), "connect-src 'self' https://login.example") {
			t.Fatal("configured OAuth token exchange blocked by CSP")
		}
	}
	for _, path := range []string{"/docs/secret.txt", "/docs/../secret.txt", "/docs/node_modules/", "/docs/swagger-ui.css/secret.txt"} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest("GET", path, nil))
		if response.Code != 404 {
			t.Fatalf("documentation exposed %s: %d", path, response.Code)
		}
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest("GET", "/docs/oauth-config.json", nil))
	var config struct {
		ClientID string   `json:"clientId"`
		Scopes   []string `json:"scopes"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &config); err != nil {
		t.Fatal(err)
	}
	if config.ClientID != "public-client" || len(config.Scopes) != 1 {
		t.Fatal("public OAuth metadata unavailable")
	}
	if strings.Contains(response.Body.String(), "secret") {
		t.Fatal("secret in documentation config")
	}
}
