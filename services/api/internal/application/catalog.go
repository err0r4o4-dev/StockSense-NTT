package application

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (api *API) me(writer http.ResponseWriter, request *http.Request) {
	subject := api.subject(request.Context())
	if subject == "" {
		fail(writer, &fault{401, "unauthorized", "Authentication required."})
		return
	}
	rows, err := api.pool.Query(request.Context(), "SELECT o.id,o.name,m.role,m.branch_ids::text[] FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE m.subject=$1 ORDER BY o.name", subject)
	if err != nil {
		fail(writer, err)
		return
	}
	defer rows.Close()
	items := []any{}
	for rows.Next() {
		var id, name, role string
		var branches []string
		if err = rows.Scan(&id, &name, &role, &branches); err != nil {
			fail(writer, err)
			return
		}
		items = append(items, map[string]any{"id": id, "organization_id": id, "name": name, "role": role, "branch_ids": branches})
	}
	if err = rows.Err(); err != nil {
		fail(writer, err)
		return
	}
	send(writer, 200, map[string]any{"subject": subject, "memberships": items})
}
func (api *API) organizations(writer http.ResponseWriter, request *http.Request) {
	subject := api.subject(request.Context())
	if subject == "" {
		fail(writer, &fault{401, "unauthorized", "Authentication required."})
		return
	}
	rows, err := api.pool.Query(request.Context(), "SELECT o.id,o.name,o.currency,m.role FROM organizations o JOIN memberships m ON m.organization_id=o.id WHERE m.subject=$1 ORDER BY o.name LIMIT 500", subject)
	if err != nil {
		fail(writer, err)
		return
	}
	defer rows.Close()
	items := []any{}
	for rows.Next() {
		var id, name, currency, role string
		if err = rows.Scan(&id, &name, &currency, &role); err != nil {
			fail(writer, err)
			return
		}
		items = append(items, map[string]string{"id": id, "name": name, "currency": currency, "role": role})
	}
	if err = rows.Err(); err != nil {
		fail(writer, err)
		return
	}
	send(writer, 200, map[string]any{"items": items})
}
func (api *API) createOrganization(writer http.ResponseWriter, request *http.Request) {
	subject := api.subject(request.Context())
	if subject == "" {
		fail(writer, &fault{401, "unauthorized", "Authentication required."})
		return
	}
	var input struct {
		Name     string `json:"name"`
		Currency string `json:"currency"`
	}
	body, readErr := io.ReadAll(http.MaxBytesReader(writer, request.Body, 4096))
	if readErr != nil || decode(body, &input) != nil || required(input.Name) != nil {
		fail(writer, invalid("Organization name is required."))
		return
	}
	if input.Currency == "" {
		input.Currency = "THB"
	}
	key := request.Header.Get("Idempotency-Key")
	if len(key) < 8 || len(key) > 128 {
		fail(writer, invalid("Idempotency-Key must contain 8 to 128 characters."))
		return
	}
	digest := sha256.Sum256(body)
	hash := hex.EncodeToString(digest[:])
	tx, err := api.pool.Begin(request.Context())
	if err != nil {
		fail(writer, err)
		return
	}
	defer tx.Rollback(request.Context())
	if _, err = tx.Exec(request.Context(), "SELECT pg_advisory_xact_lock(hashtextextended($1,1))", subject); err != nil {
		fail(writer, err)
		return
	}
	var previousHash string
	var previousResponse json.RawMessage
	err = tx.QueryRow(request.Context(), "SELECT request_hash,response FROM organization_creation_requests WHERE subject=$1 AND key=$2", subject, key).Scan(&previousHash, &previousResponse)
	if err == nil {
		if previousHash != hash {
			fail(writer, conflict("Idempotency key already used with a different request."))
			return
		}
		send(writer, 200, previousResponse)
		return
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		fail(writer, err)
		return
	}
	_, err = tx.Exec(request.Context(), "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", subject)
	var id string
	if err == nil {
		err = tx.QueryRow(request.Context(), "INSERT INTO organizations(name,currency) VALUES($1,$2) RETURNING id", strings.TrimSpace(input.Name), input.Currency).Scan(&id)
	}
	if err == nil {
		_, err = tx.Exec(request.Context(), "INSERT INTO memberships(organization_id,subject,role) VALUES($1,$2,'organization_admin')", id, subject)
	}
	if err == nil {
		_, err = tx.Exec(request.Context(), "SELECT set_config('app.organization_id',$1,true)", id)
	}
	if err == nil {
		_, err = tx.Exec(request.Context(), "INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES($1::uuid,$2,'organization.created',$1::text)", id, subject)
	}
	if err == nil {
		response := map[string]string{"id": id, "name": input.Name, "currency": input.Currency, "role": "organization_admin"}
		_, err = tx.Exec(request.Context(), "INSERT INTO organization_creation_requests(subject,key,request_hash,response) VALUES($1,$2,$3,$4)", subject, key, hash, jsonBytes(response))
	}
	if err == nil {
		err = tx.Commit(request.Context())
	}
	if err != nil {
		fail(writer, err)
		return
	}
	send(writer, 201, map[string]string{"id": id, "name": input.Name, "currency": input.Currency, "role": "organization_admin"})
}

