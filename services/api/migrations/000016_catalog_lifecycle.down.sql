-- Keep the evidence check and column removal serialized with transitions.
LOCK TABLE products, suppliers IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM products WHERE archived_at IS NOT NULL OR lifecycle_version <> 1)
     OR EXISTS (SELECT 1 FROM suppliers WHERE archived_at IS NOT NULL OR lifecycle_version <> 1) THEN
    RAISE EXCEPTION 'Refusing to remove catalog lifecycle evidence while transitions exist'
      USING ERRCODE = '55000';
  END IF;
END $$;

DROP INDEX IF EXISTS products_catalog_status_order;
DROP INDEX IF EXISTS suppliers_catalog_status_order;
ALTER TABLE products DROP COLUMN lifecycle_version, DROP COLUMN archived_at;
ALTER TABLE suppliers DROP COLUMN lifecycle_version, DROP COLUMN archived_at;
