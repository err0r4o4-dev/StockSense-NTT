ALTER TABLE approval_policies ADD COLUMN branch_id uuid,
 ADD COLUMN steps jsonb,
 ADD COLUMN expires_after_hours integer NOT NULL DEFAULT 24 CHECK(expires_after_hours BETWEEN 1 AND 720),
 ADD COLUMN require_distinct_approvers boolean NOT NULL DEFAULT true,
 ADD CONSTRAINT approval_policy_branch FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 ADD CONSTRAINT approval_policy_steps CHECK(steps IS NULL OR (jsonb_typeof(steps)='array' AND jsonb_array_length(steps) BETWEEN 1 AND 10));
ALTER TABLE purchase_orders ADD COLUMN approval_steps jsonb,
 ADD COLUMN approval_step_index integer NOT NULL DEFAULT 0 CHECK(approval_step_index>=0),
 ADD COLUMN approval_expires_at timestamptz,
 ADD COLUMN require_distinct_approvers boolean NOT NULL DEFAULT true,
 ADD COLUMN approval_policy_id uuid,
 ADD CONSTRAINT purchase_approval_policy FOREIGN KEY(organization_id,approval_policy_id) REFERENCES approval_policies(organization_id,id);
ALTER TABLE approval_decisions DROP CONSTRAINT approval_decisions_decision_check;
ALTER TABLE approval_decisions ADD CONSTRAINT approval_decisions_decision_check CHECK(decision IN ('approve','reject','request_changes','recall')),
 ADD COLUMN step_index integer NOT NULL DEFAULT 0 CHECK(step_index>=0),
 ADD COLUMN reason text NOT NULL DEFAULT '' CHECK(length(reason)<=2000);
CREATE UNIQUE INDEX approval_step_once ON approval_decisions(organization_id,purchase_order_id,document_version,step_index) WHERE decision='approve';
