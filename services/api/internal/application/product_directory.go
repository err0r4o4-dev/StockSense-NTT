package application

import (
	"net/http"
	"net/url"
)

const productDirectoryQuery = `SELECT * FROM products WHERE organization_id=$1 AND (name ILIKE '%'||$2||'%' OR sku ILIKE '%'||$2||'%') AND ($3::uuid IS NULL OR category_id=$3) AND (NOT $4::boolean OR category_id IS NULL) AND ($5::text='all' OR ($5::text='active' AND archived_at IS NULL) OR ($5::text='archived' AND archived_at IS NOT NULL)) ORDER BY sku,id LIMIT $6 OFFSET $7`

func parseProductCategory(request *http.Request) (*string, bool, error) {
	parameters, err := url.ParseQuery(request.URL.RawQuery)
	if err != nil || len(parameters["category_id"]) > 1 {
		return nil, false, invalid("Category filter must be a single valid query parameter.")
	}
	values, present := parameters["category_id"]
	if !present {
		return nil, false, nil
	}
	value := values[0]
	if value == "none" {
		return nil, true, nil
	}
	if !validID(value) {
		return nil, false, invalid("Category filter must be a UUID or none for uncategorized products.")
	}
	return &value, false, nil
}

func (session *session) productDirectory(request *http.Request) (any, error) {
	category, uncategorized, err := parseProductCategory(request)
	if err != nil {
		return nil, err
	}
	status, err := parseCatalogStatus(request)
	if err != nil {
		return nil, err
	}
	limit, offset := bounds(request)
	// Keep the existing SKU/name ILIKE search contract, including wildcard behavior.
	// A foreign or absent category UUID returns an empty page, without a lookup oracle.
	return session.list(productDirectoryQuery, session.org, request.URL.Query().Get("search"), category, uncategorized, status, limit, offset)
}
