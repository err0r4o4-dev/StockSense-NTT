DO $$
BEGIN
  -- The migration owner must inspect all tenants, even without BYPASSRLS.
  -- Keep the owner-only bypass, evidence guard and DDL in one atomic block.
  LOCK TABLE import_jobs IN ACCESS EXCLUSIVE MODE;
  ALTER TABLE import_jobs NO FORCE ROW LEVEL SECURITY;

  IF EXISTS (
    SELECT 1
    FROM import_jobs
    WHERE status <> 'committed'
       OR submitted_count IS NOT NULL
       OR duplicate_count IS NOT NULL
       OR completed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Refusing to remove import lifecycle evidence'
      USING ERRCODE = '55000';
  END IF;

  DROP INDEX IF EXISTS import_jobs_history_order;
  ALTER TABLE import_jobs
    DROP CONSTRAINT import_jobs_status_check,
    DROP CONSTRAINT import_jobs_counts_check,
    DROP COLUMN completed_at,
    DROP COLUMN duplicate_count,
    DROP COLUMN submitted_count,
    DROP COLUMN status;
  ALTER TABLE import_jobs FORCE ROW LEVEL SECURITY;
END $$;
