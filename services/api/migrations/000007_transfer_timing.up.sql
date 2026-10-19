ALTER TABLE transfer_orders ADD COLUMN expected_date date;
CREATE INDEX transfer_incoming_date ON transfer_orders(organization_id,expected_date) WHERE status IN ('in_transit','partially_received');
