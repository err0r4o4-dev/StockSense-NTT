package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type loginState struct {
	State, Verifier string
	ExpiresAt       int64
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	state, err := randomValue(32)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not start login")
		return
	}
	verifier, err := randomValue(48)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not start login")
		return
	}
	signed, err := s.signState(loginState{State: state, Verifier: verifier, ExpiresAt: s.now().Add(10 * time.Minute).Unix()})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not start login")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: s.stateCookieName(), Value: signed, Path: "/auth/callback", HttpOnly: true, Secure: s.cookieSecure, SameSite: http.SameSiteLaxMode, MaxAge: 600})
	challenge := sha256.Sum256([]byte(verifier))
	query := url.Values{"response_type": {"code"}, "client_id": {s.clientID}, "redirect_uri": {s.baseURL + "/auth/callback"}, "state": {state}, "code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"}}
	http.Redirect(w, r, s.cognitoDomain+"/oauth2/authorize?"+query.Encode(), http.StatusFound)
}

func (s *Service) callback(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(s.stateCookieName())
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_state", "login state is invalid")
		return
	}
	state, err := s.readState(cookie.Value)
	if err != nil || state.ExpiresAt < s.now().Unix() || !hmac.Equal([]byte(state.State), []byte(r.URL.Query().Get("state"))) {
		writeError(w, http.StatusBadRequest, "invalid_state", "login state is invalid")
		return
	}
	if r.URL.Query().Get("error") != "" || r.URL.Query().Get("code") == "" {
		writeError(w, http.StatusUnauthorized, "login_failed", "Cognito did not authorize login")
		return
	}
	tokens, err := s.exchangeCode(r.Context(), r.URL.Query().Get("code"), state.Verifier)
	if err != nil {
		var failure *tokenExchangeError
		if errors.As(err, &failure) {
			slog.Warn("Cognito token exchange failed", "reason", failure.reason, "status", failure.status)
			if failure.status == http.StatusBadRequest && failure.reason == "invalid_grant" {
				http.SetCookie(w, &http.Cookie{Name: s.stateCookieName(), Value: "", Path: "/auth/callback", HttpOnly: true, Secure: s.cookieSecure, SameSite: http.SameSiteLaxMode, MaxAge: -1})
				writeError(w, http.StatusBadRequest, "login_expired", "Login code expired or was already used. Open /auth/login to start a new sign-in; do not reload this callback URL.")
				return
			}
		}
		writeError(w, http.StatusBadGateway, "token_exchange_failed", "could not complete login")
		return
	}
	principal, accessExpiresAt, err := s.verifier.verify(r.Context(), tokens.AccessToken)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Cognito returned an invalid access token")
		return
	}
	id, err := randomValue(32)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not create session")
		return
	}
	now := s.now()
	expires := now.Add(s.sessionTTL)
	if err := s.sessions.Create(r.Context(), Session{ID: id, Subject: principal.Subject, AccessToken: tokens.AccessToken, RefreshToken: tokens.RefreshToken, AccessExpiresAt: accessExpiresAt, ExpiresAt: expires}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not create session")
		return
	}
	http.SetCookie(w, s.sessionCookie(id, int(s.sessionTTL.Seconds())))
	http.SetCookie(w, &http.Cookie{Name: s.stateCookieName(), Value: "", Path: "/auth/callback", HttpOnly: true, Secure: s.cookieSecure, SameSite: http.SameSiteLaxMode, MaxAge: -1})
	http.Redirect(w, r, s.baseURL+"/", http.StatusFound)
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.allowedOrigins[r.Header.Get("Origin")]; !ok {
		writeError(w, http.StatusForbidden, "unsafe_origin", "origin is not allowed")
		return
	}
	if cookie, err := r.Cookie(s.cookieName); err == nil {
		if err := s.sessions.Delete(r.Context(), cookie.Value); err != nil {
			writeError(w, http.StatusServiceUnavailable, "session_revocation_failed", "could not end session")
			return
		}
	}
	http.SetCookie(w, s.sessionCookie("", -1))
	w.WriteHeader(http.StatusNoContent)
}

type tokenResponse struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int64  `json:"expires_in"`
}

