package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
)

func documentationRoutes(router chi.Router, cfg Config) {
	directory := func(key, fallback string) string {
		if value := os.Getenv(key); value != "" {
			return value
		}
		return fallback
	}
	docs := directory("STOCKSENSE_DOCS_DIR", "../../docs")
	contracts := directory("STOCKSENSE_CONTRACTS_DIR", "../../packages/contracts")
	assets := directory("SWAGGER_UI_DIR", "../../node_modules/swagger-ui-dist")
	connectPolicy := "connect-src 'self'"
	if domain, err := url.Parse(cfg.CognitoDomain); err == nil && (domain.Scheme == "https" || (cfg.Environment != "production" && domain.Scheme == "http")) && domain.Host != "" && domain.User == nil && !strings.ContainsAny(domain.Host, "; \r\n\t") {
		connectPolicy += " " + domain.Scheme + "://" + domain.Host
	}
	files := map[string]string{
		"/docs/":                filepath.Join(contracts, "swagger-ui.html"),
		"/docs/swagger-init.js": filepath.Join(contracts, "swagger-init.js"),
		"/docs/swagger.json":    filepath.Join(docs, "swagger.json"),
		"/docs/swagger.yaml":    filepath.Join(docs, "swagger.yaml"),
	}
	for _, name := range []string{"swagger-ui.css", "swagger-ui-bundle.js", "swagger-ui-standalone-preset.js", "oauth2-redirect.html"} {
		files["/docs/"+name] = filepath.Join(assets, name)
	}
	router.Get("/docs", func(writer http.ResponseWriter, request *http.Request) {
		http.Redirect(writer, request, "/docs/", http.StatusTemporaryRedirect)
	})
	router.Get("/docs/oauth-config.json", func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{"clientId": cfg.ClientID, "issuer": cfg.Issuer, "domain": cfg.CognitoDomain, "scopes": cfg.RequiredScopes})
	})
	router.Get("/docs/*", func(writer http.ResponseWriter, request *http.Request) {
		path, ok := files[request.URL.Path]
		if !ok {
			http.NotFound(writer, request)
			return
		}
		content, err := os.ReadFile(path)
		if err != nil {
			http.NotFound(writer, request)
			return
		}
		scriptPolicy := "script-src 'self'"
		if request.URL.Path == "/docs/oauth2-redirect.html" {
			if start := bytes.Index(content, []byte("<script>")); start >= 0 {
				script := content[start+len("<script>"):]
				if end := bytes.Index(script, []byte("</script>")); end >= 0 {
					digest := sha256.Sum256(script[:end])
					scriptPolicy += " 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
				}
			}
		}
		writer.Header().Set("Content-Security-Policy", "default-src 'self'; "+scriptPolicy+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "+connectPolicy+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		switch strings.ToLower(filepath.Ext(path)) {
		case ".html":
			writer.Header().Set("Content-Type", "text/html; charset=utf-8")
		case ".js":
			writer.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".css":
			writer.Header().Set("Content-Type", "text/css; charset=utf-8")
		case ".json":
			writer.Header().Set("Content-Type", "application/json")
		case ".yaml":
			writer.Header().Set("Content-Type", "application/yaml")
		}
		writer.WriteHeader(http.StatusOK)
		_, _ = writer.Write(content)
	})
}
