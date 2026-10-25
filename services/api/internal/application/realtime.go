package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const (
	realtimeInterval = 2 * time.Second
	realtimeLifetime = 20 * time.Second
)

type realtimeSample struct {
	Revision string `json:"revision"`
	Scope    string `json:"scope"`
}

func (api *API) realtimeRoute(router chi.Router) {
	router.Get("/api/v1/realtime", api.realtime)
}

func (api *API) realtime(writer http.ResponseWriter, request *http.Request) {
	actor := api.subject(request.Context())
	if actor == "" {
		fail(writer, &fault{401, "unauthorized", "Authentication required."})
		return
	}
	org := request.Header.Get("X-Organization-ID")
	if !validID(org) {
		fail(writer, invalid("Select a valid organization."))
		return
	}
	if acceptsSSE(request.Header.Get("Accept")) {
		flusher, ok := writer.(http.Flusher)
		if !ok {
			fail(writer, &fault{501, "stream_unavailable", "Streaming is unavailable; use periodic revision checks."})
			return
		}
		api.streamRealtime(writer, request, flusher, org, actor)
		return
	}
	sample, status, err := api.readRealtimeSample(request.Context(), org, actor)
	if err != nil {
		if status != 0 {
			fail(writer, &fault{status, statusCode(status), "This action is not permitted for this membership or branch."})
		} else {
			fail(writer, err)
		}
		return
	}
	send(writer, http.StatusOK, sample)
}

func acceptsSSE(value string) bool {
	for _, part := range strings.Split(value, ",") {
		if media := strings.TrimSpace(strings.SplitN(part, ";", 2)[0]); strings.EqualFold(media, "text/event-stream") {
			return true
		}
	}
	return false
}

func statusCode(status int) string {
	if status == http.StatusUnauthorized {
		return "unauthorized"
	}
	return "forbidden"
}

func (api *API) readRealtimeSample(ctx context.Context, org, actor string) (realtimeSample, int, error) {
	if api.pool == nil {
		return realtimeSample{}, 0, &fault{503, "database_unavailable", "The operation could not be completed."}
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	tx, err := api.pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		return realtimeSample{}, 0, err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", org); err != nil {
		return realtimeSample{}, 0, err
	}
	var role string
	var branches []string
	err = tx.QueryRow(ctx, "SELECT role,ARRAY(SELECT branch_id::text FROM unnest(branch_ids) branch_id) FROM memberships WHERE organization_id=$1 AND subject=$2", org, actor).Scan(&role, &branches)
	if err == pgx.ErrNoRows {
		return realtimeSample{}, http.StatusForbidden, err
	}
	if err != nil {
		return realtimeSample{}, 0, err
	}
	branches = canonicalBranches(branches)
	scopeHash := sha256.Sum256([]byte(actor + "\x00" + role + "\x00" + strings.Join(branches, ",")))
	scope := hex.EncodeToString(scopeHash[:])
	audiences := []string{"catalog"}
	if len(branches) == 0 {
		audiences = append(audiences, "all")
		if role == "organization_admin" {
			audiences = append(audiences, "administration")
		}
	} else {
		audiences = append(audiences, branches...)
		if role == "organization_admin" {
			audiences = append(audiences, "administration")
		}
	}
	rows, err := tx.Query(ctx, `SELECT audience,revision FROM realtime_audience_revisions
WHERE organization_id=$1 AND audience=ANY($2::text[]) ORDER BY audience`, org, audiences)
	if err != nil {
		return realtimeSample{}, 0, err
	}
	hash := sha256.New()
	for rows.Next() {
		var audience string
		var revision int64
		if err = rows.Scan(&audience, &revision); err != nil {
			rows.Close()
			return realtimeSample{}, 0, err
		}
		_, _ = hash.Write([]byte(audience + "\x00" + formatRevision(revision) + "\x00"))
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return realtimeSample{}, 0, err
	}
	rows.Close()
	if err = tx.Commit(ctx); err != nil {
		return realtimeSample{}, 0, err
	}
	return realtimeSample{Revision: hex.EncodeToString(hash.Sum(nil)), Scope: scope}, 0, nil
}

func canonicalBranches(values []string) []string {
	for index := range values {
		values[index] = strings.ToLower(values[index])
	}
	sort.Strings(values)
	unique := values[:0]
	for _, value := range values {
		if len(unique) == 0 || unique[len(unique)-1] != value {
			unique = append(unique, value)
		}
	}
	return unique
}

func formatRevision(value int64) string {
	return hex.EncodeToString([]byte{
		byte(uint64(value) >> 56), byte(uint64(value) >> 48), byte(uint64(value) >> 40), byte(uint64(value) >> 32),
		byte(uint64(value) >> 24), byte(uint64(value) >> 16), byte(uint64(value) >> 8), byte(uint64(value)),
	})
}

func (api *API) streamRealtime(writer http.ResponseWriter, request *http.Request, flusher http.Flusher, org, actor string) {
	if api.reauthenticate == nil {
		fail(writer, &fault{401, "unauthorized", "Authentication required."})
		return
	}
	writer.Header().Set("Content-Type", "text/event-stream")
	writer.Header().Set("Cache-Control", "no-store")
	writer.Header().Set("X-Accel-Buffering", "no")
	deadline := time.NewTimer(realtimeLifetime)
	defer deadline.Stop()
	ticker := time.NewTicker(realtimeInterval)
	defer ticker.Stop()
	for {
		status := api.reauthenticate(request, actor)
		if status != 0 {
			_, _ = writer.Write([]byte("event: access-denied\ndata: {\"status\":" + strconv.Itoa(status) + "}\n\n"))
			flusher.Flush()
			return
		}
		sample, status, err := api.readRealtimeSample(request.Context(), org, actor)
		if status != 0 {
			_, _ = writer.Write([]byte("event: access-denied\ndata: {\"status\":" + strconv.Itoa(status) + "}\n\n"))
			flusher.Flush()
			return
		}
		if err != nil {
			return
		}
		data, _ := json.Marshal(sample)
		if _, err = writer.Write([]byte("event: revision\ndata: " + string(data) + "\n\n")); err != nil {
			return
		}
		flusher.Flush()
		select {
		case <-request.Context().Done():
			return
		case <-deadline.C:
			return
		case <-ticker.C:
		}
	}
}
