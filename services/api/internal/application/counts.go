package application

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"stocksense/services/api/internal/modules/inventory"
)

type countedItem struct {
	Product string `json:"product_id"`
	Counted *int64 `json:"counted_milli"`
}
type countInput struct {
	Location string        `json:"location_id"`
	Reason   string        `json:"reason"`
	Items    []countedItem `json:"items"`
}

func (api *API) countRoutes(router chi.Router) {
	api.route(router, "GET", "/inventory/counts", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		filters, err := parseLocationHistoryFilters(request)
		if err != nil {
			return nil, err
		}
		if filters.branch != "" {
			if err := session.branch(filters.branch); err != nil {
				return nil, err
			}
		}
		if filters.location != "" {
			if err := session.location(filters.location); err != nil {
				return nil, err
			}
		}
		limit, offset := bounds(request)
		return session.list(`SELECT c.*,l.name AS location_name,l.branch_id,b.name AS branch_name,
   (SELECT coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('sku',p.sku,'product_name',p.name) ORDER BY p.sku),'[]'::jsonb) FROM stock_count_items i JOIN products p ON p.organization_id=i.organization_id AND p.id=i.product_id WHERE i.organization_id=c.organization_id AND i.stock_count_id=c.id) AS items
   FROM stock_counts c JOIN locations l ON l.organization_id=c.organization_id AND l.id=c.location_id JOIN branches b ON b.organization_id=l.organization_id AND b.id=l.branch_id WHERE c.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[])) AND (NULLIF($5,'')::uuid IS NULL OR l.branch_id=NULLIF($5,'')::uuid) AND (NULLIF($6,'')::uuid IS NULL OR l.id=NULLIF($6,'')::uuid) ORDER BY c.created_at DESC,c.id LIMIT $3 OFFSET $4`, session.org, session.branches, limit, offset, filters.branch, filters.location)
	})
	api.route(router, "POST", "/inventory/counts", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input countInput
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		id, err := session.createCount(input, "", "", "", nil)
		if err != nil {
			return nil, err
		}
		return session.countObject(id)
	})
	for _, action := range []string{"apply", "cancel"} {
		api.route(router, "POST", "/inventory/counts/{id}/"+action, "stock", func(session *session, request *http.Request, _ []byte) (any, error) {
			return session.countAction(chi.URLParam(request, "id"), action)
		})
	}
	api.route(router, "POST", "/inventory/snapshots", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Source     string        `json:"source"`
			SnapshotID string        `json:"snapshot_id"`
			Location   string        `json:"location_id"`
			ObservedAt time.Time     `json:"observed_at"`
			Items      []countedItem `json:"items"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := session.location(input.Location); err != nil {
			return nil, err
		}
		if strings.TrimSpace(input.Source) == "" || len(input.Source) > 200 || strings.TrimSpace(input.SnapshotID) == "" || len(input.SnapshotID) > 200 || input.ObservedAt.IsZero() || input.ObservedAt.After(time.Now().UTC()) {
			return nil, invalid("Snapshots require a source, stable snapshot_id and non-future observed_at.")
		}
		digest := sha256.Sum256(data)
		hash := hex.EncodeToString(digest[:])
		var existingID, existingHash string
		err := session.tx.QueryRow(session.ctx, "SELECT id,request_hash FROM stock_counts WHERE organization_id=$1 AND source=$2 AND snapshot_id=$3", session.org, input.Source, input.SnapshotID).Scan(&existingID, &existingHash)
		if err == nil {
			if existingHash != hash {
				return nil, conflict("Snapshot identifier already used with different content.")
			}
			return session.countObject(existingID)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		id, err := session.createCount(countInput{input.Location, "Snapshot reconciliation", input.Items}, input.Source, input.SnapshotID, hash, &input.ObservedAt)
		if err != nil {
			return nil, err
		}
		return session.countAction(id, "apply")
	})
}

func (session *session) countObject(id string) (any, error) {
	return session.object(`SELECT c.*,(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.product_id),'[]'::jsonb) FROM stock_count_items i WHERE i.organization_id=c.organization_id AND i.stock_count_id=c.id) AS items FROM stock_counts c WHERE c.organization_id=$1 AND c.id=$2`, session.org, id)
}

func (session *session) createCount(input countInput, source, snapshotID, hash string, observedAt *time.Time) (string, error) {
	if err := session.location(input.Location); err != nil {
		return "", err
	}
	if err := required(input.Reason); err != nil {
		return "", err
	}
	if len(input.Reason) > 500 || len(input.Items) == 0 || len(input.Items) > 100 {
		return "", invalid("A count needs a reason and between 1 and 100 distinct products.")
	}
	seen := map[string]bool{}
	for _, line := range input.Items {
		if !validID(line.Product) || line.Counted == nil || *line.Counted < 0 || *line.Counted > inventory.MaxQuantity || seen[line.Product] {
			return "", invalid("Invalid or duplicated count item; counted_milli is required (zero is valid).")
		}
		seen[line.Product] = true
	}
	var id string
	err := session.tx.QueryRow(session.ctx, "INSERT INTO stock_counts(organization_id,location_id,actor,reason,source,snapshot_id,request_hash,observed_at) VALUES($1,$2,$3,$4,nullif($5,''),nullif($6,''),nullif($7,''),$8) RETURNING id", session.org, input.Location, session.actor, input.Reason, source, snapshotID, hash, observedAt).Scan(&id)
	if err != nil {
		return "", err
	}
	for _, line := range input.Items {
		if observedAt != nil {
			var stale bool
			err = session.tx.QueryRow(session.ctx, "SELECT EXISTS(SELECT 1 FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND updated_at>$4)", session.org, input.Location, line.Product, observedAt).Scan(&stale)
			if err != nil {
				return "", err
			}
			if stale {
				return "", conflict("Stock or reservations changed after this snapshot; reconcile using a fresh snapshot.")
			}
		}
		_, err = session.tx.Exec(session.ctx, "INSERT INTO inventory_balances(organization_id,location_id,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", session.org, input.Location, line.Product)
		if err != nil {
			return "", err
		}
		_, err = session.tx.Exec(session.ctx, `INSERT INTO stock_count_items(organization_id,stock_count_id,product_id,counted_milli,expected_on_hand_milli,expected_reserved_milli,balance_updated_at) SELECT organization_id,$4,product_id,$5,on_hand_milli,reserved_milli,updated_at FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3`, session.org, input.Location, line.Product, id, line.Counted)
		if err != nil {
			return "", err
		}
	}
	return id, nil
}

func (session *session) countAction(id, action string) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var status, location string
	err := session.tx.QueryRow(session.ctx, "SELECT status,location_id FROM stock_counts WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&status, &location)
	if err != nil {
		return nil, err
	}
	if err = session.location(location); err != nil {
		return nil, err
	}
	if status != "draft" {
		return nil, conflict("Only a draft count can be applied or cancelled.")
	}
	next := "cancelled"
	if action == "apply" {
		rows, err := session.tx.Query(session.ctx, `SELECT i.product_id,i.variance_milli,i.counted_milli>=b.reserved_milli,
    i.balance_updated_at=b.updated_at AND i.expected_on_hand_milli=b.on_hand_milli AND i.expected_reserved_milli=b.reserved_milli
    FROM stock_count_items i JOIN inventory_balances b ON b.organization_id=i.organization_id AND b.location_id=$3 AND b.product_id=i.product_id
    WHERE i.organization_id=$1 AND i.stock_count_id=$2 ORDER BY i.product_id FOR UPDATE OF b`, session.org, id, location)
		if err != nil {
			return nil, err
		}
		lines := []item{}
		for rows.Next() {
			var line item
			var preservesReservations, fresh bool
			if err = rows.Scan(&line.Product, &line.Quantity, &preservesReservations, &fresh); err != nil {
				rows.Close()
				return nil, err
			}
			if !fresh || !preservesReservations {
				rows.Close()
				return nil, conflict("Count is stale or below reserved stock; investigate and recount before applying.")
			}
			lines = append(lines, line)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
		if len(lines) == 0 {
			return nil, conflict("Count contains no products.")
		}
		for _, line := range lines {
			if line.Quantity != 0 {
				if err = session.move(location, line.Product, line.Quantity, "Physical count reconciliation", id); err != nil {
					return nil, err
				}
			}
		}
		next = "applied"
	}
	_, err = session.tx.Exec(session.ctx, "UPDATE stock_counts SET status=$3,applied_at=CASE WHEN $3='applied' THEN now() END WHERE organization_id=$1 AND id=$2", session.org, id, next)
	if err != nil {
		return nil, err
	}
	return session.countObject(id)
}
