CREATE TABLE realtime_audience_revisions (
 organization_id uuid NOT NULL REFERENCES organizations(id),
 audience text NOT NULL,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id, audience),
 CHECK(audience IN ('all','catalog','administration') OR audience ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
);
ALTER TABLE realtime_audience_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE realtime_audience_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON realtime_audience_revisions
 USING (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid);

REVOKE ALL ON realtime_audience_revisions FROM PUBLIC;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stocksense_runtime') THEN
  EXECUTE 'GRANT SELECT, INSERT, UPDATE ON realtime_audience_revisions TO stocksense_runtime';
 END IF;
END $$;

CREATE FUNCTION advance_realtime_audience_revisions() RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
 target_audience text;
BEGIN
 INSERT INTO realtime_audience_revisions(organization_id,audience,revision)
 VALUES(NEW.organization_id,'all',1)
 ON CONFLICT(organization_id,audience)
 DO UPDATE SET revision=realtime_audience_revisions.revision+1,updated_at=now();

 FOR target_audience IN
  SELECT DISTINCT value
  FROM jsonb_array_elements_text(COALESCE(NEW.payload->'resource_audiences','[]'::jsonb)) AS entry(value)
  WHERE value <> 'all'
 LOOP
  IF target_audience IN ('catalog','administration') THEN
   INSERT INTO realtime_audience_revisions(organization_id,audience,revision)
   VALUES(NEW.organization_id,target_audience,1)
   ON CONFLICT(organization_id,audience)
   DO UPDATE SET revision=realtime_audience_revisions.revision+1,updated_at=now();
  ELSIF target_audience ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS(SELECT 1 FROM branches WHERE organization_id=NEW.organization_id AND id=target_audience::uuid) THEN
   INSERT INTO realtime_audience_revisions(organization_id,audience,revision)
   VALUES(NEW.organization_id,lower(target_audience),1)
   ON CONFLICT(organization_id,audience)
   DO UPDATE SET revision=realtime_audience_revisions.revision+1,updated_at=now();
  END IF;
 END LOOP;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION advance_realtime_audience_revisions() FROM PUBLIC;
CREATE TRIGGER outbox_advances_realtime_audience_revisions
 AFTER INSERT ON outbox_events
 FOR EACH ROW EXECUTE FUNCTION advance_realtime_audience_revisions();
