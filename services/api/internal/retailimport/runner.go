package retailimport

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
)

type SourceConfig struct {
	Key, Name, Currency, Prefix, ManifestHash string
}

type Runner struct {
	S3     *s3.Client
	Bucket string
	DBURL  string
	Actor  string
}

func objectKey(prefix, name string) string {
	return strings.TrimSuffix(prefix, "/") + "/" + strings.TrimPrefix(name, "/")
}

func (r *Runner) object(ctx context.Context, key string, max int64) ([]byte, error) {
	in := &s3.GetObjectInput{Bucket: aws.String(r.Bucket), Key: aws.String(key)}
	if owner := os.Getenv("AWS_ACCOUNT_ID"); owner != "" {
		in.ExpectedBucketOwner = aws.String(owner)
	}
	out, err := r.S3.GetObject(ctx, in)
	if err != nil {
		return nil, err
	}
	defer out.Body.Close()
	if out.ContentLength != nil && *out.ContentLength > max {
		return nil, fmt.Errorf("object %s exceeds bound", key)
	}
	data, err := io.ReadAll(io.LimitReader(out.Body, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > max {
		return nil, fmt.Errorf("object %s exceeds bound", key)
	}
	return data, nil
}

func connectRuntime(ctx context.Context, raw string) (*pgx.Conn, error) {
	if raw == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	for _, old := range []string{"/var/task/rds-ca-bundle.pem", "/var/task/global-bundle.pem"} {
		raw = strings.ReplaceAll(raw, old, "/app/rds-ca-bundle.pem")
	}
	cfg, err := pgx.ParseConfig(raw)
	if err != nil {
		return nil, err
	}
	if cfg.TLSConfig == nil {
		return nil, fmt.Errorf("DATABASE_URL must require verified TLS")
	}
	if cfg.TLSConfig != nil {
		cfg.TLSConfig.MinVersion = tls.VersionTLS12
		cfg.TLSConfig.ServerName = cfg.Host
		pem, err := os.ReadFile("/app/rds-ca-bundle.pem")
		if err != nil {
			return nil, fmt.Errorf("read RDS CA: %w", err)
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(pem) {
			return nil, fmt.Errorf("invalid RDS CA bundle")
		}
		cfg.TLSConfig.RootCAs = pool
		cfg.TLSConfig.InsecureSkipVerify = false
	}
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	var user string
	var bypass bool
	var version int
	var dirty bool
	if err = conn.QueryRow(ctx, "SELECT current_user,rolbypassrls FROM pg_roles WHERE rolname=current_user").Scan(&user, &bypass); err != nil {
		conn.Close(ctx)
		return nil, err
	}
	if user != "stocksense_runtime" || bypass {
		conn.Close(ctx)
		return nil, fmt.Errorf("restricted runtime role required")
	}
	if err = conn.QueryRow(ctx, "SELECT version,dirty FROM schema_migrations").Scan(&version, &dirty); err != nil || version != 19 || dirty {
		conn.Close(ctx)
		return nil, fmt.Errorf("schema must be version 19 and clean: %d/%v: %w", version, dirty, err)
	}
	return conn, nil
}

func (r *Runner) Run(ctx context.Context, sources []SourceConfig) error {
	if len(sources) != 3 {
		return fmt.Errorf("exactly three retail sources required")
	}
	conn, err := connectRuntime(ctx, r.DBURL)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	// This operator run is authorized by the existing signed administrator;
	// never bootstrap an unrelated actor into a source organization.
	var allowed bool
	if err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM memberships WHERE organization_id='349b06e1-48e0-43cb-8a00-592b6b8796e9' AND subject=$1 AND role='organization_admin' AND cardinality(branch_ids)=0)`, r.Actor).Scan(&allowed); err != nil || !allowed {
		return fmt.Errorf("existing source administrator required: %v", err)
	}
	for _, source := range sources {
		if source.ManifestHash == "" || source.Prefix == "" {
			return fmt.Errorf("source %s is not pinned", source.Key)
		}
		manifestBytes, err := r.object(ctx, objectKey(source.Prefix, "manifest.json"), 32<<20)
		if err != nil {
			return err
		}
		if Hash(manifestBytes) != source.ManifestHash {
			return fmt.Errorf("manifest hash changed for %s", source.Key)
		}
		manifest, err := LoadManifest(manifestBytes, source.ManifestHash, source.Key)
		if err != nil {
			return err
		}
		catalogBytes, err := r.object(ctx, objectKey(source.Prefix, "catalog.csv"), 16<<20)
		if err != nil {
			return err
		}
		var catalogArtifact *Artifact
		for i := range manifest.Artifacts {
			if manifest.Artifacts[i].Path == "catalog.csv" {
				catalogArtifact = &manifest.Artifacts[i]
				break
			}
		}
		if catalogArtifact == nil || int64(len(catalogBytes)) != catalogArtifact.Bytes || Hash(catalogBytes) != catalogArtifact.SHA256 {
			return fmt.Errorf("catalog integrity mismatch for %s", source.Key)
		}
		catalog, err := ParseCatalog(catalogBytes, source.Key)
		if err != nil || len(catalog) != manifest.Profile.Products {
			return fmt.Errorf("catalog/profile mismatch for %s: %d/%d: %w", source.Key, len(catalog), manifest.Profile.Products, err)
		}
		target, branches, products, err := ProvisionSource(ctx, conn, r.Actor, source.Key, source.Name, source.Currency, manifest.Profile.Branches, catalog)
		if err != nil {
			return err
		}
		target.ManifestHash = source.ManifestHash
		started := time.Now()
		var importedRows int64
		for i, file := range manifest.SalesFiles {
			data, err := r.object(ctx, objectKey(source.Prefix, file.Path), 1<<20)
			if err != nil {
				return fmt.Errorf("%s %s: %w", source.Key, file.Path, err)
			}
			if int64(len(data)) != file.Bytes || Hash(data) != file.SHA256 {
				return fmt.Errorf("artifact integrity mismatch: %s", file.Path)
			}
			rows, err := ParseRows(data, source.Key, file.Branch, file.Rows)
			if err != nil {
				return fmt.Errorf("parse %s: %w", file.Path, err)
			}
			result, err := ImportBatch(ctx, conn, target, file, branches[file.Branch], products, rows)
			if err != nil {
				return fmt.Errorf("import %s: %w", file.Path, err)
			}
			importedRows += int64(result.Inserted + result.Duplicates)
			if (i+1)%100 == 0 || i+1 == len(manifest.SalesFiles) {
				fmt.Printf("source=%s file=%d/%d inserted=%d duplicate=%d elapsed=%s\n", source.Key, i+1, len(manifest.SalesFiles), result.Inserted, result.Duplicates, time.Since(started).Round(time.Second))
			}
		}
		if importedRows != manifest.Profile.Observations {
			return fmt.Errorf("imported row total mismatch for %s: %d/%d", source.Key, importedRows, manifest.Profile.Observations)
		}
	}
	return nil
}

func LoadSourceConfigs() ([]SourceConfig, error) {
	var out []SourceConfig
	for _, spec := range []struct{ key, name, currency, prefixEnv, hashEnv string }{
		{"favorita", "Favorita Historical", "USD", "FAVORITA_S3_PREFIX", "FAVORITA_MANIFEST_SHA256"},
		{"m5", "M5 Historical", "USD", "M5_S3_PREFIX", "M5_MANIFEST_SHA256"},
		{"uci", "UCI Online Retail II", "GBP", "UCI_S3_PREFIX", "UCI_MANIFEST_SHA256"},
	} {
		out = append(out, SourceConfig{Key: spec.key, Name: spec.name, Currency: spec.currency, Prefix: os.Getenv(spec.prefixEnv), ManifestHash: os.Getenv(spec.hashEnv)})
	}
	return out, nil
}

func NewRunner(ctx context.Context) (*Runner, error) {
	region := os.Getenv("AWS_REGION")
	if region == "" {
		region = "ap-southeast-1"
	}
	cfg, err := config.LoadDefaultConfig(ctx, config.WithRegion(region))
	if err != nil {
		return nil, err
	}
	bucket := os.Getenv("RETAIL_S3_BUCKET")
	if bucket == "" {
		return nil, fmt.Errorf("RETAIL_S3_BUCKET is required")
	}
	actor := os.Getenv("RETAIL_ACTOR_SUBJECT")
	if actor == "" {
		actor = "c4081428-80d1-7097-526c-a623b94220e8"
	}
	return &Runner{S3: s3.NewFromConfig(cfg), Bucket: bucket, DBURL: os.Getenv("DATABASE_URL"), Actor: actor}, nil
}
