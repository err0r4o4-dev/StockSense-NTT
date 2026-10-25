package retailimport

import (
	"crypto/sha256"
	"fmt"
	"strings"
	"testing"
)

func TestRealPreparedRowIdentityAndExactQuantity(t *testing.T) {
	body := []byte("source_id,sku,date,quantity_milli\nfavorita:v1:6ac04ee782ef88ed392b57c87d0a39dd98cc30eecb4550e80e9cca583f83cb96,1001305,2013-01-02,2000\n")
	rows, err := ParseRows(body, "favorita", "1", 1)
	if err != nil || len(rows) != 1 || rows[0].Quantity != 2000 || rows[0].SKU != "1001305" {
		t.Fatalf("exact real row: %+v %v", rows, err)
	}
	for _, mutate := range []struct{ name, old, new string }{
		{"changed quantity precision", "2000", "2.5"}, {"negative quantity", "2000", "-1"},
		{"overflow quantity", "2000", "1000000000001"}, {"changed source id", "6ac04e", "6ac04f"},
		{"future date", "2013-01-02", "2099-01-02"}, {"unknown field", "quantity_milli", "quantity"},
	} {
		t.Run(mutate.name, func(t *testing.T) {
			if _, err := ParseRows([]byte(strings.Replace(string(body), mutate.old, mutate.new, 1)), "favorita", "1", 1); err == nil {
				t.Fatal("invalid observation accepted")
			}
		})
	}
	if _, err := ParseRows(body, "favorita", "2", 1); err == nil {
		t.Fatal("cross-branch identity accepted")
	}
	if _, err := ParseRows(body, "m5", "1", 1); err == nil {
		t.Fatal("cross-source identity accepted")
	}
	if _, err := ParseRows(body, "favorita", "1", 2); err == nil {
		t.Fatal("row-count mismatch accepted")
	}
}

func TestManifestRejectsChangedHashAndUnsafeOrUnreconciledFiles(t *testing.T) {
	valid := `{"format_version":1,"adapter_version":"3","source_key":"uci","profile":{"daily_observations":1,"products":1,"source_branches":["online-channel"]},"artifacts":[{"path":"catalog.csv","bytes":10,"sha256":"` + strings.Repeat("a", 64) + `"},{"path":"sales/online-channel/sales-00001.csv","bytes":100,"sha256":"` + strings.Repeat("b", 64) + `"}],"sales_files":[{"path":"sales/online-channel/sales-00001.csv","bytes":100,"sha256":"` + strings.Repeat("b", 64) + `","rows":1,"source_branch":"online-channel"}]}`
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(valid)))
	m, err := LoadManifest([]byte(valid), digest, "uci")
	if err != nil || len(m.SalesFiles) != 1 {
		t.Fatalf("valid manifest: %v", err)
	}
	if _, err := LoadManifest([]byte(valid), strings.Repeat("0", 64), "uci"); err == nil {
		t.Fatal("changed manifest accepted")
	}
	for _, mutant := range []string{
		strings.ReplaceAll(valid, "sales/online-channel/sales-00001.csv", "../sales.csv"),
		strings.Replace(valid, `"daily_observations":1`, `"daily_observations":2`, 1),
		strings.Replace(valid, `"source_branch":"online-channel"`, `"source_branch":"foreign"`, 1),
		strings.Replace(valid, `"rows":1`, `"rows":10001`, 1),
		strings.Replace(valid, `"bytes":100`, `"bytes":101`, 1),
	} {
		if _, err := LoadManifest([]byte(mutant), fmt.Sprintf("%x", sha256.Sum256([]byte(mutant))), "uci"); err == nil {
			t.Fatal("unsafe/unreconciled manifest accepted")
		}
	}
}
