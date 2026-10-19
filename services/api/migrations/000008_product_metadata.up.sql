CREATE TABLE product_categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120 AND name=btrim(name)),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,name)
);

ALTER TABLE products ADD COLUMN category_id uuid;
ALTER TABLE products ADD CONSTRAINT products_category_tenant_fk
 FOREIGN KEY(organization_id,category_id) REFERENCES product_categories(organization_id,id);
CREATE INDEX products_category ON products(organization_id,category_id);

CREATE TABLE product_barcodes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 product_id uuid NOT NULL,
 barcode text NOT NULL CHECK(length(barcode) BETWEEN 1 AND 128 AND barcode !~ '[[:space:][:cntrl:]]'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,barcode),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE INDEX product_barcodes_product ON product_barcodes(organization_id,product_id,id);

CREATE TABLE product_units (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 product_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 30 AND name=btrim(name)),
 conversion_milli bigint NOT NULL CHECK(conversion_milli BETWEEN 1 AND 1000000000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,product_id,name),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);

ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_categories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_categories
 USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);

ALTER TABLE product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_barcodes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_barcodes
 USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);

ALTER TABLE product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_units FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_units
 USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
