ALTER TABLE transfer_orders DROP CONSTRAINT IF EXISTS transfer_orders_status_check;
ALTER TABLE transfer_orders ADD CONSTRAINT transfer_orders_status_check CHECK(status IN ('draft','pending_approval','approved','rejected','reserved','in_transit','partially_received','completed','cancelled'));

ALTER TABLE transfer_orders
  ADD COLUMN approval_policy_id uuid,
  ADD COLUMN approval_steps jsonb,
  ADD COLUMN approval_step_index integer NOT NULL DEFAULT 0,
  ADD COLUMN approval_expires_at timestamptz,
  ADD COLUMN require_distinct_approvers boolean NOT NULL DEFAULT false,
  ADD COLUMN approver_role text,
  ADD COLUMN allow_self_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN approved_version integer,
  ADD COLUMN created_by text REFERENCES users(subject);

ALTER TABLE transfer_orders
  ADD CONSTRAINT transfer_approval_policy FOREIGN KEY(organization_id, approval_policy_id) REFERENCES approval_policies(organization_id, id);

CREATE INDEX transfer_orders_status_idx ON transfer_orders(organization_id, status);

ALTER TABLE approval_decisions ALTER COLUMN purchase_order_id DROP NOT NULL;
ALTER TABLE approval_decisions ADD COLUMN transfer_order_id uuid;
ALTER TABLE approval_decisions
  ADD CONSTRAINT approval_decision_transfer_fk FOREIGN KEY(organization_id, transfer_order_id) REFERENCES transfer_orders(organization_id, id);
ALTER TABLE approval_decisions
  ADD CONSTRAINT approval_decision_document_check CHECK((purchase_order_id IS NOT NULL AND transfer_order_id IS NULL) OR (purchase_order_id IS NULL AND transfer_order_id IS NOT NULL));

CREATE UNIQUE INDEX transfer_approval_step_once ON approval_decisions(organization_id, transfer_order_id, document_version, step_index) WHERE decision='approve' AND transfer_order_id IS NOT NULL;
CREATE INDEX idx_approval_decisions_transfer ON approval_decisions(organization_id, transfer_order_id) WHERE transfer_order_id IS NOT NULL;
