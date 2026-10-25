CREATE TABLE stock_alerts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL,
 product_id uuid NOT NULL,
 severity text NOT NULL CHECK(severity IN ('warning','critical')),
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 resolution text CHECK(resolution IN ('risk_cleared','unassessed','severity_changed','no_longer_assessed')),
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
 CHECK((resolved_at IS NULL) = (resolution IS NULL))
);
CREATE UNIQUE INDEX stock_alert_active_pair ON stock_alerts(organization_id,branch_id,product_id) WHERE resolved_at IS NULL;
CREATE INDEX stock_alert_history ON stock_alerts(organization_id,created_at DESC,id);
CREATE TABLE stock_alert_acknowledgments (
 organization_id uuid NOT NULL,
 alert_id uuid NOT NULL,
 subject text NOT NULL,
 acknowledged_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,alert_id,subject),
 FOREIGN KEY(organization_id,alert_id) REFERENCES stock_alerts(organization_id,id),
 FOREIGN KEY(organization_id,subject) REFERENCES memberships(organization_id,subject)
);
ALTER TABLE stock_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_alerts
 USING (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid);
ALTER TABLE stock_alert_acknowledgments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_alert_acknowledgments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_alert_acknowledgments
 USING (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid);
REVOKE ALL ON stock_alerts,stock_alert_acknowledgments FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stocksense_runtime') THEN
  GRANT SELECT,INSERT,UPDATE ON stock_alerts TO stocksense_runtime;
  GRANT SELECT,INSERT ON stock_alert_acknowledgments TO stocksense_runtime;
 END IF;
END $$;
