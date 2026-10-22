package application

import "net/http"

func (session *session) supplierReference(supplier string) error {
	if err := ids(supplier); err != nil {
		return err
	}
	var id string
	return session.tx.QueryRow(session.ctx, "SELECT id FROM suppliers WHERE organization_id=$1 AND id=$2 FOR KEY SHARE", session.org, supplier).Scan(&id)
}

func (session *session) activeSupplierReference(supplier string) error {
	if err := ids(supplier); err != nil {
		return err
	}
	var id string
	return session.tx.QueryRow(session.ctx, "SELECT id FROM suppliers WHERE organization_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE", session.org, supplier).Scan(&id)
}

func (session *session) supplierCatalog(request *http.Request) (any, error) {
	product, err := metadataProductFilter(session, request)
	if err != nil {
		return nil, err
	}
	var supplier any
	if values, present := request.URL.Query()["supplier_id"]; present {
		if len(values) != 1 {
			return nil, invalid("Provide a single supplier_id filter.")
		}
		if err := session.supplierReference(values[0]); err != nil {
			return nil, err
		}
		supplier = values[0]
	}
	limit, offset := bounds(request)
	return session.paginatedList("SELECT sp.*,sp.product_id AS id,p.name AS product_name,p.sku,s.name AS supplier_name FROM supplier_products sp JOIN products p ON p.organization_id=sp.organization_id AND p.id=sp.product_id JOIN suppliers s ON s.organization_id=sp.organization_id AND s.id=sp.supplier_id WHERE sp.organization_id=$1 AND ($2::uuid IS NULL OR sp.supplier_id=$2) AND ($3::uuid IS NULL OR sp.product_id=$3) ORDER BY p.sku,p.id,s.id LIMIT $4 OFFSET $5", limit, offset, session.org, supplier, product, limit+1, offset)
}

func (session *session) saveSupplierTerms(data []byte) (any, error) {
	var input struct {
		Supplier string `json:"supplier_id"`
		Product  string `json:"product_id"`
		Cost     *int64 `json:"unit_cost_minor"`
		MOQ      *int64 `json:"moq_milli"`
		Pack     *int64 `json:"pack_milli"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if input.Cost == nil || input.MOQ == nil || input.Pack == nil {
		return nil, invalid("unit_cost_minor, moq_milli and pack_milli are required integer values.")
	}
	if *input.Cost < 0 || *input.Cost > 1000000000 || *input.MOQ < 1 || *input.MOQ > 1000000000000 || *input.Pack < 1 || *input.Pack > 1000000000000 {
		return nil, invalid("Unit cost must be 0 to 1000000000 minor units; MOQ and pack must be 1 to 1000000000000 thousandths.")
	}
	if err := session.activeSupplierReference(input.Supplier); err != nil {
		return nil, err
	}
	if err := metadataActiveProduct(session, input.Product); err != nil {
		return nil, err
	}
	return session.object("INSERT INTO supplier_products(organization_id,supplier_id,product_id,unit_cost_minor,moq_milli,pack_milli) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,supplier_id,product_id) DO UPDATE SET unit_cost_minor=excluded.unit_cost_minor,moq_milli=excluded.moq_milli,pack_milli=excluded.pack_milli RETURNING *,product_id AS id", session.org, input.Supplier, input.Product, *input.Cost, *input.MOQ, *input.Pack)
}
