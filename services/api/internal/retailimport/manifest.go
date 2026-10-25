// Package retailimport implements the private, operator-run historical importer.
package retailimport

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type Artifact struct {
	Path   string `json:"path"`
	Bytes  int64  `json:"bytes"`
	SHA256 string `json:"sha256"`
	Rows   int    `json:"rows"`
	Branch string `json:"source_branch"`
}
type Manifest struct {
	Format     int        `json:"format_version"`
	Adapter    string     `json:"adapter_version"`
	Source     string     `json:"source_key"`
	Artifacts  []Artifact `json:"artifacts"`
	SalesFiles []Artifact `json:"sales_files"`
	Profile    struct {
		Observations int64    `json:"daily_observations"`
		Products     int      `json:"products"`
		Branches     []string `json:"source_branches"`
	} `json:"profile"`
}
type Row struct {
	SourceID, SKU, Date string
	Quantity            int64
}

var digestPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)
var integerPattern = regexp.MustCompile(`^(0|[1-9][0-9]*)$`)

func Hash(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func LoadManifest(data []byte, expectedHash, source string) (Manifest, error) {
	var m Manifest
	if len(data) > 32<<20 || !digestPattern.MatchString(expectedHash) || Hash(data) != expectedHash || !utf8.Valid(data) {
		return m, fmt.Errorf("manifest bytes/hash mismatch")
	}
	if err := json.Unmarshal(data, &m); err != nil {
		return m, err
	}
	if m.Format != 1 || m.Adapter != "3" || m.Source != source || (source != "uci" && source != "m5" && source != "favorita") {
		return m, fmt.Errorf("unsupported source/manifest version")
	}
	if m.Profile.Observations < 1 || m.Profile.Products < 1 || len(m.Profile.Branches) < 1 {
		return m, fmt.Errorf("missing manifest totals")
	}
	artifacts := map[string]Artifact{}
	branches := map[string]bool{}
	for _, branch := range m.Profile.Branches {
		if branch == "" || strings.ContainsAny(branch, "/\\:") || branches[branch] {
			return m, fmt.Errorf("invalid source branch")
		}
		branches[branch] = true
	}
	for _, a := range m.Artifacts {
		if a.Path == "" || path.Clean(a.Path) != a.Path || strings.HasPrefix(a.Path, "/") || strings.ContainsAny(a.Path, "\\:") || a.Path == ".." || strings.HasPrefix(a.Path, "../") || a.Bytes < 1 || !digestPattern.MatchString(a.SHA256) {
			return m, fmt.Errorf("invalid artifact")
		}
		if _, ok := artifacts[a.Path]; ok {
			return m, fmt.Errorf("duplicate artifact")
		}
		artifacts[a.Path] = a
	}
	catalog, ok := artifacts["catalog.csv"]
	if !ok || catalog.Bytes > 16<<20 {
		return m, fmt.Errorf("missing/big catalog")
	}
	var total int64
	seen := map[string]bool{}
	usedBranches := map[string]bool{}
	for _, a := range m.SalesFiles {
		artifact, ok := artifacts[a.Path]
		if !ok || artifact.Bytes != a.Bytes || artifact.SHA256 != a.SHA256 || a.Rows < 1 || a.Rows > 10000 || a.Bytes > 1<<20 || !branches[a.Branch] || seen[a.Path] || !strings.HasPrefix(a.Path, "sales/"+a.Branch+"/") || !strings.HasSuffix(a.Path, ".csv") {
			return m, fmt.Errorf("invalid/unbound sales file: %s", a.Path)
		}
		seen[a.Path] = true
		usedBranches[a.Branch] = true
		total += int64(a.Rows)
	}
	for p := range artifacts {
		if strings.HasPrefix(p, "sales/") && !seen[p] {
			return m, fmt.Errorf("unlisted sales artifact")
		}
	}
	if total != m.Profile.Observations || len(usedBranches) != len(branches) {
		return m, fmt.Errorf("manifest totals do not reconcile")
	}
	return m, nil
}

func ParseRows(data []byte, source, branch string, count int) ([]Row, error) {
	if len(data) > 1<<20 || !utf8.Valid(data) || count < 1 || count > 10000 {
		return nil, fmt.Errorf("invalid sales file bounds")
	}
	reader := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf})))
	reader.FieldsPerRecord = 4
	header, err := reader.Read()
	if err != nil || strings.Join(header, ",") != "source_id,sku,date,quantity_milli" {
		return nil, fmt.Errorf("invalid sales columns")
	}
	rows := make([]Row, 0, count)
	seen := map[string]bool{}
	today := time.Now().UTC().Format("2006-01-02")
	for {
		fields, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		day, err := time.Parse("2006-01-02", fields[2])
		if err != nil || day.Format("2006-01-02") != fields[2] || fields[2] > today {
			return nil, fmt.Errorf("invalid observation date")
		}
		q, err := strconv.ParseInt(fields[3], 10, 64)
		if err != nil || !integerPattern.MatchString(fields[3]) || q < 0 || q > 1000000000000 {
			return nil, fmt.Errorf("quantity must be exact integer thousandths")
		}
		if fields[1] == "" || utf8.RuneCountInString(fields[1]) > 80 {
			return nil, fmt.Errorf("invalid SKU")
		}
		var key bytes.Buffer
		encoder := json.NewEncoder(&key)
		encoder.SetEscapeHTML(false)
		if err := encoder.Encode([]string{source, branch, fields[1], fields[2]}); err != nil {
			return nil, err
		}
		expected := source + ":v1:" + Hash(bytes.TrimSuffix(key.Bytes(), []byte{'\n'}))
		if fields[0] != expected || seen[fields[0]] {
			return nil, fmt.Errorf("source identity mismatch/duplicate")
		}
		seen[fields[0]] = true
		rows = append(rows, Row{fields[0], fields[1], fields[2], q})
		if len(rows) > count {
			return nil, fmt.Errorf("sales row count exceeds manifest")
		}
	}
	if len(rows) != count {
		return nil, fmt.Errorf("sales row count mismatch")
	}
	return rows, nil
}
