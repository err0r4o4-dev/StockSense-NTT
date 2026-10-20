LOCK TABLE transfer_orders, approval_decisions IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM transfer_orders
    WHERE approval_policy_id IS NOT NULL
       OR approval_steps IS NOT NULL
       OR approval_step_index <> 0
       OR approval_expires_at IS NOT NULL
       OR require_distinct_approvers <> false
       OR approver_role IS NOT NULL
       OR allow_self_approval <> false
       OR version <> 1
       OR approved_version IS NOT NULL
       OR created_by IS NOT NULL
       OR status IN ('draft','pending_approval','approved','rejected','cancelled'))
     OR EXISTS(SELECT 1 FROM approval_decisions WHERE transfer_order_id IS NOT NULL) THEN
    RAISE EXCEPTION 'cannot downgrade migration 13: transfer approval policies or decisions exist'
      USING ERRCODE = '55000';
  END IF;
END $$;

DROP INDEX IF EXISTS idx_approval_decisions_transfer;
DROP INDEX IF EXISTS transfer_approval_step_once;
ALTER TABLE approval_decisions DROP CONSTRAINT IF EXISTS approval_decision_document_check;
ALTER TABLE approval_decisions DROP CONSTRAINT IF EXISTS approval_decision_transfer_fk;
ALTER TABLE approval_decisions DROP COLUMN IF EXISTS transfer_order_id;
ALTER TABLE approval_decisions ALTER COLUMN purchase_order_id SET NOT NULL;

DROP INDEX IF EXISTS transfer_orders_status_idx;
ALTER TABLE transfer_orders DROP CONSTRAINT IF EXISTS transfer_approval_policy;
ALTER TABLE transfer_orders DROP CONSTRAINT IF EXISTS transfer_orders_status_check;
ALTER TABLE transfer_orders ADD CONSTRAINT transfer_orders_status_check CHECK(status IN ('reserved','in_transit','partially_received','completed'));
ALTER TABLE transfer_orders
  DROP COLUMN IF EXISTS approval_policy_id,
  DROP COLUMN IF EXISTS approval_steps,
  DROP COLUMN IF EXISTS approval_step_index,
  DROP COLUMN IF EXISTS approval_expires_at,
  DROP COLUMN IF EXISTS require_distinct_approvers,
  DROP COLUMN IF EXISTS approver_role,
  DROP COLUMN IF EXISTS allow_self_approval,
  DROP COLUMN IF EXISTS version,
  DROP COLUMN IF EXISTS approved_version,
  DROP COLUMN IF EXISTS created_by;
