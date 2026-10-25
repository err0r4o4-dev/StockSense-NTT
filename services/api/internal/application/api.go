package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	storedb "stocksense/services/api/internal/platform/database"
)

type API struct {
	pool                   *pgxpool.Pool
	workerURL, workerToken string
	subject                func(context.Context) string
	reauthenticate         func(*http.Request, string) int
	client                 *http.Client
}
type session struct {
	ctx              context.Context
	tx               pgx.Tx
	org, actor, role string
	branches         []string
}
type fault struct {
	status        int
	code, message string
}

func (failure *fault) Error() string { return failure.message }
func invalid(message string) error   { return &fault{422, "validation_error", message} }
func conflict(message string) error  { return &fault{409, "conflict", message} }
func denied() error {
	return &fault{403, "forbidden", "This action is not permitted for this membership or branch."}
}

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func validID(value string) bool { return uuidPattern.MatchString(value) }
func New(pool *pgxpool.Pool, workerURL, workerToken string, subject func(context.Context) string) *API {
	return &API{pool: pool, workerURL: workerURL, workerToken: workerToken, subject: subject, client: &http.Client{Timeout: 90 * time.Second}}
}

func (api *API) Handler() http.Handler {
	router := chi.NewRouter()
	router.Get("/api/v1/me", api.me)
	api.realtimeRoute(router)
	router.Get("/api/v1/organizations", api.organizations)
	router.Post("/api/v1/organizations", api.createOrganization)
	api.catalogRoutes(router)
	api.catalogMetadataRoutes(router)
	api.inventoryRoutes(router)
	api.countRoutes(router)
	api.purchasingRoutes(router)
	api.approvalRoutes(router)
	api.transferRoutes(router)
	api.replenishmentRoutes(router)
	api.receiptRoutes(router)
	api.intelligenceRoutes(router)
	api.stockHealthRoutes(router)
	api.stockAlertRoutes(router)
	api.planningRoutes(router)
	return router
}

// SetStreamReauthenticator installs the existing authentication service's request revalidation hook.
func (api *API) SetStreamReauthenticator(check func(*http.Request, string) int) {
	api.reauthenticate = check
}

func send(writer http.ResponseWriter, status int, value any) {
	writer.Header().Set("Content-Type", "application/json")
	writer.Header().Set("Cache-Control", "no-store")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(value)
}
func fail(writer http.ResponseWriter, err error) {
	failure := &fault{500, "internal_error", "The operation could not be completed."}
	var expected *fault
	var database *pgconn.PgError
	if errors.As(err, &expected) {
		failure = expected
	} else if errors.Is(err, pgx.ErrNoRows) {
		failure = &fault{404, "not_found", "Resource not found."}
	} else if errors.As(err, &database) {
		switch database.Code {
		case "23505":
			failure = &fault{409, "conflict", "A resource with this identifier already exists."}
		case "23503", "23514", "22P02", "22008", "22007", "22003":
			failure = &fault{422, "validation_error", "Invalid reference, quantity or field value."}
		case "40001", "40P01":
			failure = &fault{409, "retry_required", "Concurrent modification; retry with the same idempotency key."}
		}
	}
	if failure.status == 500 {
		slog.Error("request failed", "error", err.Error())
	}
	send(writer, failure.status, map[string]any{"error": map[string]string{"code": failure.code, "message": failure.message}})
}
func decode(data []byte, target any) error {
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return invalid("Invalid JSON or unsupported field.")
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return invalid("Only one JSON object is allowed.")
	}
	return nil
}
func (api *API) route(router chi.Router, method, path, permission string, operation func(*session, *http.Request, []byte) (any, error)) {
	router.MethodFunc(method, "/api/v1"+path, func(writer http.ResponseWriter, request *http.Request) {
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
		ctx, cancel := context.WithTimeout(request.Context(), 100*time.Second)
		defer cancel()
		tx, err := api.pool.Begin(ctx)
		if err != nil {
			fail(writer, err)
			return
		}
		defer tx.Rollback(ctx)
		session := &session{ctx: ctx, tx: tx, org: org, actor: actor}
		var organizationID pgtype.UUID
		_ = organizationID.Scan(org)
		membership, membershipError := storedb.New(tx).GetMembership(ctx, storedb.GetMembershipParams{OrganizationID: organizationID, Subject: actor})
		err = membershipError
		session.role, session.branches = membership.Role, membership.BranchIds
		if errors.Is(err, pgx.ErrNoRows) {
			err = denied()
		}
		if err != nil {
			fail(writer, err)
			return
		}
		if !session.allowed(permission) {
			fail(writer, denied())
			return
		}
		_, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", org)
		if err != nil {
			fail(writer, err)
			return
		}
		data := []byte("{}")
		key := request.Header.Get("Idempotency-Key")
		action := request.Method + " " + request.URL.Path
		var hash string
		if method != "GET" {
			data, err = io.ReadAll(http.MaxBytesReader(writer, request.Body, 2<<20))
			if err != nil {
				fail(writer, invalid("Body must be at most 2 MiB."))
				return
			}
			if len(data) == 0 {
				data = []byte("{}")
			}
			if len(key) < 8 || len(key) > 128 {
				fail(writer, invalid("Idempotency-Key must contain 8 to 128 characters."))
				return
			}
			branches := append([]string(nil), session.branches...)
			sort.Strings(branches)
			digest := sha256.New()
			_, _ = digest.Write(data)
			_, _ = digest.Write([]byte("\x00" + session.role + "\x00" + strings.Join(branches, ",")))
			hash = hex.EncodeToString(digest.Sum(nil))
			if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", org); err != nil {
				fail(writer, err)
				return
			}
			var oldActor, oldAction, oldHash string
			var oldResponse json.RawMessage
			err = tx.QueryRow(ctx, "SELECT actor,action,request_hash,response FROM idempotency_records WHERE organization_id=$1 AND key=$2", org, key).Scan(&oldActor, &oldAction, &oldHash, &oldResponse)
			if err == nil {
				if oldActor != actor || oldAction != action || oldHash != hash {
					fail(writer, conflict("Idempotency key already used with a different request."))
					return
				}
				send(writer, 200, oldResponse)
				return
			}
			if !errors.Is(err, pgx.ErrNoRows) {
				fail(writer, err)
				return
			}
		}
		value, err := operation(session, request, data)
		if err != nil {
			fail(writer, err)
			return
		}
		if method != "GET" {
			if affectsStockHealth(request.URL.Path) {
				if err := session.reconcileStockAlerts(); err != nil {
					fail(writer, err)
					return
				}
			}
			encoded, marshalErr := json.Marshal(value)
			if marshalErr != nil {
				fail(writer, marshalErr)
				return
			}
			_, err = tx.Exec(ctx, "INSERT INTO idempotency_records(organization_id,key,actor,action,request_hash,response) VALUES($1,$2,$3,$4,$5,$6)", org, key, actor, action, hash, encoded)
			if err == nil {
				_, err = tx.Exec(ctx, "INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES($1,$2,$3,$4)", org, actor, action, request.URL.Path)
			}
			if err == nil {
				audiences, audienceErr := session.resourceAudiences(request, data, value)
				if audienceErr != nil {
					err = audienceErr
				} else {
					payload, marshalErr := json.Marshal(map[string]any{"resource_path": request.URL.Path, "resource_audiences": audiences})
					if marshalErr != nil {
						err = marshalErr
					} else {
						_, err = tx.Exec(ctx, "INSERT INTO outbox_events(organization_id,event_type,payload) VALUES($1,$2,$3)", org, action, payload)
					}
				}
			}
			if err != nil {
				fail(writer, err)
				return
			}
		}
		if err = tx.Commit(ctx); err != nil {
			fail(writer, err)
			return
		}
		send(writer, 200, value)
	})
}

