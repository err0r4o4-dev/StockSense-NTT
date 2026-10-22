package application

import (
	"strings"
	"unicode/utf8"
)

func (session *session) updateProduct(id string, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var input struct {
		SKU            string `json:"sku"`
		Name           string `json:"name"`
		Safety         *int64 `json:"safety_stock_milli"`
		ExpectedSKU    string `json:"expected_sku"`
		ExpectedName   string `json:"expected_name"`
		ExpectedSafety *int64 `json:"expected_safety_stock_milli"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	input.SKU, input.Name = strings.TrimSpace(input.SKU), strings.TrimSpace(input.Name)
	if err := required(input.SKU, input.Name, input.ExpectedSKU, input.ExpectedName); err != nil {
		return nil, err
	}
	if utf8.RuneCountInString(input.SKU) > 80 || utf8.RuneCountInString(input.ExpectedSKU) > 80 || utf8.RuneCountInString(input.Name) > 200 || utf8.RuneCountInString(input.ExpectedName) > 200 || input.Safety == nil || input.ExpectedSafety == nil || *input.Safety < 0 || *input.Safety > 1000000000000 || *input.ExpectedSafety < 0 || *input.ExpectedSafety > 1000000000000 {
		return nil, invalid("SKU must contain 1–80 characters, name 1–200 characters, and current/expected safety stock must be explicit integers from 0 to 1000000000000 thousandths.")
	}
	var currentSKU, currentName string
	var currentSafety int64
	var archivedAt any
	if err := session.tx.QueryRow(session.ctx, "SELECT sku,name,safety_stock_milli,archived_at FROM products WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&currentSKU, &currentName, &currentSafety, &archivedAt); err != nil {
		return nil, err
	}
	if archivedAt != nil {
		return nil, conflict("Archived products must be restored before editing.")
	}
	if currentSKU != input.ExpectedSKU || currentName != input.ExpectedName || currentSafety != *input.ExpectedSafety {
		return nil, conflict("Product details changed. Reload the latest product details before saving again.")
	}
	return session.object("UPDATE products SET sku=$3,name=$4,safety_stock_milli=$5 WHERE organization_id=$1 AND id=$2 RETURNING *", session.org, id, input.SKU, input.Name, *input.Safety)
}