func (api *API) catalogRoutes(router chi.Router) {
	api.route(router, "GET", "/branches", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		return session.list("SELECT id,name,code FROM branches WHERE organization_id=$1 AND (cardinality($2::uuid[])=0 OR id=ANY($2::uuid[])) ORDER BY name,id LIMIT $3 OFFSET $4", session.org, session.branches, limit, offset)
	})
	api.route(router, "POST", "/branches", "admin", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Name string `json:"name"`
			Code string `json:"code"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := required(input.Name, input.Code); err != nil {
			return nil, err
		}
		return session.object("INSERT INTO branches(organization_id,name,code) VALUES($1,$2,$3) RETURNING id,name,code", session.org, input.Name, input.Code)
	})
	api.route(router, "GET", "/locations", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		query, err := url.ParseQuery(request.URL.RawQuery)
		if err != nil {
			return nil, invalid("Invalid location filter parameters.")
		}
		branch, kind, search := query.Get("branch_id"), query.Get("kind"), strings.TrimSpace(query.Get("search"))
		if branch != "" && !validID(branch) {
			return nil, invalid("Invalid branch filter identifier.")
		}
		if branch != "" {
			if err := session.branch(branch); err != nil {
				return nil, err
			}
		}
		if !utf8.ValidString(search) || utf8.RuneCountInString(search) > 200 {
			return nil, invalid("Use at most 200 characters for location search.")
		}
		if kind != "" && kind != "shelf" && kind != "backroom" && kind != "warehouse" {
			return nil, invalid("Choose a supported location kind.")
		}
		limit, offset := bounds(request)
		return session.list("SELECT l.*,b.name AS branch_name FROM locations l JOIN branches b ON b.organization_id=l.organization_id AND b.id=l.branch_id WHERE l.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[])) AND (NULLIF($5,'')::uuid IS NULL OR l.branch_id=NULLIF($5,'')::uuid) AND ($6='' OR strpos(lower(l.name),lower($6))>0 OR strpos(lower(l.id::text),lower($6))>0) AND ($7='' OR l.kind=$7) ORDER BY l.name,l.id LIMIT $3 OFFSET $4", session.org, session.branches, limit, offset, branch, search, kind)
	})
	api.route(router, "POST", "/locations", "admin", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			BranchID string `json:"branch_id"`
			Name     string `json:"name"`
			Kind     string `json:"kind"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := session.branch(input.BranchID); err != nil {
			return nil, err
		}
		if err := required(input.Name, input.Kind); err != nil {
			return nil, err
		}
		return session.object("INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,$3,$4) RETURNING *", session.org, input.BranchID, input.Name, input.Kind)
	})
	api.route(router, "GET", "/products", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		return session.productDirectory(request)
	})
	api.route(router, "POST", "/products", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			SKU    string `json:"sku"`
			Name   string `json:"name"`
			Unit   string `json:"unit"`
			Safety int64  `json:"safety_stock_milli"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := required(input.SKU, input.Name); err != nil {
			return nil, err
		}
		if input.Unit == "" {
			input.Unit = "unit"
		}
		return session.object("INSERT INTO products(organization_id,sku,name,unit,safety_stock_milli) VALUES($1,$2,$3,$4,$5) RETURNING *", session.org, input.SKU, input.Name, input.Unit, input.Safety)
	})
	api.route(router, "GET", "/products/{id}", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		id := chi.URLParam(request, "id")
		if err := ids(id); err != nil {
			return nil, err
		}
		return session.object("SELECT * FROM products WHERE organization_id=$1 AND id=$2", session.org, id)
	})
	api.route(router, "PATCH", "/products/{id}", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.updateProduct(chi.URLParam(request, "id"), data)
	})
	api.route(router, "POST", "/products/{id}/archive", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.transitionCatalog("products", chi.URLParam(request, "id"), true, data)
	})
	api.route(router, "POST", "/products/{id}/restore", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.transitionCatalog("products", chi.URLParam(request, "id"), false, data)
	})
	api.route(router, "GET", "/suppliers", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		return session.supplierDirectory(request)
	})
	api.route(router, "POST", "/suppliers", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Name string `json:"name"`
			Lead int    `json:"lead_time_days"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := required(input.Name); err != nil {
			return nil, err
		}
		return session.object("INSERT INTO suppliers(organization_id,name,lead_time_days) VALUES($1,$2,$3) RETURNING *", session.org, input.Name, input.Lead)
	})
	api.route(router, "GET", "/suppliers/{id}", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		id := chi.URLParam(request, "id")
		if err := ids(id); err != nil {
			return nil, err
		}
		return session.object("SELECT * FROM suppliers WHERE organization_id=$1 AND id=$2", session.org, id)
	})
	api.route(router, "PATCH", "/suppliers/{id}", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.updateSupplier(chi.URLParam(request, "id"), data)
	})
	api.route(router, "POST", "/suppliers/{id}/archive", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.transitionCatalog("suppliers", chi.URLParam(request, "id"), true, data)
	})
	api.route(router, "POST", "/suppliers/{id}/restore", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.transitionCatalog("suppliers", chi.URLParam(request, "id"), false, data)
	})
	api.route(router, "GET", "/supplier-products", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		return session.supplierCatalog(request)
	})
	api.route(router, "POST", "/supplier-products", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		return session.saveSupplierTerms(data)
	})
	api.route(router, "GET", "/approval-policies", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		return session.paginatedList("SELECT * FROM approval_policies WHERE organization_id=$1 AND (branch_id IS NULL OR cardinality($2::uuid[])=0 OR branch_id=ANY($2::uuid[])) ORDER BY min_amount_minor DESC,(category_id IS NOT NULL) DESC,(risk_level IS NOT NULL) DESC,id LIMIT $3 OFFSET $4", limit, offset, session.org, session.branches, limit+1, offset)
	})
	api.route(router, "POST", "/approval-policies", "admin", func(session *session, _ *http.Request, data []byte) (any, error) {
		return session.createApprovalPolicy(data)
	})
	api.route(router, "GET", "/memberships", "admin", func(session *session, _ *http.Request, _ []byte) (any, error) {
		return session.list("SELECT subject,role,branch_ids FROM memberships WHERE organization_id=$1 ORDER BY subject LIMIT 500", session.org)
	})
	api.route(router, "POST", "/memberships", "admin", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Subject  string   `json:"subject"`
			Role     string   `json:"role"`
			Branches []string `json:"branch_ids"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := required(input.Subject, input.Role); err != nil {
			return nil, err
		}
		if input.Subject == session.actor {
			return nil, conflict("Cannot change your own administrative membership.")
		}
		for _, branch := range input.Branches {
			if err := session.branch(branch); err != nil {
				return nil, err
			}
		}
		if input.Branches == nil {
			input.Branches = []string{}
		}
		_, err := session.tx.Exec(session.ctx, "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", input.Subject)
		if err != nil {
			return nil, err
		}
		return session.object("INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,$3,$4::uuid[]) ON CONFLICT(organization_id,subject) DO UPDATE SET role=excluded.role,branch_ids=excluded.branch_ids RETURNING *", session.org, input.Subject, input.Role, input.Branches)
	})
}
