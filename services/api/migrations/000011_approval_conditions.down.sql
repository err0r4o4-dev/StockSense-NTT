LOCK TABLE approval_policies IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM approval_policies WHERE category_id IS NOT NULL OR risk_level IS NOT NULL) THEN
    RAISE EXCEPTION 'cannot downgrade: approval condition configuration requires an explicit archival and migration plan' USING ERRCODE='55000';
  END IF;
END $$;
DROP INDEX IF EXISTS idx_approval_policies_risk;
DROP INDEX IF EXISTS idx_approval_policies_category;
ALTER TABLE approval_policies DROP COLUMN IF EXISTS category_id, DROP COLUMN IF EXISTS risk_level;