ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_org_id_unique UNIQUE (organization_id, id);

CREATE TABLE goods_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  goods_receipt_id uuid NOT NULL,
  product_id uuid NOT NULL,
  accepted_milli bigint NOT NULL CHECK (accepted_milli >= 0),
  rejected_milli bigint NOT NULL DEFAULT 0 CHECK (rejected_milli >= 0),
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (accepted_milli + rejected_milli > 0),
  CHECK (rejected_milli = 0 OR (rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)),
  FOREIGN KEY (organization_id, goods_receipt_id) REFERENCES goods_receipts(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id)
);

INSERT INTO goods_receipt_items (organization_id, goods_receipt_id, product_id, accepted_milli, rejected_milli, rejection_reason, created_at)
SELECT
  g.organization_id,
  g.id,
  (item->>'product_id')::uuid,
  coalesce((item->>'quantity_milli')::bigint, 0),
  coalesce((item->>'rejected_milli')::bigint, 0),
  item->>'rejection_reason',
  g.created_at
FROM goods_receipts g,
jsonb_array_elements(g.items) AS item
WHERE coalesce((item->>'quantity_milli')::bigint, 0) + coalesce((item->>'rejected_milli')::bigint, 0) > 0;

CREATE INDEX idx_goods_receipt_items_receipt ON goods_receipt_items(organization_id, goods_receipt_id);
CREATE INDEX idx_goods_receipt_items_product ON goods_receipt_items(organization_id, product_id);

ALTER TABLE goods_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE goods_receipt_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON goods_receipt_items
  USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
