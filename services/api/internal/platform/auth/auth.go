// Package auth verifies Cognito access tokens and manages opaque BFF sessions.
package auth

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
)

type Principal struct{ Subject string }

// SessionStore is the server-side persistence seam for opaque BFF sessions.
// Production implementations must protect refresh tokens at rest.
type SessionStore interface {
	Create(context.Context, Session) error
	Get(context.Context, string) (Session, bool, error)
	Update(context.Context, Session) error
	Delete(context.Context, string) error
}

type Session struct {
	ID              string
	Subject         string
	AccessToken     string
	RefreshToken    string
	AccessExpiresAt time.Time
	ExpiresAt       time.Time
}

// Config configures Cognito verification and BFF cookie routes. Issuer, ClientID,
// BaseURL, CognitoDomain, and a 32-byte SessionSecret are required.
type Config struct {
	Issuer                string
	ClientID              string
	JWKSURL               string
	RequiredScopes        []string
	BaseURL               string
	CognitoDomain         string
	SessionSecret         []byte
	SessionStore          SessionStore
	AllowInMemorySessions bool
	HTTPClient            *http.Client
	SessionTTL            time.Duration
	JWKSCacheTTL          time.Duration
	CookieSecure          bool
	AllowedOrigins        []string
	SessionCookieName     string
}

type Service struct {
	issuer, clientID, baseURL, cognitoDomain string
	requiredScopes                           map[string]struct{}
	client                                   *http.Client
	verifier                                 *verifier
	sessions                                 SessionStore
	cookieName                               string
	cookieSecure                             bool
	allowedOrigins                           map[string]struct{}
	sessionTTL                               time.Duration
	now                                      func() time.Time
	stateSecret                              []byte
}

func New(cfg Config) (*Service, error) {
	if cfg.Issuer == "" || cfg.ClientID == "" || cfg.BaseURL == "" || cfg.CognitoDomain == "" {
		return nil, errors.New("auth: issuer, client ID, base URL, and Cognito domain are required")
	}
	if len(cfg.SessionSecret) < 32 {
		return nil, errors.New("auth: session secret must be at least 32 bytes")
	}
	baseURL, err := trustedOrigin(cfg.BaseURL)
	if err != nil {
		return nil, fmt.Errorf("auth: base URL: %w", err)
	}
	if _, err := trustedOrigin(cfg.CognitoDomain); err != nil {
		return nil, fmt.Errorf("auth: Cognito domain: %w", err)
	}
	if cfg.JWKSURL == "" {
		cfg.JWKSURL = strings.TrimRight(cfg.Issuer, "/") + "/.well-known/jwks.json"
	}
	if _, err := url.ParseRequestURI(cfg.JWKSURL); err != nil {
		return nil, fmt.Errorf("auth: JWKS URL: %w", err)
	}
	if cfg.HTTPClient == nil {
		cfg.HTTPClient = &http.Client{Timeout: 5 * time.Second}
	}
	if cfg.SessionTTL <= 0 {
		cfg.SessionTTL = 8 * time.Hour
	}
	if cfg.JWKSCacheTTL <= 0 {
		cfg.JWKSCacheTTL = 5 * time.Minute
	}
	if cfg.SessionCookieName == "" {
		cfg.SessionCookieName = "stocksense_session"
	}
	if cfg.SessionStore == nil && cfg.AllowInMemorySessions {
		cfg.SessionStore = newMemoryStore()
	}
	if cfg.SessionStore == nil {
		return nil, errors.New("auth: a session store is required; in-memory sessions require explicit opt-in")
	}
	origins := map[string]struct{}{baseURL: {}}
	for _, origin := range cfg.AllowedOrigins {
		validated, err := trustedOrigin(origin)
		if err != nil {
			return nil, fmt.Errorf("auth: allowed origin: %w", err)
		}
		origins[validated] = struct{}{}
	}
	scopes := make(map[string]struct{}, len(cfg.RequiredScopes))
	for _, scope := range cfg.RequiredScopes {
		if scope != "" {
			scopes[scope] = struct{}{}
		}
	}
	return &Service{issuer: cfg.Issuer, clientID: cfg.ClientID, baseURL: baseURL, cognitoDomain: strings.TrimRight(cfg.CognitoDomain, "/"), requiredScopes: scopes, client: cfg.HTTPClient, verifier: newVerifier(cfg.Issuer, cfg.ClientID, cfg.JWKSURL, cfg.RequiredScopes, cfg.HTTPClient, cfg.JWKSCacheTTL), sessions: cfg.SessionStore, cookieName: cfg.SessionCookieName, cookieSecure: cfg.CookieSecure || strings.HasPrefix(baseURL, "https://"), allowedOrigins: origins, sessionTTL: cfg.SessionTTL, now: time.Now, stateSecret: append([]byte(nil), cfg.SessionSecret...)}, nil
}

