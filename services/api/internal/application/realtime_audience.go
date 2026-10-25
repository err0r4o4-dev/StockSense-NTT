package application

import (
	"encoding/json"
	"net/http"
	"sort"
	"strings"
)

func (session *session) resourceAudiences(request *http.Request, body []byte, result any) ([]string, error) {
	path := request.URL.Path
	switch {
	case path == "/api/v1/memberships" || strings.HasPrefix(path, "/api/v1/memberships/"):
		return []string{"all", "administration"}, nil
	case sharedCatalogMutation(path):
		return []string{"all", "catalog"}, nil
	}
	if !knownBranchMutation(path) {
		return []string{"all"}, nil
	}
	if path == "/api/v1/stock-alerts/evaluate" {
		rows, err := session.tx.Query(session.ctx, "SELECT id::text FROM branches WHERE organization_id=$1 AND (cardinality($2::uuid[])=0 OR id=ANY($2::uuid[])) ORDER BY id", session.org, session.branches)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		audiences := []string{"all"}
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			audiences = append(audiences, id)
		}
		return audiences, rows.Err()
	}
	branches := map[string]struct{}{}
	locations := map[string]struct{}{}
	for _, payload := range [][]byte{body, marshalResult(result)} {
		var value any
		if json.Unmarshal(payload, &value) == nil {
			collectRealtimeReferences(value, branches, locations)
		}
	}
	if id := chiRouteResourceID(path, "transfers"); id != "" {
		var source, destination string
		if err := session.tx.QueryRow(session.ctx, `SELECT source.branch_id::text,destination.branch_id::text
FROM transfer_orders transfer
JOIN locations source ON source.organization_id=transfer.organization_id AND source.id=transfer.source_location_id
JOIN locations destination ON destination.organization_id=transfer.organization_id AND destination.id=transfer.destination_location_id
WHERE transfer.organization_id=$1 AND transfer.id=$2`, session.org, id).Scan(&source, &destination); err == nil {
			branches[source], branches[destination] = struct{}{}, struct{}{}
		}
	}
	if id := chiRouteResourceID(path, "purchase-orders"); id != "" {
		var branch string
		if err := session.tx.QueryRow(session.ctx, `SELECT location.branch_id::text FROM purchase_orders purchase
JOIN locations location ON location.organization_id=purchase.organization_id AND location.id=purchase.location_id
WHERE purchase.organization_id=$1 AND purchase.id=$2`, session.org, id).Scan(&branch); err == nil {
			branches[branch] = struct{}{}
		}
	}
	if id := chiRouteResourceID(path, "inventory/counts"); id != "" {
		var location string
		if err := session.tx.QueryRow(session.ctx, "SELECT location_id::text FROM stock_counts WHERE organization_id=$1 AND id=$2", session.org, id).Scan(&location); err == nil {
			locations[location] = struct{}{}
		}
	}
	if id := chiRouteResourceID(path, "replenishments"); id != "" {
		var source, destination string
		if err := session.tx.QueryRow(session.ctx, "SELECT source_location_id::text,destination_location_id::text FROM replenishment_tasks WHERE organization_id=$1 AND id=$2", session.org, id).Scan(&source, &destination); err == nil {
			locations[source], locations[destination] = struct{}{}, struct{}{}
		}
	}
	for location := range locations {
		var branch string
		if err := session.tx.QueryRow(session.ctx, "SELECT branch_id::text FROM locations WHERE organization_id=$1 AND id=$2", session.org, location).Scan(&branch); err != nil {
			continue
		}
		branches[branch] = struct{}{}
	}
	if path == "/api/v1/sales/import" {
		var input struct {
			Rows []struct {
				Branch string `json:"branch_id"`
			} `json:"rows"`
		}
		if json.Unmarshal(body, &input) == nil {
			for _, row := range input.Rows {
				if validID(row.Branch) {
					branches[strings.ToLower(row.Branch)] = struct{}{}
				}
			}
		}
	}
	authorizedBranches := map[string]struct{}{}
	for branch := range branches {
		if !validID(branch) {
			continue
		}
		if err := session.branch(branch); err != nil {
			continue
		}
		authorizedBranches[strings.ToLower(branch)] = struct{}{}
	}
	values := []string{"all"}
	for branch := range authorizedBranches {
		values = append(values, branch)
	}
	if len(values) == 1 {
		// A successful mutation with no safely resolved resource scope is still
		// visible to unrestricted observers only.
		return values, nil
	}
	sort.Strings(values)
	return values, nil
}

func knownBranchMutation(path string) bool {
	for _, prefix := range []string{
		"/api/v1/locations", "/api/v1/inventory/adjustments", "/api/v1/inventory/counts",
		"/api/v1/inventory/snapshots", "/api/v1/transfers", "/api/v1/replenishments",
		"/api/v1/purchase-orders", "/api/v1/sales/import", "/api/v1/forecasts",
		"/api/v1/stock-alerts",
	} {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

func sharedCatalogMutation(path string) bool {
	for _, prefix := range []string{
		"/api/v1/products", "/api/v1/suppliers", "/api/v1/supplier-products",
		"/api/v1/product-categories", "/api/v1/product-barcodes", "/api/v1/product-units",
		"/api/v1/approval-policies", "/api/v1/transfer-policies",
	} {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

func marshalResult(value any) []byte {
	encoded, _ := json.Marshal(value)
	return encoded
}

func collectRealtimeReferences(value any, branches, locations map[string]struct{}) {
	switch typed := value.(type) {
	case map[string]any:
		for key, child := range typed {
			text, ok := child.(string)
			if ok && validID(text) {
				switch key {
				case "branch_id", "source_branch_id", "destination_branch_id":
					branches[strings.ToLower(text)] = struct{}{}
				case "location_id", "source_location_id", "destination_location_id":
					locations[strings.ToLower(text)] = struct{}{}
				}
			}
			collectRealtimeReferences(child, branches, locations)
		}
	case []any:
		for _, child := range typed {
			collectRealtimeReferences(child, branches, locations)
		}
	}
}

func chiRouteResourceID(path, root string) string {
	parts := strings.Split(strings.Trim(path, "/"), "/")
	rootParts := strings.Split(root, "/")
	for index := 0; index+len(rootParts) < len(parts); index++ {
		matches := true
		for offset, segment := range rootParts {
			if parts[index+offset] != segment {
				matches = false
				break
			}
		}
		if matches && validID(parts[index+len(rootParts)]) {
			return parts[index+len(rootParts)]
		}
	}
	return ""
}
