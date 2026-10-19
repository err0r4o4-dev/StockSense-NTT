package application

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type approvalStep struct {
	Role string `json:"approver_role"`
	Self bool   `json:"allow_self_approval"`
}

type approvalPolicyInput struct {
	Name      string         `json:"name"`
	Min       int64          `json:"min_amount_minor"`
	Role      string         `json:"approver_role"`
	Self      bool           `json:"allow_self_approval"`
	Branch    *string        `json:"branch_id"`
	Steps     []approvalStep `json:"steps"`
	Hours     *int           `json:"expires_after_hours"`
	Distinct  *bool          `json:"require_distinct_approvers"`
	Category  *string        `json:"category_id"`
	RiskLevel *string        `json:"risk_level"`
}

func (session *session) createApprovalPolicy(data []byte) (any, error) {
	var input approvalPolicyInput
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := session.validateApprovalPolicy(&input); err != nil {
		return nil, err
	}
	return session.object(`INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role,allow_self_approval,branch_id,steps,expires_after_hours,require_distinct_approvers,category_id,risk_level) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, session.org, input.Name, input.Min, input.Steps[0].Role, input.Steps[0].Self, input.Branch, jsonBytes(input.Steps), *input.Hours, *input.Distinct, input.Category, input.RiskLevel)
}

func (session *session) validateApprovalPolicy(input *approvalPolicyInput) error {
	if err := required(input.Name); err != nil {
		return err
	}
	if input.Min < 0 || input.Min > 9_000_000_000_000_000 {
		return invalid("Approval threshold is outside exact monetary limits.")
	}
	if err := session.approvalPolicyScope(input.Branch); err != nil {
		return err
	}
	hours, distinct := 24, true
	if input.Hours != nil {
		hours = *input.Hours
	}
	if input.Distinct != nil {
		distinct = *input.Distinct
	}
	if hours < 1 || hours > 720 {
		return invalid("Approval expiry must be between 1 and 720 hours.")
	}
	if len(input.Steps) == 0 {
		input.Steps = []approvalStep{{input.Role, input.Self}}
	}
	if len(input.Steps) > 10 {
		return invalid("At most ten ordered approval steps are supported.")
	}
	for _, step := range input.Steps {
		if step.Role != "organization_admin" && step.Role != "purchasing_manager" && step.Role != "branch_manager" {
			return invalid("Every approval step requires an authorized business role.")
		}
	}
		if input.Category != nil && *input.Category != "" {
		if err := ids(*input.Category); err != nil {
			return invalid("Invalid category ID.")
		}
		var categoryExists bool
		err := session.tx.QueryRow(session.ctx, `SELECT EXISTS(SELECT 1 FROM product_categories WHERE organization_id=$1 AND id=$2)`, session.org, *input.Category).Scan(&categoryExists)
		if err != nil || !categoryExists {
			return invalid("The selected category does not exist in this organization.")
		}
	} else {
		input.Category = nil
	}
	if input.RiskLevel != nil && *input.RiskLevel != "" {
		if *input.RiskLevel != "healthy" && *input.RiskLevel != "warning" && *input.RiskLevel != "critical" {
			return invalid("Risk condition must be healthy, warning, or critical.")
		}
	} else {
		input.RiskLevel = nil
	}
	input.Hours, input.Distinct = &hours, &distinct
	return nil
}

func (session *session) approvalPolicyScope(branch *string) error {
	if branch == nil {
		if len(session.branches) > 0 {
			return denied()
		}
		return nil
	}
	return session.branch(*branch)
}

func (session *session) lockApprovalPolicy(id string, version *int) error {
	if err := ids(id); err != nil {
		return err
	}
	if version == nil || *version <= 0 {
		return invalid("A positive policy version is required.")
	}
	var current int
	var branch *string
	if err := session.tx.QueryRow(session.ctx, `SELECT version,branch_id FROM approval_policies WHERE organization_id=$1 AND id=$2 FOR UPDATE`, session.org, id).Scan(&current, &branch); err != nil {
		return err
	}
	if err := session.approvalPolicyScope(branch); err != nil {
		return err
	}
	if current != *version {
		return conflict("The approval policy changed. Reload it before making changes.")
	}
	return nil
}

func (session *session) replaceApprovalPolicy(id string, data []byte) (any, error) {
	var input struct {
		approvalPolicyInput
		Version *int `json:"version"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := session.lockApprovalPolicy(id, input.Version); err != nil {
		return nil, err
	}
	if err := session.validateApprovalPolicy(&input.approvalPolicyInput); err != nil {
		return nil, err
	}
	return session.object(`UPDATE approval_policies SET name=$3,min_amount_minor=$4,approver_role=$5,allow_self_approval=$6,branch_id=$7,steps=$8,expires_after_hours=$9,require_distinct_approvers=$10,category_id=$11,risk_level=$12,version=version+1 WHERE organization_id=$1 AND id=$2 RETURNING *`, session.org, id, input.Name, input.Min, input.Steps[0].Role, input.Steps[0].Self, input.Branch, jsonBytes(input.Steps), *input.Hours, *input.Distinct, input.Category, input.RiskLevel)
}

func (session *session) setApprovalPolicyActive(id string, data []byte, active bool) (any, error) {
	var input struct {
		Version *int `json:"version"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := session.lockApprovalPolicy(id, input.Version); err != nil {
		return nil, err
	}
	return session.object(`UPDATE approval_policies SET active=$3,version=version+1 WHERE organization_id=$1 AND id=$2 RETURNING *`, session.org, id, active)
}

func (api *API) approvalRoutes(router chi.Router) {
	api.route(router, "PATCH", "/approval-policies/{id}", "admin", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.replaceApprovalPolicy(chi.URLParam(request, "id"), data)
	})
	api.route(router, "POST", "/approval-policies/{id}/deactivate", "admin", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.setApprovalPolicyActive(chi.URLParam(request, "id"), data, false)
	})
	api.route(router, "POST", "/approval-policies/{id}/reactivate", "admin", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.setApprovalPolicyActive(chi.URLParam(request, "id"), data, true)
	})
	api.route(router, "GET", "/approvals", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		purchaseOrder := request.URL.Query().Get("purchase_order_id")
		transferOrder := request.URL.Query().Get("transfer_order_id")
		if purchaseOrder != "" {
			if err := ids(purchaseOrder); err != nil {
				return nil, err
			}
		}
		if transferOrder != "" {
			if err := ids(transferOrder); err != nil {
				return nil, err
			}
		}
		return session.paginatedList(`SELECT d.*,
 coalesce(p.status, t.status) AS status,
 coalesce(p.location_id, t.destination_location_id) AS location_id,
 coalesce(l.name, dl.name) AS location_name,
 CASE WHEN d.purchase_order_id IS NOT NULL THEN 'purchase' ELSE 'transfer' END AS document_type
 FROM approval_decisions d
 LEFT JOIN purchase_orders p ON p.organization_id=d.organization_id AND p.id=d.purchase_order_id
 LEFT JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id
 LEFT JOIN transfer_orders t ON t.organization_id=d.organization_id AND t.id=d.transfer_order_id
 LEFT JOIN locations dl ON dl.organization_id=t.organization_id AND dl.id=t.destination_location_id
 LEFT JOIN locations sl ON sl.organization_id=t.organization_id AND sl.id=t.source_location_id
 WHERE d.organization_id=$1
   AND ($2::uuid IS NULL OR d.purchase_order_id=$2)
   AND ($3::uuid IS NULL OR d.transfer_order_id=$3)
   AND (cardinality($4::uuid[])=0 OR coalesce(l.branch_id, dl.branch_id)=ANY($4::uuid[]) OR sl.branch_id=ANY($4::uuid[]))
 ORDER BY d.created_at DESC,d.id LIMIT $5 OFFSET $6`, limit, offset, session.org, nilIfEmpty(purchaseOrder), nilIfEmpty(transferOrder), session.branches, limit+1, offset)
	})
	api.route(router, "POST", "/purchase-orders/{id}/request-changes", "approve", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.approvalAction(chi.URLParam(request, "id"), "request_changes", data)
	})
	api.route(router, "POST", "/purchase-orders/{id}/recall", "purchase", func(session *session, request *http.Request, data []byte) (any, error) {
		return session.recallPurchaseOrder(chi.URLParam(request, "id"), data)
	})
}

func nilIfEmpty(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func (session *session) paginatedList(query string, limit, offset int, args ...any) (any, error) {
	rows, err := session.tx.Query(session.ctx, "SELECT row_to_json(_stocksense_record) FROM ("+query+") _stocksense_record", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []json.RawMessage{}
	for rows.Next() {
		var value json.RawMessage
		if err := rows.Scan(&value); err != nil {
			return nil, err
		}
		items = append(items, value)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var nextOffset any
	if len(items) > limit {
		items = items[:limit]
		nextOffset = offset + limit
	}
	return map[string]any{"items": items, "next_offset": nextOffset}, nil
}

func approvalReason(data []byte, required bool) (string, error) {
	var input struct {
		Reason string `json:"reason"`
	}
	if err := decode(data, &input); err != nil {
		return "", err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if len([]rune(input.Reason)) > 2000 {
		return "", invalid("Approval reasons are limited to 2000 characters.")
	}
	if required && input.Reason == "" {
		return "", invalid("Explain the requested changes.")
	}
	return input.Reason, nil
}

func approvalDecisionRequest(data []byte, required bool) (string, *int, *int, error) {
	var input struct {
		Reason    string `json:"reason"`
		Version   *int   `json:"version"`
		StepIndex *int   `json:"step_index"`
	}
	if err := decode(data, &input); err != nil {
		return "", nil, nil, err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if len([]rune(input.Reason)) > 2000 {
		return "", nil, nil, invalid("Approval reasons are limited to 2000 characters.")
	}
	if required && input.Reason == "" {
		return "", nil, nil, invalid("Explain the requested changes.")
	}
	if input.Version == nil || input.StepIndex == nil {
		return "", nil, nil, invalid("Approval version and step index are required.")
	}
	if input.Version != nil && *input.Version <= 0 {
		return "", nil, nil, invalid("Approval version must be positive.")
	}
	if input.StepIndex != nil && *input.StepIndex < 0 {
		return "", nil, nil, invalid("Approval step index cannot be negative.")
	}
	return input.Reason, input.Version, input.StepIndex, nil
}

func (session *session) recallPurchaseOrder(id string, data []byte) (any, error) {
	var input struct {
		Version int    `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := ids(id); err != nil {
		return nil, err
	}
	reason, err := approvalReason(jsonBytes(map[string]string{"reason": input.Reason}), true)
	if err != nil {
		return nil, err
	}
	var status, location string
	var version, index int
	if err = session.tx.QueryRow(session.ctx, "SELECT status,location_id,version,approval_step_index FROM purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE", session.org, id).Scan(&status, &location, &version, &index); err != nil {
		return nil, err
	}
	if err = session.location(location); err != nil {
		return nil, err
	}
	if version != input.Version || (status != "pending_approval" && status != "approved" && status != "rejected") {
		return nil, conflict("Only the current unreleased approval document can be recalled.")
	}
	if _, err = session.tx.Exec(session.ctx, "INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,$3,'recall',$4,$5,$6)", session.org, id, session.actor, version, index, reason); err != nil {
		return nil, err
	}
	if _, err = session.tx.Exec(session.ctx, "UPDATE purchase_orders SET status='draft',version=version+1,approved_version=NULL,approval_steps=NULL,approval_step_index=0,approval_expires_at=NULL,approval_policy_id=NULL WHERE organization_id=$1 AND id=$2", session.org, id); err != nil {
		return nil, err
	}
	return session.object("SELECT * FROM purchase_orders WHERE organization_id=$1 AND id=$2", session.org, id)
}

func (session *session) approvalAction(id, action string, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var status, location, creator, branch string
	var total int64
	var version, index int
	var approvedVersion *int
	var expiry *time.Time
	var raw []byte
	var distinct bool
	err := session.tx.QueryRow(session.ctx, `SELECT p.status,p.location_id,p.created_by,p.total_minor,p.version,p.approved_version,p.approval_steps,p.approval_step_index,p.approval_expires_at,p.require_distinct_approvers,l.branch_id FROM purchase_orders p JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id WHERE p.organization_id=$1 AND p.id=$2 FOR UPDATE OF p`, session.org, id).Scan(&status, &location, &creator, &total, &version, &approvedVersion, &raw, &index, &expiry, &distinct, &branch)
	if err != nil {
		return nil, err
	}
	if err = session.location(location); err != nil {
		return nil, err
	}
	steps := []approvalStep{}
	if len(raw) > 0 {
		if err = json.Unmarshal(raw, &steps); err != nil {
			return nil, err
		}
	}
	next := status
	if action == "submit" {
		if status != "draft" {
			return nil, conflict("Only draft orders can be submitted.")
		}
		var policy, role string
		var self bool
		var hours int

		catRows, err := session.tx.Query(session.ctx, `SELECT DISTINCT p.category_id FROM purchase_order_items poi JOIN products p ON p.organization_id=poi.organization_id AND p.id=poi.product_id WHERE poi.organization_id=$1 AND poi.purchase_order_id=$2 AND p.category_id IS NOT NULL`, session.org, id)
		if err != nil {
			return nil, err
		}
		var orderCategories []string
		for catRows.Next() {
			var catID string
			if err := catRows.Scan(&catID); err == nil {
				orderCategories = append(orderCategories, catID)
			}
		}
		catRows.Close()

		prodRows, err := session.tx.Query(session.ctx, `SELECT DISTINCT poi.product_id FROM purchase_order_items poi WHERE poi.organization_id=$1 AND poi.purchase_order_id=$2`, session.org, id)
		if err != nil {
			return nil, err
		}
		var orderProducts []string
		for prodRows.Next() {
			var prodID string
			if err := prodRows.Scan(&prodID); err == nil {
				orderProducts = append(orderProducts, prodID)
			}
		}
		prodRows.Close()

		orderRisk := "healthy"
		if len(orderProducts) > 0 {
			risks, _ := session.risks(branch, "")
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

		err = session.tx.QueryRow(session.ctx, `SELECT id,approver_role,allow_self_approval,steps,expires_after_hours,require_distinct_approvers FROM approval_policies WHERE organization_id=$1 AND active AND min_amount_minor<=$2 AND (branch_id IS NULL OR branch_id=$3) AND (category_id IS NULL OR category_id=ANY($4::uuid[])) AND (risk_level IS NULL OR (CASE WHEN $5='critical' THEN true WHEN $5='warning' AND risk_level IN ('healthy','warning') THEN true WHEN $5='healthy' AND risk_level='healthy' THEN true ELSE false END)) ORDER BY min_amount_minor DESC,(category_id IS NOT NULL) DESC,(CASE risk_level WHEN 'critical' THEN 3 WHEN 'warning' THEN 2 WHEN 'healthy' THEN 1 ELSE 0 END) DESC,(branch_id IS NOT NULL) DESC,id LIMIT 1`, session.org, total, branch, orderCategories, orderRisk).Scan(&policy, &role, &self, &raw, &hours, &distinct)
		if err != nil {
			return nil, conflict("Configure a matching approval policy before submission.")
		}
		if len(raw) > 0 {
			if err = json.Unmarshal(raw, &steps); err != nil {
				return nil, err
			}
		} else {
			steps = []approvalStep{{role, self}}
		}
		if len(steps) == 0 {
			return nil, conflict("Approval policy contains no valid steps.")
		}
		_, err = session.tx.Exec(session.ctx, `UPDATE purchase_orders SET approval_steps=$3,approval_step_index=0,approval_policy_id=$4,approval_expires_at=now()+make_interval(hours=>$5),require_distinct_approvers=$6,approver_role=$7,allow_self_approval=$8,approved_version=NULL,status='pending_approval' WHERE organization_id=$1 AND id=$2`, session.org, id, jsonBytes(steps), policy, hours, distinct, steps[0].Role, steps[0].Self)
		if err != nil {
			return nil, err
		}
	} else if action == "release" {
		if status != "approved" || approvedVersion == nil || *approvedVersion != version || expiry == nil || !expiry.After(time.Now()) || len(steps) == 0 || index != len(steps) {
			return nil, conflict("Approval is incomplete, expired or stale.")
		}
		if err = session.validateApprovalAuthority(id, version, branch, creator, steps, distinct); err != nil {
			return nil, err
		}
		_, err = session.tx.Exec(session.ctx, "UPDATE purchase_orders SET status='released' WHERE organization_id=$1 AND id=$2", session.org, id)
		if err != nil {
			return nil, err
		}
	} else {
		if status != "pending_approval" || expiry == nil || !expiry.After(time.Now()) || index >= len(steps) {
			return nil, conflict("Approval request is no longer current.")
		}
		reason, expectedVersion, expectedStep, err := approvalDecisionRequest(data, action == "request_changes")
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
		if distinct && action == "approve" {
			var used bool
			err = session.tx.QueryRow(session.ctx, "SELECT EXISTS(SELECT 1 FROM approval_decisions WHERE organization_id=$1 AND purchase_order_id=$2 AND document_version=$3 AND decision='approve' AND actor=$4)", session.org, id, version, session.actor).Scan(&used)
			if err != nil {
				return nil, err
			}
			if used {
				return nil, denied()
			}
		}
		_, err = session.tx.Exec(session.ctx, "INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,$3,$4,$5,$6,$7)", session.org, id, session.actor, action, version, index, reason)
		if err != nil {
			return nil, err
		}
		switch action {
		case "approve":
			index++
			if index == len(steps) {
				next = "approved"
			}
			_, err = session.tx.Exec(session.ctx, `UPDATE purchase_orders SET status=$3,approval_step_index=$4,approved_version=CASE WHEN $3='approved' THEN version END,approver_role=$5,allow_self_approval=$6 WHERE organization_id=$1 AND id=$2`, session.org, id, next, index, steps[min(index, len(steps)-1)].Role, steps[min(index, len(steps)-1)].Self)
		case "reject":
			_, err = session.tx.Exec(session.ctx, "UPDATE purchase_orders SET status='rejected',approved_version=NULL WHERE organization_id=$1 AND id=$2", session.org, id)
		case "request_changes":
			_, err = session.tx.Exec(session.ctx, "UPDATE purchase_orders SET status='draft',version=version+1,approved_version=NULL,approval_steps=NULL,approval_step_index=0,approval_expires_at=NULL,approval_policy_id=NULL WHERE organization_id=$1 AND id=$2", session.org, id)
		default:
			return nil, invalid("Unsupported approval action.")
		}
		if err != nil {
			return nil, err
		}
	}
	return session.object("SELECT * FROM purchase_orders WHERE organization_id=$1 AND id=$2", session.org, id)
}

func (session *session) validateApprovalAuthority(id string, version int, branch, creator string, steps []approvalStep, distinct bool) error {
	rows, err := session.tx.Query(session.ctx, `SELECT d.step_index,d.actor,m.role,m.branch_ids::text[] FROM approval_decisions d LEFT JOIN memberships m ON m.organization_id=d.organization_id AND m.subject=d.actor WHERE d.organization_id=$1 AND d.purchase_order_id=$2 AND d.document_version=$3 AND d.decision='approve' ORDER BY d.step_index`, session.org, id, version)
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
			if candidate == branch {
				allowed = true
			}
		}
		if !allowed {
			return conflict("An approver no longer has destination branch authority.")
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
