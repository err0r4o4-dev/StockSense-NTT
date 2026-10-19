CREATE TABLE stock_counts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid NOT NULL,
 actor text NOT NULL REFERENCES users(subject),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','applied','cancelled')),
 source text,
 snapshot_id text,
 request_hash text,
 observed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 applied_at timestamptz,
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,source,snapshot_id),
 FOREIGN KEY(organization_id,location_id) REFERENCES locations(organization_id,id),
 CHECK((source IS NULL AND snapshot_id IS NULL AND request_hash IS NULL) OR
       (length(source) BETWEEN 1 AND 200 AND length(snapshot_id) BETWEEN 1 AND 200 AND length(request_hash)=64))
);
CREATE TABLE stock_count_items (
 organization_id uuid NOT NULL,
 stock_count_id uuid NOT NULL,
 product_id uuid NOT NULL,
 counted_milli bigint NOT NULL CHECK(counted_milli BETWEEN 0 AND 1000000000000),
 expected_on_hand_milli bigint NOT NULL CHECK(expected_on_hand_milli>=0),
 expected_reserved_milli bigint NOT NULL CHECK(expected_reserved_milli>=0),
 balance_updated_at timestamptz NOT NULL,
 variance_milli bigint GENERATED ALWAYS AS (counted_milli-expected_on_hand_milli) STORED,
 PRIMARY KEY(organization_id,stock_count_id,product_id),
 FOREIGN KEY(organization_id,stock_count_id) REFERENCES stock_counts(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE INDEX stock_counts_location ON stock_counts(organization_id,location_id,created_at DESC);
ALTER TABLE stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_counts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_counts USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE stock_count_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_count_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_count_items USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
