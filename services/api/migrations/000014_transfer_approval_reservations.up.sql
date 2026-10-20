LOCK TABLE transfer_orders, transfer_order_items, replenishment_tasks, replenishment_items, inventory_balances, approval_decisions IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  PERFORM 1
  FROM inventory_balances balance
  JOIN (
    SELECT transfer.organization_id, transfer.source_location_id, item.product_id,
           sum(item.quantity_milli) AS quantity_milli
    FROM transfer_orders transfer
    JOIN transfer_order_items item
      ON item.organization_id = transfer.organization_id
     AND item.transfer_order_id = transfer.id
    WHERE transfer.status = 'pending_approval'
    GROUP BY transfer.organization_id, transfer.source_location_id, item.product_id
    ORDER BY transfer.organization_id, transfer.source_location_id, item.product_id
  ) pending
    ON balance.organization_id = pending.organization_id
   AND balance.location_id = pending.source_location_id
   AND balance.product_id = pending.product_id
  ORDER BY balance.organization_id, balance.location_id, balance.product_id
  FOR UPDATE OF balance;

  IF EXISTS (
    WITH pending AS (
      SELECT transfer.organization_id, transfer.source_location_id, item.product_id,
             sum(item.quantity_milli) AS quantity_milli
      FROM transfer_orders transfer
      JOIN transfer_order_items item
        ON item.organization_id = transfer.organization_id
       AND item.transfer_order_id = transfer.id
      WHERE transfer.status = 'pending_approval'
      GROUP BY transfer.organization_id, transfer.source_location_id, item.product_id
    ), active_reservations AS (
      SELECT transfer.organization_id, transfer.source_location_id AS location_id, item.product_id,
             item.quantity_milli
      FROM transfer_orders transfer
      JOIN transfer_order_items item
        ON item.organization_id = transfer.organization_id
       AND item.transfer_order_id = transfer.id
      WHERE transfer.status IN ('pending_approval', 'approved', 'reserved')
      UNION ALL
      SELECT task.organization_id, task.source_location_id AS location_id, item.product_id,
             item.quantity_milli
      FROM replenishment_tasks task
      JOIN replenishment_items item
        ON item.organization_id = task.organization_id
       AND item.replenishment_id = task.id
      WHERE task.status = 'reserved'
    ), expected AS (
      SELECT organization_id, location_id, product_id, sum(quantity_milli) AS quantity_milli
      FROM active_reservations
      GROUP BY organization_id, location_id, product_id
    )
    SELECT 1
    FROM pending
    LEFT JOIN inventory_balances balance
      ON balance.organization_id = pending.organization_id
     AND balance.location_id = pending.source_location_id
     AND balance.product_id = pending.product_id
    LEFT JOIN expected
      ON expected.organization_id = pending.organization_id
     AND expected.location_id = pending.source_location_id
     AND expected.product_id = pending.product_id
    WHERE balance.product_id IS NULL
       OR expected.product_id IS NULL
       OR balance.reserved_milli IS DISTINCT FROM expected.quantity_milli
  ) THEN
    RAISE EXCEPTION 'cannot migrate pending transfer approvals: reserved inventory is inconsistent'
      USING ERRCODE = '55000';
  END IF;

  WITH pending AS (
    SELECT transfer.organization_id, transfer.source_location_id, item.product_id,
           sum(item.quantity_milli) AS quantity_milli
    FROM transfer_orders transfer
    JOIN transfer_order_items item
      ON item.organization_id = transfer.organization_id
     AND item.transfer_order_id = transfer.id
    WHERE transfer.status = 'pending_approval'
    GROUP BY transfer.organization_id, transfer.source_location_id, item.product_id
  )
  UPDATE inventory_balances balance
  SET reserved_milli = balance.reserved_milli - pending.quantity_milli,
      updated_at = now()
  FROM pending
  WHERE balance.organization_id = pending.organization_id
    AND balance.location_id = pending.source_location_id
    AND balance.product_id = pending.product_id;

  UPDATE transfer_orders
  SET status = 'draft',
      approval_policy_id = NULL,
      approval_steps = NULL,
      approval_step_index = 0,
      approval_expires_at = NULL,
      require_distinct_approvers = false,
      approver_role = NULL,
      allow_self_approval = false,
      approved_version = NULL,
      version = version + 1
  WHERE status = 'pending_approval';
END $$;

ALTER TABLE transfer_orders ALTER COLUMN status SET DEFAULT 'draft';
