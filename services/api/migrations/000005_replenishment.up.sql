CREATE TABLE replenishment_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id),
 source_location_id uuid NOT NULL,
 destination_location_id uuid NOT NULL,
 actor text NOT NULL REFERENCES users(subject),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','confirmed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz,
 cancelled_at timestamptz,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,source_location_id) REFERENCES locations(organization_id,id),
 FOREIGN KEY(organization_id,destination_location_id) REFERENCES locations(organization_id,id),
 CHECK(source_location_id<>destination_location_id),
 CHECK((status='reserved' AND confirmed_at IS NULL AND cancelled_at IS NULL)
    OR (status='confirmed' AND confirmed_at IS NOT NULL AND cancelled_at IS NULL)
    OR (status='cancelled' AND confirmed_at IS NULL AND cancelled_at IS NOT NULL))
);

CREATE TABLE replenishment_items (
 organization_id uuid NOT NULL,
 replenishment_id uuid NOT NULL,
 product_id uuid NOT NULL,
 quantity_milli bigint NOT NULL CHECK(quantity_milli BETWEEN 1 AND 1000000000000),
 PRIMARY KEY(organization_id,replenishment_id,product_id),
 FOREIGN KEY(organization_id,replenishment_id) REFERENCES replenishment_tasks(organization_id,id),
 FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
);

CREATE INDEX replenishment_tasks_source ON replenishment_tasks(organization_id,source_location_id,created_at DESC);
CREATE INDEX replenishment_tasks_destination ON replenishment_tasks(organization_id,destination_location_id,created_at DESC);

ALTER TABLE replenishment_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE replenishment_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON replenishment_tasks
 USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);

ALTER TABLE replenishment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE replenishment_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON replenishment_items
 USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
