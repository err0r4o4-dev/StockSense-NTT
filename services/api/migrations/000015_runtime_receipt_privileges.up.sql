-- Forward repair for already provisioned installations. Fresh installations may
-- provision stocksense_runtime afterwards using infra/local/runtime-role.sql.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stocksense_runtime') THEN
    GRANT SELECT, INSERT ON goods_receipt_items TO stocksense_runtime;
    REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON goods_receipt_items FROM stocksense_runtime;
  END IF;
END $$;
