CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 currency text NOT NULL DEFAULT 'THB' CHECK(currency ~ '^[A-Z]{3}$'), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (subject text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE memberships (
 organization_id uuid NOT NULL REFERENCES organizations(id), subject text NOT NULL REFERENCES users(subject),
 role text NOT NULL CHECK(role IN ('organization_admin','purchasing_manager','branch_manager','inventory_operator','viewer')),
 branch_ids uuid[] NOT NULL DEFAULT '{}', PRIMARY KEY(organization_id,subject)
);
CREATE TABLE branches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120), code text NOT NULL CHECK(length(code) BETWEEN 1 AND 40),
 UNIQUE(organization_id,id), UNIQUE(organization_id,code)
);
CREATE TABLE locations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 kind text NOT NULL CHECK(kind IN ('shelf','backroom','warehouse')),
 UNIQUE(organization_id,id), FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE TABLE products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 sku text NOT NULL CHECK(length(sku) BETWEEN 1 AND 80), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
 unit text NOT NULL DEFAULT 'unit' CHECK(length(unit) BETWEEN 1 AND 30),
 safety_stock_milli bigint NOT NULL DEFAULT 0 CHECK(safety_stock_milli BETWEEN 0 AND 1000000000000),
 UNIQUE(organization_id,id), UNIQUE(organization_id,sku)
);
CREATE TABLE suppliers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200), lead_time_days integer NOT NULL CHECK(lead_time_days BETWEEN 0 AND 365),
 UNIQUE(organization_id,id)
);
CREATE TABLE supplier_products (
 organization_id uuid NOT NULL REFERENCES organizations(id), supplier_id uuid NOT NULL, product_id uuid NOT NULL,
 unit_cost_minor bigint NOT NULL CHECK(unit_cost_minor BETWEEN 0 AND 1000000000),
 moq_milli bigint NOT NULL CHECK(moq_milli BETWEEN 1 AND 1000000000000),
 pack_milli bigint NOT NULL CHECK(pack_milli BETWEEN 1 AND 1000000000000),
 PRIMARY KEY(organization_id,supplier_id,product_id),
 FOREIGN KEY(organization_id,supplier_id) REFERENCES suppliers(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE TABLE inventory_balances (
 organization_id uuid NOT NULL REFERENCES organizations(id), location_id uuid NOT NULL, product_id uuid NOT NULL,
 on_hand_milli bigint NOT NULL DEFAULT 0 CHECK(on_hand_milli BETWEEN 0 AND 1000000000000),
 reserved_milli bigint NOT NULL DEFAULT 0 CHECK(reserved_milli>=0 AND reserved_milli<=on_hand_milli),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,location_id,product_id),
 FOREIGN KEY(organization_id,location_id) REFERENCES locations(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE TABLE inventory_movements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid NOT NULL, product_id uuid NOT NULL, quantity_milli bigint NOT NULL CHECK(quantity_milli<>0),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500), reference_id uuid, actor text NOT NULL REFERENCES users(subject),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,location_id,product_id) REFERENCES inventory_balances(organization_id,location_id,product_id)
);
CREATE INDEX movement_lookup ON inventory_movements(organization_id,created_at DESC);
CREATE TABLE import_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 source text NOT NULL, row_count integer NOT NULL CHECK(row_count>=0), actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE TABLE sales_records (
 organization_id uuid NOT NULL REFERENCES organizations(id), branch_id uuid NOT NULL, product_id uuid NOT NULL,
 date date NOT NULL, quantity_milli bigint NOT NULL CHECK(quantity_milli BETWEEN 0 AND 1000000000000),
 source_id text NOT NULL CHECK(length(source_id) BETWEEN 1 AND 200), import_id uuid NOT NULL,
 PRIMARY KEY(organization_id,source_id), FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
 FOREIGN KEY(organization_id,import_id) REFERENCES import_jobs(organization_id,id)
);
CREATE INDEX sales_series ON sales_records(organization_id,branch_id,product_id,date);
CREATE TABLE forecast_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL, product_id uuid NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id), FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE INDEX forecast_latest ON forecast_runs(organization_id,branch_id,product_id,created_at DESC);
CREATE TABLE approval_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120), min_amount_minor bigint NOT NULL CHECK(min_amount_minor>=0),
 approver_role text NOT NULL CHECK(approver_role IN ('organization_admin','purchasing_manager','branch_manager')),
 allow_self_approval boolean NOT NULL DEFAULT false, UNIQUE(organization_id,id)
);
CREATE TABLE purchase_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 supplier_id uuid NOT NULL, location_id uuid NOT NULL, status text NOT NULL DEFAULT 'draft'
 CHECK(status IN ('draft','pending_approval','approved','rejected','released','partially_received','completed','cancelled')),
 total_minor bigint NOT NULL CHECK(total_minor BETWEEN 0 AND 9000000000000000), currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 supplier_name text NOT NULL, lead_time_days integer NOT NULL, expected_date date NOT NULL,
 created_by text NOT NULL REFERENCES users(subject), version integer NOT NULL DEFAULT 1, approved_version integer,
 approver_role text, allow_self_approval boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,supplier_id) REFERENCES suppliers(organization_id,id),
 FOREIGN KEY(organization_id,location_id) REFERENCES locations(organization_id,id)
);
CREATE TABLE purchase_order_items (
 organization_id uuid NOT NULL, purchase_order_id uuid NOT NULL, product_id uuid NOT NULL,
 quantity_milli bigint NOT NULL CHECK(quantity_milli BETWEEN 1 AND 1000000000000),
 received_milli bigint NOT NULL DEFAULT 0 CHECK(received_milli BETWEEN 0 AND quantity_milli),
 unit_cost_minor bigint NOT NULL CHECK(unit_cost_minor>=0), PRIMARY KEY(organization_id,purchase_order_id,product_id),
 FOREIGN KEY(organization_id,purchase_order_id) REFERENCES purchase_orders(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE TABLE approval_decisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, purchase_order_id uuid NOT NULL,
 actor text NOT NULL REFERENCES users(subject), decision text NOT NULL CHECK(decision IN ('approve','reject')),
 document_version integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,purchase_order_id) REFERENCES purchase_orders(organization_id,id)
);
CREATE TABLE transfer_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 source_location_id uuid NOT NULL, destination_location_id uuid NOT NULL, CHECK(source_location_id<>destination_location_id),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','in_transit','partially_received','completed')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,source_location_id) REFERENCES locations(organization_id,id),
 FOREIGN KEY(organization_id,destination_location_id) REFERENCES locations(organization_id,id)
);
CREATE TABLE transfer_order_items (
 organization_id uuid NOT NULL, transfer_order_id uuid NOT NULL, product_id uuid NOT NULL,
 quantity_milli bigint NOT NULL CHECK(quantity_milli BETWEEN 1 AND 1000000000000),
 received_milli bigint NOT NULL DEFAULT 0 CHECK(received_milli BETWEEN 0 AND quantity_milli),
 PRIMARY KEY(organization_id,transfer_order_id,product_id),
 FOREIGN KEY(organization_id,transfer_order_id) REFERENCES transfer_orders(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE TABLE goods_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 document_id uuid NOT NULL, document_type text NOT NULL CHECK(document_type IN ('purchase','transfer')),
 items jsonb NOT NULL, actor text NOT NULL REFERENCES users(subject), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE simulations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL, product_id uuid NOT NULL, input jsonb NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 actor text NOT NULL, action text NOT NULL, resource_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE outbox_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 event_type text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 processed_at timestamptz, attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX outbox_pending ON outbox_events(created_at) WHERE processed_at IS NULL;
CREATE TABLE idempotency_records (
 organization_id uuid NOT NULL REFERENCES organizations(id), key text NOT NULL CHECK(length(key) BETWEEN 8 AND 128),
 actor text NOT NULL, action text NOT NULL, request_hash text NOT NULL, response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,key)
);

CREATE FUNCTION prevent_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'inventory ledger is append only'; END;
$$;
CREATE TRIGGER immutable_inventory_movements BEFORE UPDATE OR DELETE ON inventory_movements
 FOR EACH ROW EXECUTE FUNCTION prevent_ledger_change();

DO $$ DECLARE target text; BEGIN
 FOREACH target IN ARRAY ARRAY['branches','locations','products','suppliers','supplier_products','inventory_balances',
 'inventory_movements','import_jobs','sales_records','forecast_runs','approval_policies','purchase_orders',
 'purchase_order_items','approval_decisions','transfer_orders','transfer_order_items','goods_receipts','simulations','audit_events','outbox_events','idempotency_records']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',target);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = nullif(current_setting(''app.organization_id'',true),'''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''app.organization_id'',true),'''')::uuid)',target);
 END LOOP;
END $$;
