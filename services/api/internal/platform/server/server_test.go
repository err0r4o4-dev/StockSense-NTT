package server

import (
	"net/http/httptest"
	"testing"
)

func TestUnconfiguredAuthFailsClosed(t *testing.T) {
	handler, err := New(nil, Config{Origin: "http://localhost:5173"})
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		path   string
		status int
	}{{"/healthz", 200}, {"/api/v1/me", 503}, {"/auth/login", 503}} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest("GET", test.path, nil))
		if response.Code != test.status {
			t.Fatalf("%s got %d", test.path, response.Code)
		}
		if response.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatal("missing security header")
		}
	}
}
func TestProductionConfigurationRequiresSecureAuth(t *testing.T) {
	_, err := New(nil, Config{Environment: "production", Origin: "http://localhost:5173"})
	if err == nil {
		t.Fatal("production accepted unconfigured authentication")
	}
}

func TestProductionRejectsInsecureIdentityProvider(t *testing.T) {
	_, err := New(nil, Config{Environment: "production", Origin: "https://app.example", Issuer: "http://issuer.example", CognitoDomain: "http://cognito.example"})
	if err == nil {
		t.Fatal("insecure identity provider accepted")
	}
}
