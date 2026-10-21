package application

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

type receiptItem struct {
	Product  string  `json:"product_id"`
	Quantity *int64  `json:"quantity_milli"`
	Accepted *int64  `json:"accepted_milli"`
	Rejected *int64  `json:"rejected_milli"`
	Reason   *string `json:"rejection_reason"`
}

type receiptLine struct {
	Product  string
	Accepted int64
	Rejected int64
	Reason   *string
}

func validateReceiptLines(items []receiptItem) ([]receiptLine, error) {
	if len(items) == 0 {
		return nil, invalid("At least one item is required.")
	}
	if len(items) > 100 {
		return nil, invalid("At most 100 items can be received at once.")
	}
	seen := map[string]bool{}
	lines := make([]receiptLine, 0, len(items))
	for _, item := range items {
		if err := ids(item.Product); err != nil {
			return nil, err
		}
		if seen[item.Product] {
			return nil, invalid("Duplicate product lines are prohibited.")
		}
		seen[item.Product] = true

		var accepted int64
		if item.Accepted != nil {
			accepted = *item.Accepted
		} else if item.Quantity != nil {
			accepted = *item.Quantity
		}
		if accepted < 0 || accepted > 1_000_000_000_000 {
			return nil, invalid("Accepted quantity must be non-negative.")
		}

		var rejected int64
		if item.Rejected != nil {
			rejected = *item.Rejected
		}
		if rejected < 0 || rejected > 1_000_000_000_000 {
			return nil, invalid("Rejected quantity must be non-negative.")
		}

		if accepted+rejected <= 0 {
			return nil, invalid("Total received and rejected quantity must be positive.")
		}

		var reason *string
		if item.Reason != nil {
			trimmed := strings.TrimSpace(*item.Reason)
			if len(trimmed) > 500 {
				return nil, invalid("Rejection reason cannot exceed 500 characters.")
			}
			if trimmed != "" {
				reason = &trimmed
			}
		}

		if rejected > 0 {
			if reason == nil || *reason == "" {
				return nil, invalid("Rejection reason is required when rejected quantity is greater than zero.")
			}
		}

		lines = append(lines, receiptLine{
			Product:  item.Product,
			Accepted: accepted,
			Rejected: rejected,
			Reason:   reason,
		})
	}
	return lines, nil
}

func (api *API) receiptRoutes(router chi.Router) {
	api.route(router, "GET", "/receipts", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		if len(session.branches) > 0 {
			return nil, denied()
		}
		limit, offset := bounds(request)
		docID := request.URL.Query().Get("document_id")
		if docID != "" {
			if err := ids(docID); err != nil {
				return nil, err
			}
		}
		docType := request.URL.Query().Get("document_type")
		if docType != "" && docType != "purchase" && docType != "transfer" {
			return nil, invalid("Document type must be purchase or transfer.")
		}
		return session.paginatedList(`SELECT r.*,
 (SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb)
  FROM goods_receipt_items i
  WHERE i.organization_id=r.organization_id AND i.goods_receipt_id=r.id) AS items
 FROM goods_receipts r
 WHERE r.organization_id=$1
   AND ($2::uuid IS NULL OR r.document_id=$2)
   AND ($3::text IS NULL OR r.document_type=$3)
 ORDER BY r.created_at DESC, r.id
 LIMIT $4 OFFSET $5`, limit, offset, session.org, nilIfEmpty(docID), nilIfEmpty(docType), limit+1, offset)
	})
}
