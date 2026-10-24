package auth

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
)

type verifier struct {
	issuer, clientID, jwksURL string
	scopes                    map[string]struct{}
	client                    *http.Client
	ttl                       time.Duration
	mu                        sync.Mutex
	keys                      map[string]*rsa.PublicKey
	lastUnknownKeyRefresh     time.Time
	failedRefreshRetryAfter   time.Time
	expires                   time.Time
}

func newVerifier(issuer, clientID, jwksURL string, required []string, client *http.Client, ttl time.Duration) *verifier {
	scopes := make(map[string]struct{}, len(required))
	for _, scope := range required {
		scopes[scope] = struct{}{}
	}
	return &verifier{issuer: issuer, clientID: clientID, jwksURL: jwksURL, scopes: scopes, client: client, ttl: ttl}
}
func (v *verifier) Verify(ctx context.Context, raw string) (Principal, error) {
	principal, _, err := v.verify(ctx, raw)
	return principal, err
}

func (v *verifier) verify(ctx context.Context, raw string) (Principal, time.Time, error) {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return Principal{}, time.Time{}, errors.New("invalid JWT")
	}
	var header struct {
		Algorithm string `json:"alg"`
		KeyID     string `json:"kid"`
	}
	if err := decodePart(parts[0], &header); err != nil || header.Algorithm != "RS256" || header.KeyID == "" {
		return Principal{}, time.Time{}, errors.New("unsupported JWT header")
	}
	key, err := v.key(ctx, header.KeyID)
	if err != nil {
		return Principal{}, time.Time{}, err
	}
	signature, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return Principal{}, time.Time{}, errors.New("invalid JWT signature")
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if rsa.VerifyPKCS1v15(key, crypto.SHA256, digest[:], signature) != nil {
		return Principal{}, time.Time{}, errors.New("invalid JWT signature")
	}
	var claims struct {
		Issuer    string `json:"iss"`
		ClientID  string `json:"client_id"`
		TokenUse  string `json:"token_use"`
		Subject   string `json:"sub"`
		Scope     string `json:"scope"`
		ExpiresAt int64  `json:"exp"`
	}
	if err := decodePart(parts[1], &claims); err != nil || claims.Issuer != v.issuer || claims.ClientID != v.clientID || claims.TokenUse != "access" || claims.Subject == "" || claims.ExpiresAt <= time.Now().Unix() {
		return Principal{}, time.Time{}, errors.New("invalid JWT claims")
	}
	granted := map[string]struct{}{}
	for _, scope := range strings.Fields(claims.Scope) {
		granted[scope] = struct{}{}
	}
	for scope := range v.scopes {
		if _, ok := granted[scope]; !ok {
			return Principal{}, time.Time{}, errors.New("missing required scope")
		}
	}
	return Principal{Subject: claims.Subject}, time.Unix(claims.ExpiresAt, 0), nil
}
func (v *verifier) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if key := v.keys[kid]; key != nil && time.Now().Before(v.failedRefreshRetryAfter) {
		return key, nil
	}
	if time.Now().Before(v.failedRefreshRetryAfter) {
		return nil, errors.New("JWKS temporarily unavailable")
	}
	refreshed := false
	if v.keys == nil || time.Now().After(v.expires) {
		if err := v.refresh(ctx); err != nil {
			v.failedRefreshRetryAfter = time.Now().Add(30 * time.Second)
			return nil, err
		}
		refreshed = true
	}
	key := v.keys[kid]
	if key == nil {
		now := time.Now()
		if !v.lastUnknownKeyRefresh.IsZero() && now.Before(v.lastUnknownKeyRefresh.Add(30*time.Second)) {
			return nil, errors.New("JWT key not found")
		}
		if !refreshed {
			v.lastUnknownKeyRefresh = now
			if err := v.refresh(ctx); err != nil {
				v.failedRefreshRetryAfter = time.Now().Add(30 * time.Second)
				return nil, err
			}
			key = v.keys[kid]
		}
	}
	if key == nil {
		if refreshed {
			v.lastUnknownKeyRefresh = time.Now()
		}
		return nil, errors.New("JWT key not found")
	}
	return key, nil
}
func (v *verifier) refresh(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.jwksURL, nil)
	if err != nil {
		return err
	}
	response, err := v.client.Do(req)
	if err != nil {
		return errors.New("JWKS unavailable")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New("JWKS unavailable")
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return err
	}
	var document struct {
		Keys []struct{ KTY, Kid, Alg, Use, N, E string } `json:"keys"`
	}
	if json.Unmarshal(body, &document) != nil {
		return errors.New("invalid JWKS")
	}
	keys := map[string]*rsa.PublicKey{}
	for _, jwk := range document.Keys {
		if jwk.KTY != "RSA" || jwk.Alg != "RS256" || (jwk.Use != "" && jwk.Use != "sig") || jwk.Kid == "" {
			continue
		}
		n, e := decodeRSA(jwk.N, jwk.E)
		if n != nil && e > 1 {
			keys[jwk.Kid] = &rsa.PublicKey{N: n, E: e}
		}
	}
	if len(keys) == 0 {
		return errors.New("JWKS contains no signing keys")
	}
	v.keys, v.expires = keys, time.Now().Add(v.ttl)
	v.failedRefreshRetryAfter = time.Time{}
	return nil
}
func decodeRSA(n, e string) (*big.Int, int) {
	nb, err := base64.RawURLEncoding.DecodeString(n)
	if err != nil {
		return nil, 0
	}
	eb, err := base64.RawURLEncoding.DecodeString(e)
	if err != nil || len(eb) > 4 {
		return nil, 0
	}
	exponent := 0
	for _, b := range eb {
		exponent = exponent<<8 + int(b)
	}
	return new(big.Int).SetBytes(nb), exponent
}
func decodePart(part string, target any) error {
	raw, err := base64.RawURLEncoding.DecodeString(part)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, target)
}
func base64Raw(value []byte) string { return base64.RawURLEncoding.EncodeToString(value) }
