package application

import (
	"encoding/json"
	"net/http"
	"net/url"
	"unicode/utf8"
)

type inventoryFilters struct {
	search, branch, location, orderBy string
}

type locationHistoryFilters struct {
	branch, location, product string
}

func parseLocationHistoryFilters(request *http.Request) (locationHistoryFilters, error) {
	query, err := url.ParseQuery(request.URL.RawQuery)
	if err != nil {
		return locationHistoryFilters{}, invalid("Invalid history filter parameters.")
	}
	filters := locationHistoryFilters{branch: query.Get("branch_id"), location: query.Get("location_id"), product: query.Get("product_id")}
	for _, id := range []string{filters.branch, filters.location, filters.product} {
		if id != "" && !validID(id) {
			return filters, invalid("Invalid history filter identifier.")
		}
	}
	return filters, nil
}

func parseInventoryFilters(request *http.Request) (inventoryFilters, error) {
	query, err := url.ParseQuery(request.URL.RawQuery)
	if err != nil {
		return inventoryFilters{}, invalid("Invalid inventory filter parameters.")
	}
	filters := inventoryFilters{search: query.Get("search"), branch: query.Get("branch_id"), location: query.Get("location_id")}
	if !utf8.ValidString(filters.search) || utf8.RuneCountInString(filters.search) > 200 {
		return filters, invalid("Use at most 200 characters for inventory search.")
	}
	for _, id := range []string{filters.branch, filters.location} {
		if id != "" && !validID(id) {
			return filters, invalid("Invalid inventory filter identifier.")
		}
	}
	// Only fixed SQL fragments may be used as ORDER BY; never interpolate input.
	orders := map[string]string{
		"": "p.sku,l.name,p.id,l.id", "sku": "p.sku,l.name,p.id,l.id",
		"name":           "p.name,p.sku,l.name,p.id,l.id",
		"available_asc":  "available_milli ASC,p.sku,p.id,l.id",
		"available_desc": "available_milli DESC,p.sku,p.id,l.id",
		"updated_desc":   "b.updated_at DESC,p.sku,p.id,l.id",
	}
	var ok bool
	filters.orderBy, ok = orders[query.Get("sort")]
	if !ok {
		return filters, invalid("Choose a supported inventory sort order.")
	}
	return filters, nil
}

func (session *session) inventoryBalances(request *http.Request) (any, error) {
	filters, err := parseInventoryFilters(request)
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
	result, err := session.list(`SELECT b.*,b.on_hand_milli-b.reserved_milli AS available_milli,
p.name AS product_name,p.sku,p.unit,l.name AS location_name,l.kind,l.branch_id,br.name AS branch_name
FROM inventory_balances b
JOIN products p ON p.organization_id=b.organization_id AND p.id=b.product_id
JOIN locations l ON l.organization_id=b.organization_id AND l.id=b.location_id
JOIN branches br ON br.organization_id=b.organization_id AND br.id=l.branch_id
WHERE b.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))
AND ($5='' OR strpos(lower(p.sku),lower($5))>0 OR strpos(lower(p.name),lower($5))>0)
AND (NULLIF($6,'')::uuid IS NULL OR l.branch_id=NULLIF($6,'')::uuid)
AND (NULLIF($7,'')::uuid IS NULL OR l.id=NULLIF($7,'')::uuid)
ORDER BY `+filters.orderBy+` LIMIT $3 OFFSET $4`, session.org, session.branches, limit, offset, filters.search, filters.branch, filters.location)
	if err != nil {
		return nil, err
	}
	health, err := session.stockHealth(filters.branch, "")
	if err != nil {
		return nil, err
	}
	byPair := map[string]stockHealth{}
	for _, item := range health {
		byPair[item.Branch+":"+item.Product] = item
	}
	value := result.(map[string]any)
	enriched := []map[string]any{}
	for _, raw := range value["items"].([]json.RawMessage) {
		var item map[string]any
		if err := json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		assessment, ok := byPair[item["branch_id"].(string)+":"+item["product_id"].(string)]
		item["branch_stock_severity"] = "unknown"
		if ok {
			item["branch_stock_severity"] = assessment.Severity
			item["branch_stock_reason"] = assessment.Reason
		}
		enriched = append(enriched, item)
	}
	value["items"] = enriched
	return value, nil
}
