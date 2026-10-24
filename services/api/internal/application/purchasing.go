package application

import (
	"math"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"stocksense/services/api/internal/modules/purchasing"
)

type purchaseOrderInput struct {
	Supplier string `json:"supplier_id"`
	Location string `json:"location_id"`
	Expected string `json:"expected_date"`
	Items    []item `json:"items"`
	Version  *int   `json:"version,omitempty"`
}

type pricedPurchaseOrder struct {
	supplierName, currency string
	lead                   int
	total                  int64
	costs                  []int64
}

func (session *session) pricePurchaseOrder(input purchaseOrderInput) (pricedPurchaseOrder, error) {
	var order pricedPurchaseOrder
	if err := ids(input.Supplier, input.Location); err != nil {
		return order, err
	}
	if err := session.location(input.Location); err != nil {
		return order, err
	}
	if err := session.activeSupplierReference(input.Supplier); err != nil {
		return order, err
	}
	if err := validateItems(input.Items); err != nil {
		return order, err
	}
	if _, err := time.Parse("2006-01-02", input.Expected); err != nil {
		return order, invalid("Expected arrival date is required.")
	}
	err := session.tx.QueryRow(session.ctx, "SELECT s.name,s.lead_time_days,o.currency FROM suppliers s JOIN organizations o ON o.id=s.organization_id WHERE s.organization_id=$1 AND s.id=$2", session.org, input.Supplier).Scan(&order.supplierName, &order.lead, &order.currency)
	if err != nil {
		return order, err
	}
	order.costs = make([]int64, len(input.Items))
	for index, line := range input.Items {
		if err := metadataActiveProduct(session, line.Product); err != nil {
			return order, err
		}
		var moq, pack int64
		err = session.tx.QueryRow(session.ctx, "SELECT unit_cost_minor,moq_milli,pack_milli FROM supplier_products WHERE organization_id=$1 AND supplier_id=$2 AND product_id=$3", session.org, input.Supplier, line.Product).Scan(&order.costs[index], &moq, &pack)
		if err != nil {
			return order, err
		}
		amount, err := purchasing.LineCost(line.Quantity, order.costs[index], moq, pack)
		if err != nil {
			return order, invalid(err.Error())
		}
		if amount > math.MaxInt64-order.total {
			return order, invalid("Order total exceeds supported precision.")
		}
		order.total += amount
	}
	return order, nil
}

func (session *session) insertPurchaseOrderItems(id string, input purchaseOrderInput, costs []int64) error {
	for index, line := range input.Items {
		if _, err := session.tx.Exec(session.ctx, "INSERT INTO purchase_order_items(organization_id,purchase_order_id,product_id,quantity_milli,unit_cost_minor) VALUES($1,$2,$3,$4,$5)", session.org, id, line.Product, line.Quantity, costs[index]); err != nil {
			return err
		}
	}
	return nil
}

func (api *API) purchasingRoutes(router chi.Router) {
	api.route(router, "GET", "/purchase-orders", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		status := request.URL.Query().Get("status")
		if status != "" && !purchaseOrderStatus(status) {
			return nil, invalid("Invalid purchase order status.")
		}
		return session.paginatedList(`SELECT p.*,l.name AS location_name,
 (SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) FROM purchase_order_items i WHERE i.organization_id=p.organization_id AND i.purchase_order_id=p.id) AS items
 FROM purchase_orders p JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id
 WHERE p.organization_id=$1 AND ($2='' OR p.status=$2) AND (cardinality($3::uuid[])=0 OR l.branch_id=ANY($3::uuid[])) ORDER BY p.created_at DESC,p.id LIMIT $4 OFFSET $5`, limit, offset, session.org, status, session.branches, limit+1, offset)
	})
	api.route(router, "POST", "/purchase-orders", "purchase", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input purchaseOrderInput
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if input.Version != nil {
			return nil, invalid("Version is only accepted when editing a draft.")
		}
		priced, err := session.pricePurchaseOrder(input)
		if err != nil {
			return nil, err
		}
		var id string
		err = session.tx.QueryRow(session.ctx, "INSERT INTO purchase_orders(organization_id,supplier_id,location_id,total_minor,currency,supplier_name,lead_time_days,expected_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", session.org, input.Supplier, input.Location, priced.total, priced.currency, priced.supplierName, priced.lead, input.Expected, session.actor).Scan(&id)
		if err != nil {
			return nil, err
		}
		if err = session.insertPurchaseOrderItems(id, input, priced.costs); err != nil {
			return nil, err
		}
		return session.object("SELECT * FROM purchase_orders WHERE organization_id=$1 AND id=$2", session.org, id)
	})
	api.route(router, "PATCH", "/purchase-orders/{id}", "purchase", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.editPurchaseOrder(chi.URLParam(request, "id"), data)
	})
	for _, action := range []string{"submit", "approve", "reject", "release", "cancel", "receive"} {
		permission := "purchase"
		if action == "approve" || action == "reject" {
			permission = "approve"
		}
		if action == "receive" {
			permission = "stock"
		}
		api.route(router, "POST", "/purchase-orders/{id}/"+action, permission, func(session *session, request *http.Request, data []byte) (any, error) {
			return session.purchaseAction(chi.URLParam(request, "id"), action, data)
		})
	}
}

