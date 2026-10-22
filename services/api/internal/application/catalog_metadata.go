package application

import (
	"encoding/json"
	"net/http"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

func (api *API) catalogMetadataRoutes(router chi.Router) {
	api.route(router, "GET", "/product-categories", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		return session.list("SELECT * FROM product_categories WHERE organization_id=$1 ORDER BY name,id LIMIT $2 OFFSET $3", session.org, limit, offset)
	})
	api.route(router, "POST", "/product-categories", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		name, err := metadataCategoryName(data)
		if err != nil {
			return nil, err
		}
		return session.object("INSERT INTO product_categories(organization_id,name) VALUES($1,$2) RETURNING *", session.org, name)
	})
	api.route(router, "PATCH", "/product-categories/{id}", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		id := chi.URLParam(request, "id")
		if err := ids(id); err != nil {
			return nil, err
		}
		name, err := metadataCategoryName(data)
		if err != nil {
			return nil, err
		}
		return session.object("UPDATE product_categories SET name=$3,updated_at=now() WHERE organization_id=$1 AND id=$2 RETURNING *", session.org, id, name)
	})
	api.route(router, "PATCH", "/products/{id}/metadata", "catalog", func(session *session, request *http.Request, data []byte) (any, error) {
		product := chi.URLParam(request, "id")
		if err := metadataActiveProduct(session, product); err != nil {
			return nil, err
		}
		var input struct {
			Category json.RawMessage `json:"category_id"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if len(input.Category) == 0 {
			return nil, invalid("category_id must be a UUID or null to clear the category.")
		}
		var category *string
		if err := json.Unmarshal(input.Category, &category); err != nil {
			return nil, invalid("category_id must be a UUID or null.")
		}
		if category != nil {
			if err := ids(*category); err != nil {
				return nil, err
			}
			var id string
			if err := session.tx.QueryRow(session.ctx, "SELECT id FROM product_categories WHERE organization_id=$1 AND id=$2 FOR KEY SHARE", session.org, *category).Scan(&id); err != nil {
				return nil, err
			}
		}
		return session.object("UPDATE products SET category_id=$3 WHERE organization_id=$1 AND id=$2 RETURNING *", session.org, product, category)
	})
	api.route(router, "GET", "/product-barcodes", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		product, err := metadataProductFilter(session, request)
		if err != nil {
			return nil, err
		}
		limit, offset := bounds(request)
		return session.list("SELECT * FROM product_barcodes WHERE organization_id=$1 AND ($2::uuid IS NULL OR product_id=$2) ORDER BY barcode,id LIMIT $3 OFFSET $4", session.org, product, limit, offset)
	})
	api.route(router, "POST", "/product-barcodes", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Product string `json:"product_id"`
			Barcode string `json:"barcode"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if utf8.RuneCountInString(input.Barcode) < 1 || utf8.RuneCountInString(input.Barcode) > 128 || strings.IndexFunc(input.Barcode, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
			return nil, invalid("barcode must contain 1 to 128 characters without whitespace or control characters.")
		}
		if err := metadataActiveProduct(session, input.Product); err != nil {
			return nil, err
		}
		return session.object("INSERT INTO product_barcodes(organization_id,product_id,barcode) VALUES($1,$2,$3) RETURNING *", session.org, input.Product, input.Barcode)
	})
	api.route(router, "GET", "/product-units", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		product, err := metadataProductFilter(session, request)
		if err != nil {
			return nil, err
		}
		limit, offset := bounds(request)
		return session.list("SELECT * FROM product_units WHERE organization_id=$1 AND ($2::uuid IS NULL OR product_id=$2) ORDER BY name,id LIMIT $3 OFFSET $4", session.org, product, limit, offset)
	})
	api.route(router, "POST", "/product-units", "catalog", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Product    string `json:"product_id"`
			Name       string `json:"name"`
			Conversion int64  `json:"conversion_milli"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		input.Name = strings.TrimSpace(input.Name)
		if input.Name == "" || utf8.RuneCountInString(input.Name) > 30 {
			return nil, invalid("Unit name must contain 1 to 30 characters.")
		}
		if input.Conversion < 1 || input.Conversion > 1000000000000 {
			return nil, invalid("conversion_milli must be an integer between 1 and 1000000000000.")
		}
		if err := metadataActiveProduct(session, input.Product); err != nil {
			return nil, err
		}
		return session.object("INSERT INTO product_units(organization_id,product_id,name,conversion_milli) VALUES($1,$2,$3,$4) RETURNING *", session.org, input.Product, input.Name, input.Conversion)
	})
}

func metadataCategoryName(data []byte) (string, error) {
	var input struct {
		Name string `json:"name"`
	}
	if err := decode(data, &input); err != nil {
		return "", err
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" || utf8.RuneCountInString(input.Name) > 120 {
		return "", invalid("Category name must contain 1 to 120 characters.")
	}
	return input.Name, nil
}

func metadataProduct(session *session, product string) error {
	if err := ids(product); err != nil {
		return err
	}
	var id string
	return session.tx.QueryRow(session.ctx, "SELECT id FROM products WHERE organization_id=$1 AND id=$2 FOR KEY SHARE", session.org, product).Scan(&id)
}

func metadataActiveProduct(session *session, product string) error {
	if err := ids(product); err != nil {
		return err
	}
	var id string
	if err := session.tx.QueryRow(session.ctx, "SELECT id FROM products WHERE organization_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE", session.org, product).Scan(&id); err != nil {
		return err
	}
	return nil
}

func metadataProductFilter(session *session, request *http.Request) (any, error) {
	values, present := request.URL.Query()["product_id"]
	if !present {
		return nil, nil
	}
	if len(values) != 1 {
		return nil, invalid("Provide a single product_id filter.")
	}
	if err := metadataProduct(session, values[0]); err != nil {
		return nil, err
	}
	return values[0], nil
}
