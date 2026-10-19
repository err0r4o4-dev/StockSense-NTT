ALTER TABLE approval_policies
  ADD COLUMN category_id uuid REFERENCES product_categories(id) ON DELETE SET NULL,
  ADD COLUMN risk_level text CHECK (risk_level IS NULL OR risk_level IN ('healthy', 'warning', 'critical'));

CREATE INDEX idx_approval_policies_category ON approval_policies(organization_id, category_id) WHERE category_id IS NOT NULL;
CREATE INDEX idx_approval_policies_risk ON approval_policies(organization_id, risk_level) WHERE risk_level IS NOT NULL;