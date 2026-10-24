package application

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (api *API) transferRoutes(router chi.Router) {
	api.route(router, "GET", "/transfers", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		statusParam := request.URL.Query().Get("status")
		switch statusParam {
		case "", "draft", "pending_approval", "approved", "rejected", "reserved", "in_transit", "partially_received", "completed", "cancelled":
		default:
			return nil, invalid("Invalid transfer status.")
		}
		return session.paginatedList(`SELECT t.*,s.name AS source_name,d.name AS destination_name,
 (SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) FROM transfer_order_items i WHERE i.organization_id=t.organization_id AND i.transfer_order_id=t.id) AS items
 FROM transfer_orders t
 JOIN locations s ON s.organization_id=t.organization_id AND s.id=t.source_location_id
 JOIN locations d ON d.organization_id=t.organization_id AND d.id=t.destination_location_id
 WHERE t.organization_id=$1
   AND ($5::text IS NULL OR t.status=$5)
   AND (cardinality($2::uuid[])=0 OR (s.branch_id=ANY($2::uuid[]) OR d.branch_id=ANY($2::uuid[])))
 ORDER BY t.created_at DESC,t.id
 LIMIT $3 OFFSET $4`, limit, offset, session.org, session.branches, limit+1, offset, nilIfEmpty(statusParam))
	})

	api.route(router, "POST", "/transfers", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Source       string  `json:"source_location_id"`
			Destination  string  `json:"destination_location_id"`
			Items        []item  `json:"items"`
			ExpectedDate *string `json:"expected_date"`
			Draft        bool    `json:"draft"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := session.location(input.Source); err != nil {
			return nil, err
		}
		if err := session.location(input.Destination); err != nil {
			return nil, err
		}
		if input.Source == input.Destination {
			return nil, invalid("Transfer locations must differ.")
		}
		if err := validateItems(input.Items); err != nil {
			return nil, err
		}
		for _, line := range input.Items {
			if err := metadataActiveProduct(session, line.Product); err != nil {
				return nil, err
			}
		}
		if input.ExpectedDate != nil {
			date, err := time.Parse("2006-01-02", *input.ExpectedDate)
			if err != nil || date.Before(time.Now().UTC().Truncate(24*time.Hour)) {
				return nil, invalid("Expected transfer arrival must be a valid date today or later.")
			}
		}

		var id string
		err := session.tx.QueryRow(session.ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,expected_date,created_by,status) VALUES($1,$2,$3,$4,$5,'draft') RETURNING id", session.org, input.Source, input.Destination, input.ExpectedDate, session.actor).Scan(&id)
		if err != nil {
			return nil, err
		}

		for _, line := range input.Items {
			_, err = session.tx.Exec(session.ctx, "INSERT INTO transfer_order_items(organization_id,transfer_order_id,product_id,quantity_milli) VALUES($1,$2,$3,$4)", session.org, id, line.Product, line.Quantity)
			if err != nil {
				return nil, err
			}
		}

		if !input.Draft {
			if err := session.evaluateTransferApprovalPolicy(id, input.Source, input.Destination); err != nil {
				return nil, err
			}
		}

		return session.object("SELECT * FROM transfer_orders WHERE organization_id=$1 AND id=$2", session.org, id)
	})

	for _, action := range []string{"submit", "approve", "reject", "cancel", "dispatch", "receive"} {
		permission := "stock"
		if action == "approve" || action == "reject" {
			permission = "approve"
		}
		api.route(router, "POST", "/transfers/{id}/"+action, permission, func(session *session, request *http.Request, data []byte) (any, error) {
			return session.transferAction(chi.URLParam(request, "id"), action, data)
		})
	}
}

func (session *session) evaluateTransferApprovalPolicy(id, sourceLocation, destLocation string) error {
	var sourceBranch, destBranch string
	if err := session.tx.QueryRow(session.ctx, "SELECT branch_id FROM locations WHERE organization_id=$1 AND id=$2", session.org, sourceLocation).Scan(&sourceBranch); err != nil {
		return err
	}
	if err := session.tx.QueryRow(session.ctx, "SELECT branch_id FROM locations WHERE organization_id=$1 AND id=$2", session.org, destLocation).Scan(&destBranch); err != nil {
		return err
	}

	catRows, err := session.tx.Query(session.ctx, `SELECT DISTINCT p.category_id FROM transfer_order_items toi JOIN products p ON p.organization_id=toi.organization_id AND p.id=toi.product_id WHERE toi.organization_id=$1 AND toi.transfer_order_id=$2 AND p.category_id IS NOT NULL`, session.org, id)
	if err != nil {
		return err
	}
	var orderCategories []string
	for catRows.Next() {
		var catID string
		if err := catRows.Scan(&catID); err != nil {
			catRows.Close()
			return err
		}
		orderCategories = append(orderCategories, catID)
	}
	if err := catRows.Err(); err != nil {
		catRows.Close()
		return err
	}
	catRows.Close()

	prodRows, err := session.tx.Query(session.ctx, `SELECT DISTINCT toi.product_id FROM transfer_order_items toi WHERE toi.organization_id=$1 AND toi.transfer_order_id=$2`, session.org, id)
	if err != nil {
		return err
	}
	var orderProducts []string
	for prodRows.Next() {
		var prodID string
		if err := prodRows.Scan(&prodID); err != nil {
			prodRows.Close()
			return err
		}
		orderProducts = append(orderProducts, prodID)
	}
	if err := prodRows.Err(); err != nil {
		prodRows.Close()
		return err
	}
	prodRows.Close()

	orderRisk := "healthy"
	if len(orderProducts) > 0 {
		risks, err := session.risks(destBranch, "")
		if err != nil {
			return err
		}
		riskMap := make(map[string]string)
		for _, r := range risks {
			riskMap[r.Product] = r.Severity
		}
		for _, pid := range orderProducts {
			sev := riskMap[pid]
			if sev == "critical" {
				orderRisk = "critical"
				break
			} else if sev == "warning" && orderRisk != "critical" {
				orderRisk = "warning"
			}
		}
	}

	var totalMinor string
	var missingPrice bool
	err = session.tx.QueryRow(session.ctx, `SELECT
 (ceil(coalesce(sum(toi.quantity_milli::numeric * sp.unit_cost_minor),0)/1000)
   + coalesce((SELECT cost_minor::numeric FROM transfer_policies WHERE organization_id=$1 AND source_branch_id=$3 AND destination_branch_id=$4),0))::text,
 coalesce(bool_or(sp.unit_cost_minor IS NULL),true)
 FROM transfer_order_items toi
 LEFT JOIN LATERAL (SELECT max(unit_cost_minor) AS unit_cost_minor FROM supplier_products WHERE organization_id=toi.organization_id AND product_id=toi.product_id) sp ON true
 WHERE toi.organization_id=$1 AND toi.transfer_order_id=$2`, session.org, id, sourceBranch, destBranch).Scan(&totalMinor, &missingPrice)
	if err != nil {
		return err
	}
	if missingPrice {
		return conflict("Every transfer product requires a supplier catalog valuation before approval.")
	}

	var policy, role string
	var self, distinct bool
	var hours int
	var raw []byte

	err = session.tx.QueryRow(session.ctx, `SELECT id,approver_role,allow_self_approval,steps,expires_after_hours,require_distinct_approvers
FROM approval_policies
WHERE organization_id=$1 AND active AND min_amount_minor::numeric<=$2::numeric
  AND (branch_id IS NULL OR branch_id=$3 OR branch_id=$4)
  AND (category_id IS NULL OR category_id=ANY($5::uuid[]))
  AND (risk_level IS NULL OR (CASE WHEN $6='critical' THEN true WHEN $6='warning' AND risk_level IN ('healthy','warning') THEN true WHEN $6='healthy' AND risk_level='healthy' THEN true ELSE false END))
ORDER BY min_amount_minor DESC,(category_id IS NOT NULL) DESC,(CASE risk_level WHEN 'critical' THEN 3 WHEN 'warning' THEN 2 WHEN 'healthy' THEN 1 ELSE 0 END) DESC,(branch_id IS NOT NULL) DESC,id LIMIT 1`,
		session.org, totalMinor, destBranch, sourceBranch, orderCategories, orderRisk).Scan(&policy, &role, &self, &raw, &hours, &distinct)

	if errors.Is(err, pgx.ErrNoRows) {
		return conflict("A matching active approval policy is required before submitting a transfer.")
	}
	if err != nil {
		return err
	}
	{
		steps := []approvalStep{}
		if len(raw) > 0 {
			if err := json.Unmarshal(raw, &steps); err != nil {
				return err
			}
		}
		if len(steps) == 0 {
			steps = []approvalStep{{role, self}}
		}
		_, err = session.tx.Exec(session.ctx, `UPDATE transfer_orders SET status='pending_approval',approval_steps=$3,approval_step_index=0,approval_policy_id=$4,approval_expires_at=now()+make_interval(hours=>$5),require_distinct_approvers=$6,approver_role=$7,allow_self_approval=$8,approved_version=NULL WHERE organization_id=$1 AND id=$2`,
			session.org, id, jsonBytes(steps), policy, hours, distinct, steps[0].Role, steps[0].Self)
		return err
	}
}

func (session *session) transferAction(id, action string, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var status, source, destination, creator string
	var version, index int
	var approvedVersion *int
	var expiry *time.Time
	var raw []byte
	var distinct, allowSelf bool
	var policyID *string

	err := session.tx.QueryRow(session.ctx, `SELECT t.status, t.source_location_id, t.destination_location_id, coalesce(t.created_by, ''),
		t.version, t.approved_version, t.approval_steps, t.approval_step_index, t.approval_expires_at,
		t.require_distinct_approvers, t.allow_self_approval, t.approval_policy_id
	FROM transfer_orders t WHERE t.organization_id=$1 AND t.id=$2 FOR UPDATE OF t`, session.org, id).Scan(
		&status, &source, &destination, &creator,
		&version, &approvedVersion, &raw, &index, &expiry,
		&distinct, &allowSelf, &policyID)
	if err != nil {
		return nil, err
	}

	var sourceBranch, destBranch string
	if err = session.tx.QueryRow(session.ctx, "SELECT branch_id FROM locations WHERE organization_id=$1 AND id=$2", session.org, source).Scan(&sourceBranch); err != nil {
		return nil, err
	}
	if err = session.tx.QueryRow(session.ctx, "SELECT branch_id FROM locations WHERE organization_id=$1 AND id=$2", session.org, destination).Scan(&destBranch); err != nil {
		return nil, err
	}
	if action == "approve" || action == "reject" {
		if !transferBranchAllowed(session.branches, sourceBranch, destBranch) {
			return nil, denied()
		}
	} else {
		if err = session.location(destination); err != nil {
			return nil, err
		}
		if action != "receive" {
			if err = session.location(source); err != nil {
				return nil, err
			}
		}
	}

	steps := []approvalStep{}
	if len(raw) > 0 {
		if err = json.Unmarshal(raw, &steps); err != nil {
			return nil, err
		}
	}

	switch action {
	case "submit":
		if status != "draft" {
			return nil, conflict("Only draft transfers can be submitted.")
		}
		if err = session.evaluateTransferApprovalPolicy(id, source, destination); err != nil {
			return nil, err
		}

	case "approve":
		if status != "pending_approval" || expiry == nil || !expiry.After(time.Now()) || index >= len(steps) {
			return nil, conflict("Approval request is no longer current.")
		}
		reason, expectedVersion, expectedStep, err := approvalDecisionRequest(data, false)
		if err != nil {
			return nil, err
		}
		if (expectedVersion != nil && *expectedVersion != version) || (expectedStep != nil && *expectedStep != index) {
			return nil, conflict("Approval request is no longer current.")
		}
		step := steps[index]
		if (session.role != "organization_admin" && session.role != step.Role) || (!step.Self && creator == session.actor) {
			return nil, denied()
		}
		if distinct {
			var used bool
			err = session.tx.QueryRow(session.ctx, "SELECT EXISTS(SELECT 1 FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2 AND document_version=$3 AND decision='approve' AND actor=$4)", session.org, id, version, session.actor).Scan(&used)
			if err != nil {
				return nil, err
			}
			if used {
				return nil, denied()
			}
		}
		_, err = session.tx.Exec(session.ctx, "INSERT INTO approval_decisions(organization_id,transfer_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,$3,'approve',$4,$5,$6)", session.org, id, session.actor, version, index, reason)
		if err != nil {
			return nil, err
		}
		index++
		nextStatus := "pending_approval"
		if index == len(steps) {
			nextStatus = "approved"
			if err = session.validateTransferApprovalAuthority(id, version, sourceBranch, destBranch, creator, steps, distinct); err != nil {
				return nil, err
			}
			if err = session.changeTransferReservation(id, source, true); err != nil {
				return nil, err
			}
			if !expiry.After(time.Now()) {
				return nil, conflict("Transfer approval expired while reserving stock.")
			}
		}
		nextRole := steps[min(index, len(steps)-1)].Role
		nextSelf := steps[min(index, len(steps)-1)].Self
		_, err = session.tx.Exec(session.ctx, `UPDATE transfer_orders SET status=$3,approval_step_index=$4,approved_version=CASE WHEN $3='approved' THEN version END,approver_role=$5,allow_self_approval=$6 WHERE organization_id=$1 AND id=$2`, session.org, id, nextStatus, index, nextRole, nextSelf)
		if err != nil {
			return nil, err
		}

	case "reject":
		if status != "pending_approval" || expiry == nil || !expiry.After(time.Now()) || index >= len(steps) {
			return nil, conflict("Approval request is no longer current.")
		}
		reason, expectedVersion, expectedStep, err := approvalDecisionRequest(data, false)
		if err != nil {
			return nil, err
		}
		if (expectedVersion != nil && *expectedVersion != version) || (expectedStep != nil && *expectedStep != index) {
			return nil, conflict("Approval request is no longer current.")
		}
		step := steps[index]
		if (session.role != "organization_admin" && session.role != step.Role) || (!step.Self && creator == session.actor) {
			return nil, denied()
		}
		_, err = session.tx.Exec(session.ctx, "INSERT INTO approval_decisions(organization_id,transfer_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,$3,'reject',$4,$5,$6)", session.org, id, session.actor, version, index, reason)
		if err != nil {
			return nil, err
		}
		_, err = session.tx.Exec(session.ctx, "UPDATE transfer_orders SET status='rejected',approved_version=NULL WHERE organization_id=$1 AND id=$2", session.org, id)
		if err != nil {
			return nil, err
		}

	case "cancel":
		if status != "draft" && status != "pending_approval" && status != "approved" && status != "reserved" {
			return nil, conflict("Cannot cancel a transfer that is already dispatched, completed, or cancelled.")
		}
		if status == "approved" || status == "reserved" {
			if err = session.changeTransferReservation(id, source, false); err != nil {
				return nil, err
			}
		}
		_, err = session.tx.Exec(session.ctx, "UPDATE transfer_orders SET status='cancelled' WHERE organization_id=$1 AND id=$2", session.org, id)
		if err != nil {
			return nil, err
		}

	case "dispatch":
		if status != "approved" {
			if status == "pending_approval" {
				return nil, conflict("Transfer requires approval before dispatch.")
			}
			if status == "rejected" {
				return nil, conflict("Rejected transfers cannot be dispatched.")
			}
			return nil, conflict("Only approved transfers can be dispatched.")
		}
		if err = session.location(source); err != nil {
			return nil, err
		}
		if err = session.location(destination); err != nil {
			return nil, err
		}
		if policyID == nil {
			return nil, conflict("A transfer approval policy is required before dispatch.")
		}
		{
			if approvedVersion == nil || *approvedVersion != version || expiry == nil || !expiry.After(time.Now()) || len(steps) == 0 || index != len(steps) {
				return nil, conflict("Transfer approval is incomplete, expired or stale.")
			}
			if err = session.validateTransferApprovalAuthority(id, version, sourceBranch, destBranch, creator, steps, distinct); err != nil {
				return nil, err
			}
		}
		rows, err := session.tx.Query(session.ctx, "SELECT product_id,quantity_milli FROM transfer_order_items WHERE organization_id=$1 AND transfer_order_id=$2 ORDER BY product_id", session.org, id)
		if err != nil {
			return nil, err
		}
		lines := []item{}
		for rows.Next() {
			var line item
			if err = rows.Scan(&line.Product, &line.Quantity); err != nil {
				rows.Close()
				return nil, err
			}
			lines = append(lines, line)
		}
		if err = rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
		for _, line := range lines {
			command, err := session.tx.Exec(session.ctx, "UPDATE inventory_balances SET reserved_milli=reserved_milli-$4 WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND reserved_milli>=$4", session.org, source, line.Product, line.Quantity)
			if err != nil {
				return nil, err
			}
			if command.RowsAffected() != 1 {
				return nil, conflict("Reservation is no longer valid.")
			}
			if err = session.move(source, line.Product, -line.Quantity, "Transfer dispatched", id); err != nil {
				return nil, err
			}
		}
		if !expiry.After(time.Now()) {
			return nil, conflict("Transfer approval expired while dispatching stock.")
		}
		_, err = session.tx.Exec(session.ctx, "UPDATE transfer_orders SET status='in_transit' WHERE organization_id=$1 AND id=$2", session.org, id)
		if err != nil {
			return nil, err
		}

	case "receive":
		if status != "in_transit" && status != "partially_received" {
			return nil, conflict("Transfer has not been dispatched or is complete.")
		}
		if err = session.location(destination); err != nil {
			return nil, err
		}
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
		err = session.tx.QueryRow(session.ctx, "INSERT INTO goods_receipts(organization_id,document_id,document_type,items,actor) VALUES($1,$2,'transfer',$3,$4) RETURNING id", session.org, id, jsonBytes(input.Items), session.actor).Scan(&receipt)
		if err != nil {
			return nil, err
		}
		for _, line := range lines {
			command, err := session.tx.Exec(session.ctx, `UPDATE transfer_order_items i SET received_milli=received_milli+$4
WHERE i.organization_id=$1 AND i.transfer_order_id=$2 AND i.product_id=$3
  AND i.received_milli + $4::bigint + $5::bigint + (
    SELECT coalesce(sum(g.rejected_milli), 0)
    FROM goods_receipt_items g
    JOIN goods_receipts r ON r.organization_id=g.organization_id AND r.id=g.goods_receipt_id
    WHERE r.organization_id=i.organization_id AND r.document_id=i.transfer_order_id AND g.product_id=i.product_id
  ) <= i.quantity_milli`, session.org, id, line.Product, line.Accepted, line.Rejected)
			if err != nil {
				return nil, err
			}
			if command.RowsAffected() != 1 {
				return nil, conflict("Receipt exceeds remaining transit quantity.")
			}
			_, err = session.tx.Exec(session.ctx, "INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli,rejected_milli,rejection_reason) VALUES($1,$2,$3,$4,$5,$6)", session.org, receipt, line.Product, line.Accepted, line.Rejected, line.Reason)
			if err != nil {
				return nil, err
			}
			if line.Accepted > 0 {
				if err = session.move(destination, line.Product, line.Accepted, "Transfer received", receipt); err != nil {
					return nil, err
				}
			}
		}
		var remaining int
		err = session.tx.QueryRow(session.ctx, `SELECT count(*) FROM transfer_order_items i
WHERE i.organization_id=$1 AND i.transfer_order_id=$2
  AND i.received_milli + (
    SELECT coalesce(sum(g.rejected_milli), 0)
    FROM goods_receipt_items g
    JOIN goods_receipts r ON r.organization_id=g.organization_id AND r.id=g.goods_receipt_id
    WHERE r.organization_id=i.organization_id AND r.document_id=i.transfer_order_id AND g.product_id=i.product_id
  ) < i.quantity_milli`, session.org, id).Scan(&remaining)
		if err != nil {
			return nil, err
		}
		next := "partially_received"
		if remaining == 0 {
			next = "completed"
		}
		_, err = session.tx.Exec(session.ctx, "UPDATE transfer_orders SET status=$3 WHERE organization_id=$1 AND id=$2", session.org, id, next)
		if err != nil {
			return nil, err
		}
	}

	return session.object("SELECT * FROM transfer_orders WHERE organization_id=$1 AND id=$2", session.org, id)
}

func transferBranchAllowed(branches []string, source, destination string) bool {
	if len(branches) == 0 {
		return true
	}
	for _, branch := range branches {
		if branch == source || branch == destination {
			return true
		}
	}
	return false
}

func (session *session) changeTransferReservation(id, source string, reserve bool) error {
	rows, err := session.tx.Query(session.ctx, "SELECT product_id,quantity_milli FROM transfer_order_items WHERE organization_id=$1 AND transfer_order_id=$2 ORDER BY product_id", session.org, id)
	if err != nil {
		return err
	}
	lines := []item{}
	for rows.Next() {
		var line item
		if err = rows.Scan(&line.Product, &line.Quantity); err != nil {
			rows.Close()
			return err
		}
		lines = append(lines, line)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if len(lines) == 0 {
		return conflict("Transfer has no product lines.")
	}
	query := "UPDATE inventory_balances SET reserved_milli=reserved_milli-$4,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND reserved_milli>=$4"
	if reserve {
		query = "UPDATE inventory_balances SET reserved_milli=reserved_milli+$4,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND on_hand_milli-reserved_milli>=$4"
	}
	for _, line := range lines {
		command, err := session.tx.Exec(session.ctx, query, session.org, source, line.Product, line.Quantity)
		if err != nil {
			return err
		}
		if command.RowsAffected() != 1 {
			return conflict("Insufficient source stock or reservation is no longer valid.")
		}
	}
	return nil
}

func (session *session) validateTransferApprovalAuthority(id string, version int, sourceBranch, destBranch, creator string, steps []approvalStep, distinct bool) error {
	authorities, err := session.tx.Query(session.ctx, `SELECT subject FROM memberships
WHERE organization_id=$1 AND subject IN (
 SELECT actor FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2 AND document_version=$3 AND decision='approve'
)
ORDER BY subject FOR SHARE`, session.org, id, version)
	if err != nil {
		return err
	}
	for authorities.Next() {
		var actor string
		if err = authorities.Scan(&actor); err != nil {
			authorities.Close()
			return err
		}
	}
	err = authorities.Err()
	authorities.Close()
	if err != nil {
		return err
	}
	rows, err := session.tx.Query(session.ctx, `SELECT d.step_index,d.actor,m.role,m.branch_ids::text[]
FROM approval_decisions d
LEFT JOIN memberships m ON m.organization_id=d.organization_id AND m.subject=d.actor
WHERE d.organization_id=$1 AND d.transfer_order_id=$2 AND d.document_version=$3 AND d.decision='approve'
ORDER BY d.step_index`, session.org, id, version)
	if err != nil {
		return err
	}
	defer rows.Close()
	count := 0
	actors := map[string]bool{}
	for rows.Next() {
		var index int
		var actor string
		var role *string
		var branches []string
		if err = rows.Scan(&index, &actor, &role, &branches); err != nil {
			return err
		}
		if index != count || index >= len(steps) || role == nil || (*role != "organization_admin" && *role != steps[index].Role) || (!steps[index].Self && creator == actor) || (distinct && actors[actor]) {
			return conflict("An approver's authority changed; obtain a new approval.")
		}
		allowed := len(branches) == 0
		for _, candidate := range branches {
			if candidate == sourceBranch || candidate == destBranch {
				allowed = true
			}
		}
		if !allowed {
			return conflict("An approver no longer has branch authority.")
		}
		actors[actor] = true
		count++
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if count != len(steps) {
		return conflict("The approval history is incomplete.")
	}
	return nil
}
