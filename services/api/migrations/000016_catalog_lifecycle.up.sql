ALTER TABLE products
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN lifecycle_version bigint NOT NULL DEFAULT 1
    CHECK (lifecycle_version >= 1);

ALTER TABLE suppliers
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN lifecycle_version bigint NOT NULL DEFAULT 1
    CHECK (lifecycle_version >= 1);

CREATE INDEX products_catalog_status_order
  ON products (organization_id, archived_at, sku, id);
CREATE INDEX suppliers_catalog_status_order
  ON suppliers (organization_id, archived_at, name, id);
