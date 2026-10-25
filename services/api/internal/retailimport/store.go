package retailimport

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"time"
)

type Target struct{ Organization, Actor, Source, ManifestHash string }
type Result struct {
	ID         string `json:"id"`
	Inserted   int    `json:"inserted"`
	Duplicates int    `json:"duplicates"`
}

func authorize(ctx context.Context, tx pgx.Tx, target Target) error {
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0)),set_config('app.organization_id',$1::text,true)", target.Organization); err != nil {
		return err
	}
	var role string
	var branches int
	if err := tx.QueryRow(ctx, "SELECT role,cardinality(branch_ids) FROM memberships WHERE organization_id=$1 AND subject=$2 FOR SHARE", target.Organization, target.Actor).Scan(&role, &branches); err != nil {
		return fmt.Errorf("membership required: %w", err)
	}
	if role != "organization_admin" || branches != 0 {
		return fmt.Errorf("unrestricted organization administrator required")
	}
	return nil
}

func ImportBatch(ctx context.Context, conn *pgx.Conn, target Target, file Artifact, branch string, products map[string]string, rows []Row) (Result, error) {
	var result Result
	if len(rows) < 1 || len(rows) > 10000 || len(rows) != file.Rows {
		return result, fmt.Errorf("invalid batch size")
	}
	tx, err := conn.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(context.Background())
	if err = authorize(ctx, tx, target); err != nil {
		return result, err
	}
	var branchCode string
	if err = tx.QueryRow(ctx, "SELECT code FROM branches WHERE organization_id=$1 AND id=$2 FOR SHARE", target.Organization, branch).Scan(&branchCode); err != nil || branchCode != file.Branch {
		return result, fmt.Errorf("active source branch required: %v", err)
	}
	key := "retail:file:" + Hash([]byte(target.Source+"/"+file.Path))
	hash := Hash([]byte(target.Source + "\x00" + target.ManifestHash + "\x00" + file.SHA256 + "\x00" + branch))
	var oldActor, oldAction, oldHash string
	var saved []byte
	err = tx.QueryRow(ctx, "SELECT actor,action,request_hash,response FROM idempotency_records WHERE organization_id=$1 AND key=$2", target.Organization, key).Scan(&oldActor, &oldAction, &oldHash, &saved)
	if err == nil {
		if oldActor != target.Actor || oldAction != "retail.bulk.file" || oldHash != hash {
			return result, fmt.Errorf("checkpoint binding conflict")
		}
		if err = json.Unmarshal(saved, &result); err != nil {
			return result, err
		}
		return result, tx.Commit(ctx)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return result, err
	}
	// The temporary staging table is session-local, bounded to one source file and
	// automatically emptied on commit; authoritative rows still use ordinary RLS.
	_, err = tx.Exec(ctx, `CREATE TEMP TABLE IF NOT EXISTS retail_stage(source_id text PRIMARY KEY,product_id uuid NOT NULL,date date NOT NULL,quantity_milli bigint NOT NULL) ON COMMIT DELETE ROWS`)
	if err != nil {
		return result, err
	}
	copied := make([][]any, 0, len(rows))
	productIDs := map[string]bool{}
	for _, row := range rows {
		id, ok := products[row.SKU]
		if !ok {
			return result, fmt.Errorf("unknown source SKU")
		}
		var uuid pgtype.UUID
		if err = uuid.Scan(id); err != nil {
			return result, err
		}
		day, e := time.Parse("2006-01-02", row.Date)
		if e != nil {
			return result, e
		}
		copied = append(copied, []any{row.SourceID, uuid, day, row.Quantity})
		productIDs[id] = true
	}
	ids := make([]string, 0, len(productIDs))
	for id := range productIDs {
		ids = append(ids, id)
	}
	var active int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM products WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL", target.Organization, ids).Scan(&active); err != nil || active != len(ids) {
		return result, fmt.Errorf("active same-tenant products required: %v", err)
	}
	if _, err = tx.CopyFrom(ctx, pgx.Identifier{"retail_stage"}, []string{"source_id", "product_id", "date", "quantity_milli"}, pgx.CopyFromRows(copied)); err != nil {
		return result, err
	}
	var conflict bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM retail_stage s JOIN sales_records r ON r.organization_id=$1 AND r.source_id=s.source_id WHERE (r.branch_id,r.product_id,r.date,r.quantity_milli) IS DISTINCT FROM ($2::uuid,s.product_id,s.date,s.quantity_milli))`, target.Organization, branch).Scan(&conflict)
	if err != nil {
		return result, err
	}
	if conflict {
		return result, fmt.Errorf("source observation conflicts with stored data")
	}
	err = tx.QueryRow(ctx, `INSERT INTO import_jobs(organization_id,source,row_count,submitted_count,duplicate_count,status,actor) VALUES($1,$2,0,$3,0,'processing',$4) RETURNING id`, target.Organization, target.Source+" historical bulk / "+file.Path, len(rows), target.Actor).Scan(&result.ID)
	if err != nil {
		return result, err
	}
	command, err := tx.Exec(ctx, `INSERT INTO sales_records(organization_id,branch_id,product_id,date,quantity_milli,source_id,import_id) SELECT $1,$2,s.product_id,s.date,s.quantity_milli,s.source_id,$3 FROM retail_stage s LEFT JOIN sales_records r ON r.organization_id=$1 AND r.source_id=s.source_id WHERE r.source_id IS NULL ORDER BY s.source_id`, target.Organization, branch, result.ID)
	if err != nil {
		return result, err
	}
	result.Inserted = int(command.RowsAffected())
	result.Duplicates = len(rows) - result.Inserted
	if _, err = tx.Exec(ctx, `UPDATE import_jobs SET row_count=$3,duplicate_count=$4,status='committed',completed_at=clock_timestamp() WHERE organization_id=$1 AND id=$2`, target.Organization, result.ID, result.Inserted, result.Duplicates); err != nil {
		return result, err
	}
	encoded, err := json.Marshal(result)
	if err != nil {
		return result, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO idempotency_records(organization_id,key,actor,action,request_hash,response) VALUES($1,$2,$3,'retail.bulk.file',$4,$5)`, target.Organization, key, target.Actor, hash, encoded); err != nil {
		return result, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES($1,$2,'retail.bulk.file',$3)`, target.Organization, target.Actor, result.ID); err != nil {
		return result, err
	}
	payload, _ := json.Marshal(map[string]any{"resource_path": "/api/v1/sales/import", "resource_audiences": []string{branch}, "import_id": result.ID, "manifest_sha256": target.ManifestHash, "file_sha256": file.SHA256})
	if _, err = tx.Exec(ctx, `INSERT INTO outbox_events(organization_id,event_type,payload) VALUES($1,'retail.bulk.file',$2)`, target.Organization, payload); err != nil {
		return result, err
	}
	return result, tx.Commit(ctx)
}