// Only bounded diagnostic categories leave the exchange. Provider descriptions,
// request forms and raw transport errors can contain credentials or private data.
type tokenExchangeError struct {
	status int
	reason string
}

func (e *tokenExchangeError) Error() string { return "token exchange: " + e.reason }

func (s *Service) exchangeCode(ctx context.Context, code, verifier string) (tokenResponse, error) {
	return s.exchange(ctx, url.Values{"grant_type": {"authorization_code"}, "client_id": {s.clientID}, "code": {code}, "redirect_uri": {s.baseURL + "/auth/callback"}, "code_verifier": {verifier}})
}
func (s *Service) refreshSession(ctx context.Context, session *Session) error {
	if session.RefreshToken == "" {
		_ = s.sessions.Delete(ctx, session.ID)
		return errors.New("expired session")
	}
	tokens, err := s.exchange(ctx, url.Values{"grant_type": {"refresh_token"}, "client_id": {s.clientID}, "refresh_token": {session.RefreshToken}})
	if err != nil {
		_ = s.sessions.Delete(ctx, session.ID)
		return err
	}
	principal, accessExpiresAt, err := s.verifier.verify(ctx, tokens.AccessToken)
	if err != nil || principal.Subject != session.Subject {
		_ = s.sessions.Delete(ctx, session.ID)
		return errors.New("invalid refreshed token")
	}
	session.AccessToken, session.AccessExpiresAt = tokens.AccessToken, accessExpiresAt
	if tokens.RefreshToken != "" {
		session.RefreshToken = tokens.RefreshToken
	}
	return s.sessions.Update(ctx, *session)
}
func (s *Service) exchange(ctx context.Context, form url.Values) (tokenResponse, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cognitoDomain+"/oauth2/token", strings.NewReader(form.Encode()))
	if err != nil {
		return tokenResponse{}, &tokenExchangeError{reason: "request_failed"}
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := s.client.Do(req)
	if err != nil {
		reason := "connection_failed"
		var networkError net.Error
		if errors.As(err, &networkError) && networkError.Timeout() {
			reason = "timeout"
		}
		return tokenResponse{}, &tokenExchangeError{reason: reason}
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return tokenResponse{}, &tokenExchangeError{status: response.StatusCode, reason: "response_read_failed"}
	}
	if response.StatusCode != http.StatusOK {
		reason := "rejected"
		var rejection struct {
			Code string `json:"error"`
		}
		if (response.StatusCode == http.StatusBadRequest || response.StatusCode == http.StatusUnauthorized) && json.Unmarshal(body, &rejection) == nil {
			switch rejection.Code {
			case "invalid_grant", "invalid_client", "invalid_request", "unauthorized_client", "unsupported_grant_type", "invalid_scope":
				reason = rejection.Code
			}
		}
		return tokenResponse{}, &tokenExchangeError{status: response.StatusCode, reason: reason}
	}
	var tokens tokenResponse
	if json.Unmarshal(body, &tokens) != nil || tokens.AccessToken == "" || tokens.ExpiresIn <= 0 {
		return tokenResponse{}, &tokenExchangeError{status: response.StatusCode, reason: "invalid_response"}
	}
	return tokens, nil
}
func (s *Service) sessionCookie(value string, maxAge int) *http.Cookie {
	return &http.Cookie{Name: s.cookieName, Value: value, Path: "/", HttpOnly: true, Secure: s.cookieSecure, SameSite: http.SameSiteLaxMode, MaxAge: maxAge}
}
func (s *Service) stateCookieName() string { return s.cookieName + "_state" }
func (s *Service) signState(state loginState) (string, error) {
	raw, err := json.Marshal(state)
	if err != nil {
		return "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, s.stateSecret)
	_, _ = mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}
func (s *Service) readState(value string) (loginState, error) {
	parts := strings.Split(value, ".")
	if len(parts) != 2 {
		return loginState{}, errors.New("bad state")
	}
	mac := hmac.New(sha256.New, s.stateSecret)
	_, _ = mac.Write([]byte(parts[0]))
	got, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || !hmac.Equal(got, mac.Sum(nil)) {
		return loginState{}, errors.New("bad state")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return loginState{}, err
	}
	var state loginState
	if json.Unmarshal(raw, &state) != nil {
		return loginState{}, errors.New("bad state")
	}
	return state, nil
}
