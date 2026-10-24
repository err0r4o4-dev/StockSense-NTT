package purchasing

import (
	"errors"
	"math"
)

func LineCost(quantity, unitCost, moq, pack int64) (int64, error) {
	if quantity <= 0 || quantity > 1_000_000_000_000 || unitCost < 0 || unitCost > 1_000_000_000 || moq <= 0 || pack <= 0 || quantity < moq || quantity%pack != 0 {
		return 0, errors.New("quantity violates MOQ, pack size or limits")
	}
	if unitCost > math.MaxInt64/quantity {
		return 0, errors.New("line amount exceeds supported precision")
	}
	if quantity*unitCost%1000 != 0 {
		return 0, errors.New("line amount is not an exact currency minor unit")
	}
	return quantity * unitCost / 1000, nil
}

func CanTransition(status, action string) bool {
	switch action {
	case "submit":
		return status == "draft"
	case "approve", "reject":
		return status == "pending_approval"
	case "release":
		return status == "approved"
	case "receive":
		return status == "released" || status == "partially_received"
	case "cancel":
		return status == "draft" || status == "pending_approval" || status == "approved"
	}
	return false
}
