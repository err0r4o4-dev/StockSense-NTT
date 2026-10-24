package application

import (
	"strings"
	"unicode/utf8"
)

func (session *session) updateSupplier(id string, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var input struct {
		Name         string `json:"name"`
		Lead         *int   `json:"lead_time_days"`
		ExpectedName string `json:"expected_name"`
		ExpectedLead *int   `json:"expected_lead_time_days"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	input.Name = strings.TrimSpace(input.Name)
	if err := required(input.Name, input.ExpectedName); err != nil {
		return nil, err
	}
	if utf8.RuneCountInString(input.Name) > 200 || utf8.RuneCountInString(input.ExpectedName) > 200 || input.Lead == nil || input.ExpectedLead == nil || *input.Lead < 0 || *input.Lead > 365 || *input.ExpectedLead < 0 || *input.ExpectedLead > 365 {
		return nil, invalid("Supplier names must contain 1 to 200 characters; current and expected lead times must be explicit integers from 0 to 365 days.")
	}
	var currentName string
	var currentLead int
	var archivedAt any
	if err := session.tx.QueryRow(session.ctx, "SELECT name,lead_time_days,archived_at FROM suppliers WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&currentName, &currentLead, &archivedAt); err != nil {
		return nil, err
	}
	if archivedAt != nil {
		return nil, conflict("Archived suppliers must be restored before editing.")
	}
	if currentName != input.ExpectedName || currentLead != *input.ExpectedLead {
		return nil, conflict("Supplier details changed. Reload the current details before saving again.")
	}
	return session.object("UPDATE suppliers SET name=$3,lead_time_days=$4 WHERE organization_id=$1 AND id=$2 RETURNING *", session.org, id, input.Name, *input.Lead)
}
