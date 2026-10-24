DROP TABLE idempotency_records, outbox_events, audit_events, simulations, goods_receipts,
 transfer_order_items, transfer_orders, approval_decisions, purchase_order_items, purchase_orders,
 approval_policies, forecast_runs, sales_records, import_jobs, inventory_movements, inventory_balances,
 supplier_products, suppliers, products, locations, branches, memberships, users, organizations;
DROP FUNCTION prevent_ledger_change();
