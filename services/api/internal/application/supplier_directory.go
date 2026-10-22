package application

import (
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"
)

const supplierDirectoryQuery = `SELECT * FROM suppliers WHERE organization_id=$1 AND strpos(lower(name),lower($2))>0 AND ($3::text='all' OR ($3::text='active' AND archived_at IS NULL) OR ($3::text='archived' AND archived_at IS NOT NULL)) ORDER BY name,id LIMIT $4 OFFSET $5`

func parseSupplierSearch(request *http.Request) (string, error) {
	parameters, err := url.ParseQuery(request.URL.RawQuery)
	if err != nil || len(parameters["search"]) > 1 {
		return "", invalid("Supplier search must be a single valid query parameter.")
	}
	search := strings.TrimSpace(parameters.Get("search"))
	if !utf8.ValidString(search) || strings.ContainsRune(search, 0) || utf8.RuneCountInString(search) > 200 {
		return "", invalid("Supplier search must contain at most 200 valid characters without null characters.")
	}
	return search, nil
}

func (session *session) supplierDirectory(request *http.Request) (any, error) {
	search, err := parseSupplierSearch(request)
	if err != nil {
		return nil, err
	}
	status, err := parseCatalogStatus(request)
	if err != nil {
		return nil, err
	}
	limit, offset := bounds(request)
	return session.list(supplierDirectoryQuery, session.org, search, status, limit, offset)
}
