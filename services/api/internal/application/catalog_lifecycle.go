package application

import (
	"net/http"
	"net/url"
)

const (
	catalogStatusActive   = "active"
	catalogStatusArchived = "archived"
	catalogStatusAll      = "all"
)

func parseCatalogStatus(request *http.Request) (string, error) {
	parameters, err := url.ParseQuery(request.URL.RawQuery)
	if err != nil {
		return "", invalid("Status must be a single active, archived or all query parameter.")
	}
	values, present := parameters["status"]
	if !present {
		return catalogStatusActive, nil
	}
	if len(values) != 1 || values[0] == "" {
		return "", invalid("Status must be a single active, archived or all query parameter.")
	}
	switch values[0] {
	case catalogStatusActive, catalogStatusArchived, catalogStatusAll:
		return values[0], nil
	default:
		return "", invalid("Status must be active, archived or all.")
	}
}

type catalogLifecycleTable struct {
	table string
	label string
}

func catalogLifecycleResource(resource string) (catalogLifecycleTable, error) {
	switch resource {
	case "products":
		return catalogLifecycleTable{table: "products", label: "Product"}, nil
	case "suppliers":
		return catalogLifecycleTable{table: "suppliers", label: "Supplier"}, nil
	default:
		return catalogLifecycleTable{}, invalid("Unsupported catalog resource.")
	}
}

func (session *session) transitionCatalog(resource, id string, archive bool, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	table, err := catalogLifecycleResource(resource)
	if err != nil {
		return nil, err
	}
	var input struct {
		ExpectedVersion *int64 `json:"expected_version"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if input.ExpectedVersion == nil || *input.ExpectedVersion < 1 {
		return nil, invalid("Expected lifecycle version must be an integer of at least 1.")
	}

	var currentVersion int64
	var archivedAt any
	query := "SELECT lifecycle_version,archived_at FROM " + table.table + " WHERE organization_id=$1 AND id=$2 FOR UPDATE"
	if err := session.tx.QueryRow(session.ctx, query, session.org, id).Scan(&currentVersion, &archivedAt); err != nil {
		return nil, err
	}
	if currentVersion != *input.ExpectedVersion {
		return nil, conflict(table.label + " lifecycle changed. Reload it before trying again.")
	}
	currentlyArchived := archivedAt != nil
	if currentlyArchived == archive {
		if archive {
			return nil, conflict(table.label + " is already archived.")
		}
		return nil, conflict(table.label + " is already active.")
	}

	archivedValue := "NULL"
	if archive {
		archivedValue = "now()"
	}
	return session.object("UPDATE "+table.table+" SET archived_at="+archivedValue+",lifecycle_version=lifecycle_version+1 WHERE organization_id=$1 AND id=$2 RETURNING *", session.org, id)
}
