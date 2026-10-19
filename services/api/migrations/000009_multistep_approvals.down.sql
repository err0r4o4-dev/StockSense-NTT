LOCK TABLE approval_policies, purchase_orders, approval_decisions IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM approval_decisions WHERE decision NOT IN ('approve','reject') OR step_index<>0 OR reason<>'')
 OR EXISTS(SELECT 1 FROM purchase_orders WHERE approval_steps IS NOT NULL OR approval_step_index<>0 OR approval_expires_at IS NOT NULL OR approval_policy_id IS NOT NULL OR NOT require_distinct_approvers)
 OR EXISTS(SELECT 1 FROM approval_policies WHERE branch_id IS NOT NULL OR steps IS NOT NULL OR expires_after_hours<>24 OR NOT require_distinct_approvers) THEN
  RAISE EXCEPTION 'cannot downgrade: approval workflow evidence requires an explicit archival and recovery plan' USING ERRCODE='55000';
 END IF;
END $$;
DROP INDEX approval_step_once;
ALTER TABLE approval_decisions DROP COLUMN step_index,DROP COLUMN reason;
ALTER TABLE approval_decisions DROP CONSTRAINT approval_decisions_decision_check;
ALTER TABLE approval_decisions ADD CONSTRAINT approval_decisions_decision_check CHECK(decision IN ('approve','reject'));
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_approval_policy,
 DROP COLUMN approval_steps,DROP COLUMN approval_step_index,DROP COLUMN approval_expires_at,
 DROP COLUMN require_distinct_approvers,DROP COLUMN approval_policy_id;
ALTER TABLE approval_policies DROP CONSTRAINT approval_policy_branch,DROP CONSTRAINT approval_policy_steps,
 DROP COLUMN branch_id,DROP COLUMN steps,DROP COLUMN expires_after_hours,DROP COLUMN require_distinct_approvers;
