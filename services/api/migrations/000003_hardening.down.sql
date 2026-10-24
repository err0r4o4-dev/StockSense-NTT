DO $$ DECLARE target text; BEGIN
 FOREACH target IN ARRAY ARRAY['branches','locations','products','suppliers','supplier_products','inventory_balances',
 'inventory_movements','import_jobs','sales_records','forecast_runs','approval_policies','purchase_orders',
 'purchase_order_items','approval_decisions','transfer_orders','transfer_order_items','goods_receipts','simulations',
 'audit_events','outbox_events','idempotency_records']
 LOOP
  EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY',target);
 END LOOP;
END $$;

DROP TABLE organization_creation_requests;
