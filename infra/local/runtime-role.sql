-- Run in a dedicated migration-owner psql process with POSTGRES_RUNTIME_PASSWORD
-- in its environment (not secret argv). Explicit psql variables remain supported.
\if :{?runtime_password}
\else
\getenv runtime_password POSTGRES_RUNTIME_PASSWORD
\if :{?runtime_password}
\else
\quit 1
\endif
\endif
\if :{?migration_role}
\else
SELECT current_user AS migration_role \gset
\endif

DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stocksense_runtime') THEN
  CREATE ROLE stocksense_runtime NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS LOGIN;
 END IF;
 -- RDS owners are not PostgreSQL superusers. They cannot ALTER even the
 -- negative SUPERUSER/REPLICATION/BYPASSRLS flags; reject unsafe existing
 -- roles instead of attempting to silently repair them.
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stocksense_runtime'
            AND (rolsuper OR rolreplication OR rolbypassrls)) THEN
  RAISE EXCEPTION 'unsafe existing stocksense_runtime role; privileged operator remediation required';
 END IF;
END $$;

ALTER ROLE stocksense_runtime NOINHERIT NOCREATEDB NOCREATEROLE LOGIN PASSWORD :'runtime_password';
GRANT USAGE ON SCHEMA public TO stocksense_runtime;

-- Bootstrap identity tables intentionally remain outside forced tenant RLS.
GRANT SELECT, INSERT ON organizations TO stocksense_runtime;
GRANT SELECT, INSERT ON users TO stocksense_runtime;
GRANT SELECT, INSERT, UPDATE ON memberships TO stocksense_runtime;
GRANT SELECT, INSERT ON organization_creation_requests TO stocksense_runtime;

GRANT SELECT, INSERT, UPDATE ON branches, locations, products, suppliers, supplier_products,
 inventory_balances, import_jobs, sales_records, forecast_runs, approval_policies, purchase_orders,
 purchase_order_items, transfer_orders, transfer_order_items, goods_receipts,
 simulations, idempotency_records, stock_counts, stock_count_items, transfer_policies, replenishment_tasks, replenishment_items,
 product_categories, product_barcodes, product_units TO stocksense_runtime;
GRANT DELETE ON purchase_order_items TO stocksense_runtime;
-- The inventory ledger is append-only even if an application query is compromised.
GRANT SELECT, INSERT ON inventory_movements, approval_decisions, audit_events, outbox_events TO stocksense_runtime;
-- These tables are introduced by later migrations. Keep bootstrap idempotent
-- for an older schema while granting them on a fully migrated installation.
DO $$
BEGIN
 IF to_regclass('public.realtime_audience_revisions') IS NOT NULL THEN
  EXECUTE 'GRANT SELECT, INSERT, UPDATE ON realtime_audience_revisions TO stocksense_runtime';
 END IF;
 IF to_regclass('public.stock_alerts') IS NOT NULL THEN
  EXECUTE 'GRANT SELECT, INSERT, UPDATE ON stock_alerts TO stocksense_runtime';
 END IF;
 IF to_regclass('public.stock_alert_acknowledgments') IS NOT NULL THEN
  EXECUTE 'GRANT SELECT, INSERT ON stock_alert_acknowledgments TO stocksense_runtime';
 END IF;
END $$;
-- Receipt history and receiving require reads/inserts, never mutable receipt lines.
GRANT SELECT, INSERT ON goods_receipt_items TO stocksense_runtime;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON goods_receipt_items FROM stocksense_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions TO stocksense_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE :"migration_role" IN SCHEMA public
 REVOKE ALL ON TABLES FROM stocksense_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE :"migration_role" IN SCHEMA public
 GRANT USAGE, SELECT ON SEQUENCES TO stocksense_runtime;
REVOKE UPDATE, DELETE ON inventory_movements, approval_decisions, audit_events, outbox_events FROM stocksense_runtime;
