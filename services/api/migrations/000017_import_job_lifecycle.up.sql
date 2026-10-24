ALTER TABLE import_jobs
  ADD COLUMN status text NOT NULL DEFAULT 'committed',
  ADD COLUMN submitted_count integer,
  ADD COLUMN duplicate_count integer,
  ADD COLUMN completed_at timestamptz;

-- Historical imports committed atomically, but the old schema recorded neither
-- submitted/duplicate counts nor completion time. NULL preserves that unknown.
-- The API's processing state exists only inside the sales transaction.

ALTER TABLE import_jobs
  ADD CONSTRAINT import_jobs_status_check CHECK (status IN ('processing', 'committed')),
  ADD CONSTRAINT import_jobs_counts_check CHECK (COALESCE(
    (status = 'committed' AND submitted_count IS NULL
      AND duplicate_count IS NULL AND completed_at IS NULL)
    OR
    (submitted_count BETWEEN 1 AND 10000 AND row_count BETWEEN 0 AND 10000
      AND duplicate_count BETWEEN 0 AND 10000
      AND (
        (status = 'processing' AND row_count = 0 AND duplicate_count = 0 AND completed_at IS NULL)
        OR
        (status = 'committed' AND submitted_count = row_count + duplicate_count
          AND completed_at IS NOT NULL AND completed_at >= created_at)
      )), false));

CREATE INDEX import_jobs_history_order
  ON import_jobs (organization_id, created_at DESC, id DESC);
