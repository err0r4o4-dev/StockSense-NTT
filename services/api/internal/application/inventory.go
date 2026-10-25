package application

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"stocksense/services/api/internal/modules/inventory"
)

func (session *session) move(location, product string, delta int64, reason string, reference any) error {
	if err := session.location(location); err != nil {
		return err
	}
	if err := ids(product); err != nil {
		return err
	}
	if delta == 0 {
		return invalid("Quantity cannot be zero.")
	}
	_, err := session.tx.Exec(session.ctx, "INSERT INTO inventory_balances(organization_id,location_id,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", session.org, location, product)
	if err != nil {
		return err
	}
	var hand, reserved int64
	err = session.tx.QueryRow(session.ctx, "SELECT on_hand_milli,reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 FOR UPDATE", session.org, location, product).Scan(&hand, &reserved)
	if err != nil {
		return err
	}
	next, err := inventory.ApplyMovement(hand, reserved, delta)
	if err != nil {
		return conflict(err.Error())
	}
	_, err = session.tx.Exec(session.ctx, "UPDATE inventory_balances SET on_hand_milli=$4,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", session.org, location, product, next)
	if err != nil {
		return err
	}
	_, err = session.tx.Exec(session.ctx, "INSERT INTO inventory_movements(organization_id,location_id,product_id,quantity_milli,reason,reference_id,actor) VALUES($1,$2,$3,$4,$5,$6,$7)", session.org, location, product, delta, reason, reference, session.actor)
	return err
}
func (api *API) inventoryRoutes(router chi.Router) {
	api.route(router, "GET", "/inventory", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		return session.inventoryBalances(request)
	})
	api.route(router, "POST", "/inventory/adjustments", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Location string `json:"location_id"`
			Product  string `json:"product_id"`
			Quantity int64  `json:"quantity_milli"`
			Reason   string `json:"reason"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := required(input.Reason); err != nil {
			return nil, err
		}
		if err := session.move(input.Location, input.Product, input.Quantity, input.Reason, nil); err != nil {
			return nil, err
		}
		return session.object("SELECT * FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", session.org, input.Location, input.Product)
	})
	api.route(router, "GET", "/inventory/movements", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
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
		if filters.product != "" && !validID(filters.product) {
			return nil, invalid("Invalid product filter identifier.")
		}
		limit, offset := bounds(request)
		return session.list("SELECT m.*,p.sku,p.name AS product_name,l.name AS location_name,l.branch_id,b.name AS branch_name FROM inventory_movements m JOIN locations l ON l.organization_id=m.organization_id AND l.id=m.location_id JOIN branches b ON b.organization_id=l.organization_id AND b.id=l.branch_id JOIN products p ON p.organization_id=m.organization_id AND p.id=m.product_id WHERE m.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[])) AND (NULLIF($5,'')::uuid IS NULL OR l.branch_id=NULLIF($5,'')::uuid) AND (NULLIF($6,'')::uuid IS NULL OR l.id=NULLIF($6,'')::uuid) AND (NULLIF($7,'')::uuid IS NULL OR m.product_id=NULLIF($7,'')::uuid) ORDER BY m.created_at DESC,m.id LIMIT $3 OFFSET $4", session.org, session.branches, limit, offset, filters.branch, filters.location, filters.product)
	})
	api.route(router, "GET", "/imports", "read", func(session *session, _ *http.Request, _ []byte) (any, error) {
		if len(session.branches) > 0 {
			return nil, denied()
		}
		return session.list(`SELECT id,organization_id,source,row_count,submitted_count,duplicate_count,status,actor,created_at,completed_at
FROM import_jobs WHERE organization_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`, session.org)
	})
	api.route(router, "POST", "/sales/import", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Source string `json:"source"`
			Rows   []struct {
				SourceID string `json:"source_id"`
				Branch   string `json:"branch_id"`
				Product  string `json:"product_id"`
				Date     string `json:"date"`
				Quantity *int64 `json:"quantity_milli"`
			} `json:"rows"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if required(input.Source) != nil || len(input.Rows) == 0 || len(input.Rows) > 10000 {
			return nil, invalid("Source and 1-10000 rows are required.")
		}
		var id string
		submitted := len(input.Rows)
		err := session.tx.QueryRow(session.ctx, `INSERT INTO import_jobs(organization_id,source,row_count,submitted_count,duplicate_count,status,actor)
VALUES($1,$2,0,$3,0,'processing',$4) RETURNING id`, session.org, input.Source, submitted, session.actor).Scan(&id)
		if err != nil {
			return nil, err
		}
		inserted := 0
		for _, row := range input.Rows {
			if err := session.branch(row.Branch); err != nil {
				return nil, err
			}
			if err := ids(row.Product); err != nil {
				return nil, err
			}
			date, err := time.Parse("2006-01-02", row.Date)
			if err != nil || date.After(time.Now().UTC().Truncate(24*time.Hour)) {
				return nil, invalid("Sales dates must be valid and not in the future.")
			}
			if row.SourceID == "" || row.Quantity == nil || *row.Quantity < 0 || *row.Quantity > inventory.MaxQuantity {
				return nil, invalid("Invalid sales row.")
			}
			var existingBranch, existingProduct, existingDate string
			var existingQuantity int64
			err = session.tx.QueryRow(session.ctx, "SELECT branch_id,product_id,to_char(date,'YYYY-MM-DD'),quantity_milli FROM sales_records WHERE organization_id=$1 AND source_id=$2", session.org, row.SourceID).Scan(&existingBranch, &existingProduct, &existingDate, &existingQuantity)
			if err == nil {
				if existingBranch != row.Branch || existingProduct != row.Product || existingDate != row.Date || existingQuantity != *row.Quantity {
					return nil, conflict("A source row already exists with different data.")
				}
				continue
			}
			command, err := session.tx.Exec(session.ctx, "INSERT INTO sales_records(organization_id,branch_id,product_id,date,quantity_milli,source_id,import_id) VALUES($1,$2,$3,$4,$5,$6,$7)", session.org, row.Branch, row.Product, row.Date, *row.Quantity, row.SourceID, id)
			if err != nil {
				return nil, err
			}
			inserted += int(command.RowsAffected())
		}
		duplicates := submitted - inserted
		_, err = session.tx.Exec(session.ctx, `UPDATE import_jobs
SET row_count=$3, duplicate_count=$4, status='committed', completed_at=clock_timestamp()
WHERE organization_id=$1 AND id=$2`, session.org, id, inserted, duplicates)
		return map[string]any{"id": id, "inserted": inserted, "duplicates": duplicates}, err
	})
	api.route(router, "GET", "/dashboard", "read", func(session *session, _ *http.Request, _ []byte) (any, error) {
		riskItems, err := session.stockHealth("", "")
		if err != nil {
			return nil, err
		}
		value, err := session.object(`SELECT
 (SELECT count(*) FROM products WHERE organization_id=$1) AS product_count,
 (SELECT count(*) FROM branches WHERE organization_id=$1 AND (cardinality($2::uuid[])=0 OR id=ANY($2::uuid[]))) AS branch_count,
 (SELECT coalesce(sum(b.on_hand_milli),0)::bigint FROM inventory_balances b JOIN locations l ON l.organization_id=b.organization_id AND l.id=b.location_id WHERE b.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))) AS total_on_hand_milli,
 (SELECT count(*) FROM purchase_orders p JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id WHERE p.organization_id=$1 AND p.status NOT IN ('completed','cancelled','rejected') AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))) AS open_purchase_orders,
 (SELECT count(*) FROM inventory_movements m JOIN locations l ON l.organization_id=m.organization_id AND l.id=m.location_id WHERE m.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))) AS movement_count,
	 now() AS evaluated_at`, session.org, session.branches)
		if err != nil {
			return nil, err
		}
		result := map[string]any{}
		if err := json.Unmarshal(value, &result); err != nil {
			return nil, err
		}
		for key, count := range summarizeStockHealth(riskItems) {
			result[key] = count
		}
		rows, err := session.tx.Query(session.ctx, `SELECT to_char(s.date,'YYYY-MM-DD'),sum(s.quantity_milli)::bigint
FROM sales_records s
WHERE s.organization_id=$1 AND (cardinality($2::uuid[])=0 OR s.branch_id=ANY($2::uuid[]))
GROUP BY s.date ORDER BY s.date`, session.org, session.branches)
		if err != nil {
			return nil, err
		}
		var sales []dashboardSalesObservation
		for rows.Next() {
			var observation dashboardSalesObservation
			if err := rows.Scan(&observation.Date, &observation.QuantityMilli); err != nil {
				rows.Close()
				return nil, err
			}
			sales = append(sales, observation)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
		sales = aggregateDashboardSales(sales)
		var totalSalesMilli int64
		for _, observation := range sales {
			totalSalesMilli += observation.QuantityMilli
		}
		result["sales_series"] = sales
		result["sales_total_milli"] = totalSalesMilli
		breakdowns, err := session.dashboardSalesBreakdowns()
		if err != nil {
			return nil, err
		}
		for key, items := range breakdowns {
			result[key] = items
		}
		return result, nil
	})
	api.route(router, "GET", "/audit", "admin", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		return session.list("SELECT * FROM audit_events WHERE organization_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3", session.org, limit, offset)
	})
}

type item struct {
	Product  string `json:"product_id"`
	Quantity int64  `json:"quantity_milli"`
}

func validateItems(items []item) error {
	if len(items) == 0 || len(items) > 100 {
		return invalid("Provide between 1 and 100 distinct product lines.")
	}
	seen := map[string]bool{}
	for _, line := range items {
		if !validID(line.Product) || line.Quantity <= 0 || line.Quantity > inventory.MaxQuantity || seen[line.Product] {
			return invalid("Invalid or duplicated product line.")
		}
		seen[line.Product] = true
	}
	return nil
}
func jsonBytes(value any) []byte { data, _ := json.Marshal(value); return data }
