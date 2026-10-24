package application

import (
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestInventoryFilterValidation(t *testing.T) {
	for _, value := range []string{"rice_%'", "ข้าว", strings.Repeat("ก", 200)} {
		filters, err := parseInventoryFilters(httptest.NewRequest("GET", "/inventory?search="+url.QueryEscape(value), nil))
		if err != nil || filters.search != value {
			t.Fatalf("literal search must survive unchanged: %q %v", filters.search, err)
		}
	}
	for _, query := range []string{"search=" + url.QueryEscape(strings.Repeat("ก", 201)), "branch_id=no", "location_id=no", "sort=sku;DROP+TABLE+products", "sort=unknown"} {
		if _, err := parseInventoryFilters(httptest.NewRequest("GET", "/inventory?"+query, nil)); err == nil {
			t.Fatalf("expected validation failure for %q", query)
		}
	}
	for _, order := range []string{"", "sku", "name", "available_asc", "available_desc", "updated_desc"} {
		filters, err := parseInventoryFilters(httptest.NewRequest("GET", "/inventory?sort="+order, nil))
		if err != nil || !strings.HasSuffix(filters.orderBy, "p.id,l.id") {
			t.Fatalf("sort must be allowlisted with stable identity ties: %q %v", filters.orderBy, err)
		}
	}
}
