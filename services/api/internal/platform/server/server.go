package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"stocksense/services/api/internal/application"
	"stocksense/services/api/internal/platform/auth"
)

type Config struct {
	Environment, Origin, Issuer, ClientID, CognitoDomain, SessionSecret, WorkerURL, WorkerToken string
	SessionStore                                                                                auth.SessionStore
	RequiredScopes                                                                              []string
}

func Environment() Config {
	return Config{Environment: os.Getenv("APP_ENV"), Origin: os.Getenv("APP_ORIGIN"), Issuer: os.Getenv("COGNITO_ISSUER"), ClientID: os.Getenv("COGNITO_CLIENT_ID"), CognitoDomain: os.Getenv("COGNITO_DOMAIN"), SessionSecret: os.Getenv("SESSION_SECRET"), WorkerURL: os.Getenv("AI_WORKER_URL"), WorkerToken: os.Getenv("AI_WORKER_TOKEN"), RequiredScopes: strings.Fields(os.Getenv("COGNITO_REQUIRED_SCOPES"))}
}
func New(pool *pgxpool.Pool, cfg Config) (http.Handler, error) {
	if cfg.Environment == "production" && (!strings.HasPrefix(cfg.Issuer, "https://") || !strings.HasPrefix(cfg.CognitoDomain, "https://")) {
		return nil, errors.New("production Cognito issuer and managed-login domain must use HTTPS")
	}
	if cfg.Origin == "" {
		cfg.Origin = "http://localhost:5173"
	}
	if pool != nil && cfg.SessionStore == nil && len(cfg.SessionSecret) >= 32 {
		store, err := auth.NewPostgresSessionStore(pool, []byte(cfg.SessionSecret))
		if err != nil {
			return nil, err
		}
		cfg.SessionStore = store
	}
	if cfg.Environment == "production" && (!strings.HasPrefix(cfg.Origin, "https://") || cfg.SessionStore == nil) {
		return nil, errors.New("production requires HTTPS origin and persistent encrypted sessions")
	}
	if cfg.Environment == "production" {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := ValidateRuntimeRole(ctx, pool); err != nil {
			return nil, err
		}
	}
	authentication, authError := auth.New(auth.Config{Issuer: cfg.Issuer, ClientID: cfg.ClientID, BaseURL: cfg.Origin, CognitoDomain: cfg.CognitoDomain, SessionSecret: []byte(cfg.SessionSecret), SessionStore: cfg.SessionStore, CookieSecure: cfg.Environment == "production", RequiredScopes: cfg.RequiredScopes})
	if authError != nil && cfg.Environment == "production" {
		return nil, authError
	}
	router := chi.NewRouter()
	router.Use(middleware.RequestID, middleware.Recoverer)
	router.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			writer.Header().Set("X-Content-Type-Options", "nosniff")
			writer.Header().Set("Referrer-Policy", "no-referrer")
			writer.Header().Set("Cache-Control", "no-store")
			if cfg.Environment == "production" {
				writer.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
			}
			next.ServeHTTP(writer, request)
		})
	})
	documentationRoutes(router, cfg)
	router.Get("/healthz", func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]string{"status": "ok"})
	})
	router.Get("/readyz", func(writer http.ResponseWriter, request *http.Request) {
		ctx, cancel := context.WithTimeout(request.Context(), 2*time.Second)
		defer cancel()
		writer.Header().Set("Content-Type", "application/json")
		if pool == nil || pool.Ping(ctx) != nil {
			writer.WriteHeader(503)
			_, _ = writer.Write([]byte(`{"status":"database_unavailable"}`))
			return
		}
		_ = json.NewEncoder(writer).Encode(map[string]any{"status": "ok", "authentication_configured": authError == nil})
	})
	if authError != nil {
		unavailable := func(writer http.ResponseWriter, _ *http.Request) {
			writer.Header().Set("Content-Type", "application/json")
			writer.WriteHeader(503)
			_, _ = writer.Write([]byte(`{"error":{"code":"auth_unconfigured","message":"Configure Cognito and SESSION_SECRET; authentication is never bypassed."}}`))
		}
		router.HandleFunc("/auth/*", unavailable)
		router.HandleFunc("/api/*", unavailable)
	} else {
		authentication.RegisterRoutes(router)
		api := application.New(pool, cfg.WorkerURL, cfg.WorkerToken, auth.Subject)
		router.Handle("/api/v1/*", authentication.Middleware(api.Handler()))
	}
	return router, nil
}

func ValidateRuntimeRole(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return errors.New("database is required")
	}
	var superuser, bypass bool
	if err := pool.QueryRow(ctx, "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user").Scan(&superuser, &bypass); err != nil {
		return err
	}
	if superuser || bypass {
		return errors.New("production runtime database role must not be superuser or BYPASSRLS")
	}
	return nil
}
