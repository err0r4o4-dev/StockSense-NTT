DO $$ BEGIN
 -- The non-superuser migration owner must see every tenant's history. Keep
 -- the owner-only bypass, guard and drops in one atomic statement: refusal
 -- restores FORCE RLS as well as preserving both tables.
 ALTER TABLE stock_alerts NO FORCE ROW LEVEL SECURITY;
 IF EXISTS(SELECT 1 FROM stock_alerts) THEN
  RAISE EXCEPTION 'Stock alert history must be retained before rollback' USING ERRCODE='55000';
 END IF;
 DROP TABLE stock_alert_acknowledgments;
 DROP TABLE stock_alerts;
END $$;
