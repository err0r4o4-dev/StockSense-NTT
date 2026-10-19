-- name: GetMembership :one
SELECT role, branch_ids::text[] FROM memberships WHERE organization_id = $1 AND subject = $2;

-- name: ListOrganizations :many
SELECT o.id, o.name, o.currency, m.role FROM organizations o
JOIN memberships m ON m.organization_id=o.id
WHERE m.subject=$1 ORDER BY o.name LIMIT 500;