func purchaseOrderStatus(status string) bool {
	switch status {
	case "draft", "pending_approval", "approved", "rejected", "released", "partially_received", "completed", "cancelled":
		return true
	}
	return false
}

func (session *session) editPurchaseOrder(id string, data []byte) (any, error) {
	var input purchaseOrderInput
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := ids(id); err != nil {
		return nil, err
	}
	if input.Version == nil || *input.Version < 1 {
		return nil, invalid("Current draft version is required.")
	}
	var status, location string
	var version int
	if err := session.tx.QueryRow(session.ctx, "SELECT status,location_id,version FROM purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&status, &location, &version); err != nil {
		return nil, err
	}
	if err := session.location(location); err != nil {
		return nil, err
	}
	if status != "draft" || version != *input.Version {
		return nil, conflict("Only the current draft version can be edited.")
	}
	priced, err := session.pricePurchaseOrder(input)
	if err != nil {
		return nil, err
	}
	if _, err = session.tx.Exec(session.ctx, "DELETE FROM purchase_order_items WHERE organization_id=$1 AND purchase_order_id=$2", session.org, id); err != nil {
		return nil, err
	}
	if err = session.insertPurchaseOrderItems(id, input, priced.costs); err != nil {
		return nil, err
	}
	_, err = session.tx.Exec(session.ctx, `UPDATE purchase_orders SET supplier_id=$3,location_id=$4,total_minor=$5,currency=$6,supplier_name=$7,lead_time_days=$8,expected_date=$9,version=version+1,approved_version=NULL,approval_steps=NULL,approval_step_index=0,approval_expires_at=NULL,approval_policy_id=NULL WHERE organization_id=$1 AND id=$2`, session.org, id, input.Supplier, input.Location, priced.total, priced.currency, priced.supplierName, priced.lead, input.Expected)
	if err != nil {
		return nil, err
	}
	return session.object("SELECT * FROM purchase_orders WHERE organization_id=$1 AND id=$2", session.org, id)
}

func (session *session) purchaseAction(id, action string, data []byte) (any, error) {
	if action == "submit" || action == "approve" || action == "reject" || action == "release" {
		return session.approvalAction(id, action, data)
	}
	if err := ids(id); err != nil {
		return nil, err
	}
	var status, location string
	err := session.tx.QueryRow(session.ctx, "SELECT status,location_id FROM purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&status, &location)
	if err != nil {
		return nil, err
	}
	if err = session.location(location); err != nil {
		return nil, err
	}
	if !purchasing.CanTransition(status, action) {
		return nil, conflict("This purchase order cannot perform that transition.")
	}
	next := status
	switch action {
	case "cancel":
		next = "cancelled"
	case "receive":
		var input struct {
			Items []receiptItem `json:"items"`
		}
		if err = decode(data, &input); err != nil {
			return nil, err
		}
		lines, err := validateReceiptLines(input.Items)
		if err != nil {
			return nil, err
		}
		var receipt string
		err = session.tx.QueryRow(session.ctx, "INSERT INTO goods_receipts(organization_id,document_id,document_type,items,actor) VALUES($1,$2,'purchase',$3,$4) RETURNING id", session.org, id, jsonBytes(input.Items), session.actor).Scan(&receipt)
		if err != nil {
			return nil, err
		}
		for _, line := range lines {
			command, err := session.tx.Exec(session.ctx, "UPDATE purchase_order_items SET received_milli=received_milli+$4 WHERE organization_id=$1 AND purchase_order_id=$2 AND product_id=$3 AND received_milli+$4::bigint+$5::bigint<=quantity_milli", session.org, id, line.Product, line.Accepted, line.Rejected)
			if err != nil {
				return nil, err
			}
			if command.RowsAffected() != 1 {
				return nil, conflict("Receipt exceeds outstanding quantity or product is not on order.")
			}
			_, err = session.tx.Exec(session.ctx, "INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli,rejected_milli,rejection_reason) VALUES($1,$2,$3,$4,$5,$6)", session.org, receipt, line.Product, line.Accepted, line.Rejected, line.Reason)
			if err != nil {
				return nil, err
			}
			if line.Accepted > 0 {
				if err = session.move(location, line.Product, line.Accepted, "Purchase receipt", receipt); err != nil {
					return nil, err
				}
			}
		}
		var remaining int
		err = session.tx.QueryRow(session.ctx, "SELECT count(*) FROM purchase_order_items WHERE organization_id=$1 AND purchase_order_id=$2 AND received_milli<quantity_milli", session.org, id).Scan(&remaining)
		if err != nil {
			return nil, err
		}
		next = "partially_received"
		if remaining == 0 {
			next = "completed"
		}
	}
	_, err = session.tx.Exec(session.ctx, "UPDATE purchase_orders SET status=$3 WHERE organization_id=$1 AND id=$2", session.org, id, next)
	if err != nil {
		return nil, err
	}
	return session.object("SELECT * FROM purchase_orders WHERE organization_id=$1 AND id=$2", session.org, id)
}
