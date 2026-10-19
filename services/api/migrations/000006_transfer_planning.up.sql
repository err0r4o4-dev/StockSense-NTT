CREATE TABLE transfer_policies (
 organization_id uuid NOT NULL REFERENCES organizations(id),
 source_branch_id uuid NOT NULL,
 destination_branch_id uuid NOT NULL,
 lead_time_days integer NOT NULL CHECK(lead_time_days BETWEEN 0 AND 89),
 cost_minor bigint NOT NULL CHECK(cost_minor BETWEEN 0 AND 9000000000000000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,source_branch_id,destination_branch_id),
 CHECK(source_branch_id<>destination_branch_id),
 FOREIGN KEY(organization_id,source_branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,destination_branch_id) REFERENCES branches(organization_id,id)
);
ALTER TABLE transfer_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE transfer_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON transfer_policies USING (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id=nullif(current_setting('app.organization_id',true),'')::uuid);
