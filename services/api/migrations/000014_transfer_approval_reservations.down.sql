LOCK TABLE transfer_orders IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM transfer_orders) THEN
    RAISE EXCEPTION 'cannot downgrade migration 14: transfer data would lose approval reservation semantics'
      USING ERRCODE = '55000';
  END IF;
END $$;

ALTER TABLE transfer_orders ALTER COLUMN status SET DEFAULT 'reserved';
