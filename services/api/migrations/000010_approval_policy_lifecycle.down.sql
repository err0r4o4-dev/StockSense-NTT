LOCK TABLE approval_policies IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM approval_policies WHERE version<>1 OR NOT active) THEN
  RAISE EXCEPTION 'cannot downgrade: policy lifecycle evidence requires an explicit archival and recovery plan' USING ERRCODE='55000';
 END IF;
END $$;
ALTER TABLE approval_policies DROP COLUMN version,DROP COLUMN active;
