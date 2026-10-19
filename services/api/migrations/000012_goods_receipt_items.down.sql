LOCK TABLE goods_receipt_items IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM goods_receipt_items) THEN
    RAISE EXCEPTION 'cannot downgrade: goods receipt items evidence requires an explicit archival and migration plan' USING ERRCODE='55000';
  END IF;
END $$;

DROP TABLE IF EXISTS goods_receipt_items;
ALTER TABLE goods_receipts DROP CONSTRAINT IF EXISTS goods_receipts_org_id_unique;
