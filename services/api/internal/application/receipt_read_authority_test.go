package application

import (
	"context"
	"testing"
)

func TestReceiptReadsDenyBranchScopedMemberships(t *testing.T) {
	pool, _, request, create := setupReceiptTest(t)
	organization := create("/organizations", `{"name":"Receipt scope regression","currency":"THB"}`, nil)
	branch := create("/branches", `{"name":"Receipt branch","code":"RECEIPT"}`, &organization)
	paths := []string{
		"/receipts",
		"/receipts?limit=1&offset=1",
		"/receipts?document_type=purchase",
		"/receipts?document_type=transfer",
		"/receipts?document_id=" + branch,
		"/receipts?document_type=invalid&document_id=invalid",
	}
	for _, role := range []string{"organization_admin", "purchasing_manager", "branch_manager", "inventory_operator", "viewer"} {
		t.Run(role, func(t *testing.T) {
			_, err := pool.Exec(context.Background(), "UPDATE memberships SET role=$2,branch_ids=ARRAY[$3::uuid] WHERE organization_id=$1 AND subject='receipt-tester'", organization, role, branch)
			if err != nil {
				t.Fatal(err)
			}
			for _, path := range paths {
				status, result := request("GET", path, "", "", &organization)
				if status != 403 {
					t.Fatalf("restricted %s %s => %d %+v", role, path, status, result)
				}
				failure, ok := result["error"].(map[string]any)
				if !ok || failure["code"] != "forbidden" || result["items"] != nil {
					t.Fatalf("denial exposed receipt data: %+v", result)
				}
			}
			_, err = pool.Exec(context.Background(), "UPDATE memberships SET branch_ids='{}'::uuid[] WHERE organization_id=$1 AND subject='receipt-tester'", organization)
			if err != nil {
				t.Fatal(err)
			}
			status, result := request("GET", "/receipts?limit=1&offset=0", "", "", &organization)
			if status != 200 {
				t.Fatalf("unrestricted %s => %d %+v", role, status, result)
			}
		})
	}
}
