package application

import (
	"encoding/json"
	"sort"
)

// Quantities and shares come from authorized sales, never from client-side stock
// calculations. Category grouping uses the product's current category; null is
// retained as an explicit uncategorized bucket. Products include the top ten.
func (s *session) dashboardSalesBreakdowns() (map[string]any, error) {
	queries := []struct{ key, sql string }{
		{"best_selling_products", `WITH totals AS (
 SELECT p.id AS product_id,p.sku,p.name,sum(r.quantity_milli)::bigint AS quantity_milli
 FROM sales_records r JOIN products p ON p.organization_id=r.organization_id AND p.id=r.product_id
 WHERE r.organization_id=$1 AND (cardinality($2::uuid[])=0 OR r.branch_id=ANY($2::uuid[]))
 GROUP BY p.id,p.sku,p.name)
 SELECT *,coalesce(round(quantity_milli::numeric*10000/nullif(sum(quantity_milli) OVER (),0)),0)::integer AS share_bps
 FROM totals ORDER BY quantity_milli DESC,sku,product_id LIMIT 10`},
		{"sales_by_branch", `WITH totals AS (
 SELECT b.id AS branch_id,b.name,sum(r.quantity_milli)::bigint AS quantity_milli
 FROM sales_records r JOIN branches b ON b.organization_id=r.organization_id AND b.id=r.branch_id
 WHERE r.organization_id=$1 AND (cardinality($2::uuid[])=0 OR r.branch_id=ANY($2::uuid[]))
 GROUP BY b.id,b.name)
 SELECT *,coalesce(round(quantity_milli::numeric*10000/nullif(sum(quantity_milli) OVER (),0)),0)::integer AS share_bps
 FROM totals ORDER BY quantity_milli DESC,name,branch_id`},
		{"sales_by_category", `WITH totals AS (
 SELECT c.id AS category_id,c.name,sum(r.quantity_milli)::bigint AS quantity_milli
 FROM sales_records r JOIN products p ON p.organization_id=r.organization_id AND p.id=r.product_id
 LEFT JOIN product_categories c ON c.organization_id=p.organization_id AND c.id=p.category_id
 WHERE r.organization_id=$1 AND (cardinality($2::uuid[])=0 OR r.branch_id=ANY($2::uuid[]))
 GROUP BY c.id,c.name)
 SELECT *,coalesce(round(quantity_milli::numeric*10000/nullif(sum(quantity_milli) OVER (),0)),0)::integer AS share_bps
 FROM totals ORDER BY quantity_milli DESC,name NULLS LAST,category_id`},
	}
	result := make(map[string]any, len(queries))
	for _, q := range queries {
		value, err := s.list(q.sql, s.org, s.branches)
		if err != nil {
			return nil, err
		}
		result[q.key] = value.(map[string]any)["items"].([]json.RawMessage)
	}
	return result, nil
}

type dashboardSalesObservation struct {
	Date          string `json:"date"`
	QuantityMilli int64  `json:"quantity_milli"`
}

func aggregateDashboardSales(rows []dashboardSalesObservation) []dashboardSalesObservation {
	totals := make(map[string]int64, len(rows))
	for _, row := range rows {
		totals[row.Date] += row.QuantityMilli
	}
	dates := make([]string, 0, len(totals))
	for date := range totals {
		dates = append(dates, date)
	}
	sort.Strings(dates)
	result := make([]dashboardSalesObservation, 0, len(dates))
	for _, date := range dates {
		result = append(result, dashboardSalesObservation{Date: date, QuantityMilli: totals[date]})
	}
	return result
}