func (session *session) allowed(permission string) bool {
	if session.role == "organization_admin" {
		return true
	}
	switch permission {
	case "read":
		return true
	case "catalog", "purchase":
		return session.role == "purchasing_manager"
	case "stock":
		return session.role == "inventory_operator" || session.role == "branch_manager"
	case "plan":
		return session.role == "purchasing_manager" || session.role == "branch_manager"
	case "approve":
		return session.role == "purchasing_manager" || session.role == "branch_manager"
	}
	return false
}
func (session *session) branch(branch string) error {
	if !validID(branch) {
		return invalid("Invalid branch identifier.")
	}
	if len(session.branches) > 0 {
		found := false
		for _, allowed := range session.branches {
			if allowed == branch {
				found = true
			}
		}
		if !found {
			return denied()
		}
	}
	var exists bool
	err := session.tx.QueryRow(session.ctx, "SELECT EXISTS(SELECT 1 FROM branches WHERE organization_id=$1 AND id=$2)", session.org, branch).Scan(&exists)
	if err != nil {
		return err
	}
	if !exists {
		return invalid("Branch not found in this organization.")
	}
	return nil
}
func (session *session) location(location string) error {
	if !validID(location) {
		return invalid("Invalid location.")
	}
	var branch string
	err := session.tx.QueryRow(session.ctx, "SELECT branch_id FROM locations WHERE organization_id=$1 AND id=$2", session.org, location).Scan(&branch)
	if err != nil {
		return err
	}
	return session.branch(branch)
}
func (session *session) object(query string, args ...any) (json.RawMessage, error) {
	var value json.RawMessage
	err := session.tx.QueryRow(session.ctx, "WITH _stocksense_record AS ("+query+") SELECT row_to_json(_stocksense_record) FROM _stocksense_record", args...).Scan(&value)
	return value, err
}
func (session *session) list(query string, args ...any) (any, error) {
	rows, err := session.tx.Query(session.ctx, "SELECT row_to_json(_stocksense_record) FROM ("+query+") _stocksense_record", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []json.RawMessage{}
	for rows.Next() {
		var value json.RawMessage
		if err := rows.Scan(&value); err != nil {
			return nil, err
		}
		items = append(items, value)
	}
	return map[string]any{"items": items}, rows.Err()
}
func bounds(request *http.Request) (int, int) {
	limit, _ := strconv.Atoi(request.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(request.URL.Query().Get("offset"))
	if limit < 1 || limit > 500 {
		limit = 100
	}
	if offset < 0 || offset > 100000 {
		offset = 0
	}
	return limit, offset
}
func required(values ...string) error {
	for _, value := range values {
		if strings.TrimSpace(value) == "" {
			return invalid("Required fields cannot be empty.")
		}
	}
	return nil
}
func ids(values ...string) error {
	for _, value := range values {
		if !validID(value) {
			return invalid(fmt.Sprintf("Invalid resource identifier: %s", value))
		}
	}
	return nil
}
