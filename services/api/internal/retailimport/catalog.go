package retailimport

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"strings"

	"github.com/jackc/pgx/v5"
)

type CatalogProduct struct{ SKU, Name, Unit string }

func ParseCatalog(data []byte, source string) (map[string]CatalogProduct, error) {
	if len(data) == 0 || len(data) > 16<<20 {
		return nil, fmt.Errorf("invalid catalog bounds")
	}
	r := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf})))
	r.FieldsPerRecord = 3
	h, err := r.Read()
	if err != nil || strings.Join(h, ",") != "sku,name,unit" {
		return nil, fmt.Errorf("invalid catalog header")
	}
	products := make(map[string]CatalogProduct)
	for {
		row, err := r.Read()
		if err == io.EOF {
			break
		}
		if err != nil || len(row) != 3 || row[0] == "" || row[1] == "" || row[2] == "" || len(row[0]) > 80 || len(row[1]) > 200 || len(row[2]) > 30 {
			return nil, fmt.Errorf("invalid catalog row")
		}
		if _, ok := products[row[0]]; ok {
			return nil, fmt.Errorf("duplicate catalog SKU %q", row[0])
		}
		products[row[0]] = CatalogProduct{SKU: row[0], Name: row[1], Unit: row[2]}
	}
	if len(products) == 0 {
		return nil, fmt.Errorf("empty catalog")
	}
	return products, nil
}

// ProvisionSource creates or reconciles the source-owned tenant catalog. It is
// safe to rerun: names, currencies, branches, products and the actor membership
// are checked under the same organization advisory lock used by imports.
func ProvisionSource(ctx context.Context, conn *pgx.Conn, actor, source, name, currency string, branches []string, catalog map[string]CatalogProduct) (Target, map[string]string, map[string]string, error) {
	if actor == "" || source == "" || name == "" || currency == "" || len(branches) == 0 || len(catalog) == 0 {
		return Target{}, nil, nil, fmt.Errorf("invalid provisioning input")
	}
	tx, err := conn.Begin(ctx)
	if err != nil {
		return Target{}, nil, nil, err
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))", name+"|"+currency); err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision source lock: %w", err)
	}
	var org string
	err = tx.QueryRow(ctx, "SELECT id FROM organizations WHERE name=$1 AND currency=$2 ORDER BY id LIMIT 1", name, currency).Scan(&org)
	if err == pgx.ErrNoRows {
		err = tx.QueryRow(ctx, "INSERT INTO organizations(name,currency) VALUES($1,$2) RETURNING id", name, currency).Scan(&org)
	}
	if err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision organization lookup/create: %w", err)
	}
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0)),set_config('app.organization_id',$1::text,true)", org); err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision organization context: %w", err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", actor); err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision actor: %w", err)
	}
	var role string
	var branchIDs []string
	err = tx.QueryRow(ctx, "SELECT role,branch_ids::text[] FROM memberships WHERE organization_id=$1 AND subject=$2 FOR UPDATE", org, actor).Scan(&role, &branchIDs)
	if err == pgx.ErrNoRows {
		_, err = tx.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'organization_admin','{}')", org, actor)
	} else if err == nil && (role != "organization_admin" || len(branchIDs) != 0) {
		err = fmt.Errorf("existing actor membership is not unrestricted administrator")
	}
	if err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision membership: %w", err)
	}
	branchIDsByCode := make(map[string]string, len(branches))
	for _, code := range branches {
		var id string
		err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,$2,$3) ON CONFLICT(organization_id,code) DO UPDATE SET code=EXCLUDED.code RETURNING id", org, name+" Store "+code, code).Scan(&id)
		if err != nil {
			return Target{}, nil, nil, fmt.Errorf("provision branch %s: %w", code, err)
		}
		branchIDsByCode[code] = id
	}
	productIDs := make(map[string]string, len(catalog))
	for sku, p := range catalog {
		var id, oldName, oldUnit string
		err = tx.QueryRow(ctx, "SELECT id,name,unit FROM products WHERE organization_id=$1 AND sku=$2 FOR UPDATE", org, sku).Scan(&id, &oldName, &oldUnit)
		if err == pgx.ErrNoRows {
			err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name,unit) VALUES($1,$2,$3,$4) RETURNING id", org, p.SKU, p.Name, p.Unit).Scan(&id)
		} else if err == nil && (oldName != p.Name || oldUnit != p.Unit) {
			err = fmt.Errorf("catalog conflict for SKU %q", sku)
		}
		if err != nil {
			return Target{}, nil, nil, fmt.Errorf("provision product %s: %w", sku, err)
		}
		productIDs[sku] = id
	}
	if _, err = tx.Exec(ctx, "INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES($1,$2,'retail.bulk.provision',$3)", org, actor, org); err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision audit: %w", err)
	}
	if err = tx.Commit(ctx); err != nil {
		return Target{}, nil, nil, fmt.Errorf("provision commit: %w", err)
	}
	return Target{Organization: org, Actor: actor, Source: source}, branchIDsByCode, productIDs, nil
}