func (s *Service) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		principal, cookieAuthenticated, err := s.authenticate(r)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		if cookieAuthenticated && isUnsafeAPIRequest(r) {
			if _, ok := s.allowedOrigins[r.Header.Get("Origin")]; !ok {
				writeError(w, http.StatusForbidden, "unsafe_origin", "origin is not allowed")
				return
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), principalKey{}, principal)))
	})
}

func (s *Service) RegisterRoutes(router chi.Router) {
	router.Get("/auth/login", s.login)
	router.Get("/auth/callback", s.callback)
	router.Post("/auth/logout", s.logout)
}

type principalKey struct{}

func Subject(ctx context.Context) string {
	p, _ := ctx.Value(principalKey{}).(Principal)
	return p.Subject
}

// Reauthenticate verifies the current bearer token or BFF session again and
// rejects a stream if its authenticated subject changed.
func (s *Service) Reauthenticate(request *http.Request, expectedSubject string) int {
	principal, _, err := s.authenticate(request)
	if err != nil || principal.Subject == "" || principal.Subject != expectedSubject {
		return http.StatusUnauthorized
	}
	return 0
}

func (s *Service) authenticate(r *http.Request) (Principal, bool, error) {
	if value := r.Header.Get("Authorization"); value != "" {
		parts := strings.Fields(value)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			return Principal{}, false, errors.New("malformed bearer token")
		}
		principal, err := s.verifier.Verify(r.Context(), parts[1])
		return principal, false, err
	}
	cookie, err := r.Cookie(s.cookieName)
	if err != nil || cookie.Value == "" {
		return Principal{}, false, errors.New("missing credentials")
	}
	session, ok, err := s.sessions.Get(r.Context(), cookie.Value)
	if err != nil || !ok || s.now().After(session.ExpiresAt) {
		return Principal{}, true, errors.New("invalid session")
	}
	if s.now().After(session.AccessExpiresAt) {
		if err := s.refreshSession(r.Context(), &session); err != nil {
			return Principal{}, true, err
		}
	}
	if session.Subject == "" {
		return Principal{}, true, errors.New("invalid session subject")
	}
	return Principal{Subject: session.Subject}, true, nil
}

func isUnsafeAPIRequest(r *http.Request) bool {
	if !strings.HasPrefix(r.URL.Path, "/api/") {
		return false
	}
	return r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions
}

func trustedOrigin(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Host == "" || u.User != nil || u.Path != "" && u.Path != "/" || u.RawQuery != "" || u.Fragment != "" {
		return "", errors.New("must be an absolute origin")
	}
	return u.Scheme + "://" + u.Host, nil
}
func writeError(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"error":{"code":"` + code + `","message":"` + message + `"}}`))
}

type memoryStore struct {
	mu       sync.Mutex
	sessions map[string]Session
}

func newMemoryStore() *memoryStore { return &memoryStore{sessions: make(map[string]Session)} }
func (m *memoryStore) Create(_ context.Context, session Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.sessions[session.ID]; ok {
		return errors.New("session exists")
	}
	m.sessions[session.ID] = session
	return nil
}
func (m *memoryStore) Get(_ context.Context, id string) (Session, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	session, ok := m.sessions[id]
	return session, ok, nil
}
func (m *memoryStore) Update(_ context.Context, session Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.sessions[session.ID]; !ok {
		return errors.New("session not found")
	}
	m.sessions[session.ID] = session
	return nil
}
func (m *memoryStore) Delete(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, id)
	return nil
}
func randomValue(size int) (string, error) {
	value := make([]byte, size)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	return base64Raw(value), nil
}
