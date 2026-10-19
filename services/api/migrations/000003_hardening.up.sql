CREATE TABLE organization_creation_requests (
 subject text NOT NULL,
 key text NOT NULL CHECK(length(key) BETWEEN 8 AND 128),
 request_hash text NOT NULL,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(subject,key)
);

DO $$ DECLARE target text; BEGIN
 FOREACH target IN ARRAY ARRAY['branches','locations','products','suppliers','supplier_products','inventory_balances',
 'inventory_movements','import_jobs','sales_records','forecast_runs','approval_policies','purchase_orders',
 'purchase_order_items','approval_decisions','transfer_orders','transfer_order_items','goods_receipts','simulations',
 'audit_events','outbox_events','idempotency_records']
 LOOP
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',target);
 END LOOP;
END $$;
