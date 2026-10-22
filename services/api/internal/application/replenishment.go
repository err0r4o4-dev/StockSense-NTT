package application

import (
	"encoding/json"
	"net/http"
	"sort"

	"github.com/go-chi/chi/v5"
)

const replenishmentTaskQuery = `SELECT t.*,s.name AS source_name,d.name AS destination_name,
 (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.product_id),'[]'::jsonb)
  FROM replenishment_items i WHERE i.organization_id=t.organization_id AND i.replenishment_id=t.id) AS items
 FROM replenishment_tasks t
 JOIN locations s ON s.organization_id=t.organization_id AND s.id=t.source_location_id
 JOIN locations d ON d.organization_id=t.organization_id AND d.id=t.destination_location_id`

func (api *API) replenishmentRoutes(router chi.Router) {
	api.route(router, http.MethodGet, "/replenishments", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		limit, offset := bounds(request)
		return session.list(replenishmentTaskQuery+`
 WHERE t.organization_id=$1
 AND (cardinality($2::uuid[])=0 OR (s.branch_id=ANY($2::uuid[]) AND d.branch_id=ANY($2::uuid[])))
 ORDER BY t.created_at DESC,t.id LIMIT $3 OFFSET $4`, session.org, session.branches, limit, offset)
	})
	api.route(router, http.MethodPost, "/replenishments", "stock", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Source      string `json:"source_location_id"`
			Destination string `json:"destination_location_id"`
			Items       []item `json:"items"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := session.replenishmentLocations(input.Source, input.Destination); err != nil {
			return nil, err
		}
		if err := validateItems(input.Items); err != nil {
			return nil, err
		}
		sort.Slice(input.Items, func(first, second int) bool { return input.Items[first].Product < input.Items[second].Product })
		for _, line := range input.Items {
			if err := metadataActiveProduct(session, line.Product); err != nil {
				return nil, err
			}
		}
		var id string
		err := session.tx.QueryRow(session.ctx, `INSERT INTO replenishment_tasks
 (organization_id,source_location_id,destination_location_id,actor) VALUES($1,$2,$3,$4) RETURNING id`,
			session.org, input.Source, input.Destination, session.actor).Scan(&id)
		if err != nil {
			return nil, err
		}
		for _, line := range input.Items {
			command, err := session.tx.Exec(session.ctx, `UPDATE inventory_balances
 SET reserved_milli=reserved_milli+$4,updated_at=now()
 WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND on_hand_milli-reserved_milli>=$4`,
				session.org, input.Source, line.Product, line.Quantity)
			if err != nil {
				return nil, err
			}
			if command.RowsAffected() != 1 {
				return nil, conflict("Insufficient available source stock for replenishment.")
			}
			_, err = session.tx.Exec(session.ctx, `INSERT INTO replenishment_items
 (organization_id,replenishment_id,product_id,quantity_milli) VALUES($1,$2,$3,$4)`,
				session.org, id, line.Product, line.Quantity)
			if err != nil {
				return nil, err
			}
		}
		return session.replenishmentObject(id)
	})
	for _, action := range []string{"confirm", "cancel"} {
		api.route(router, http.MethodPost, "/replenishments/{id}/"+action, "stock", func(session *session, request *http.Request, data []byte) (any, error) {
			return session.replenishmentAction(chi.URLParam(request, "id"), action, data)
		})
	}
}

func (session *session) replenishmentLocations(source, destination string) error {
	if err := ids(source, destination); err != nil {
		return err
	}
	var sourceBranch, sourceKind, destinationBranch, destinationKind string
	err := session.tx.QueryRow(session.ctx, `SELECT s.branch_id,s.kind,d.branch_id,d.kind
 FROM locations s JOIN locations d ON d.organization_id=s.organization_id
 WHERE s.organization_id=$1 AND s.id=$2 AND d.id=$3 FOR SHARE OF s,d`,
		session.org, source, destination).Scan(&sourceBranch, &sourceKind, &destinationBranch, &destinationKind)
	if err != nil {
		return err
	}
	if err := session.branch(sourceBranch); err != nil {
		return err
	}
	if err := session.branch(destinationBranch); err != nil {
		return err
	}
	if source == destination {
		return invalid("Replenishment source and destination must differ.")
	}
	if sourceBranch != destinationBranch || (sourceKind != "backroom" && sourceKind != "warehouse") || destinationKind != "shelf" {
		return invalid("Replenishment must move from a backroom or warehouse to a shelf in the same branch.")
	}
	return nil
}

func (session *session) replenishmentObject(id string) (json.RawMessage, error) {
	return session.object(replenishmentTaskQuery+" WHERE t.organization_id=$1 AND t.id=$2", session.org, id)
}

func (session *session) replenishmentAction(id, action string, data []byte) (any, error) {
	if err := ids(id); err != nil {
		return nil, err
	}
	var status, source, destination string
	err := session.tx.QueryRow(session.ctx, `SELECT status,source_location_id,destination_location_id
 FROM replenishment_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE`, session.org, id).Scan(&status, &source, &destination)
	if err != nil {
		return nil, err
	}
	if err := session.replenishmentLocations(source, destination); err != nil {
		return nil, err
	}
	var input struct{}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if status != "reserved" {
		return nil, conflict("Only reserved replenishments can be confirmed or cancelled.")
	}
	rows, err := session.tx.Query(session.ctx, `SELECT product_id,quantity_milli FROM replenishment_items
 WHERE organization_id=$1 AND replenishment_id=$2 ORDER BY product_id`, session.org, id)
	if err != nil {
		return nil, err
	}
	lines := []item{}
	for rows.Next() {
		var line item
		if err = rows.Scan(&line.Product, &line.Quantity); err != nil {
			rows.Close()
			return nil, err
		}
		lines = append(lines, line)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	if len(lines) == 0 {
		return nil, conflict("Replenishment contains no products.")
	}
	for _, line := range lines {
		command, err := session.tx.Exec(session.ctx, `UPDATE inventory_balances
 SET reserved_milli=reserved_milli-$4,updated_at=now()
 WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND reserved_milli>=$4`,
			session.org, source, line.Product, line.Quantity)
		if err != nil {
			return nil, err
		}
		if command.RowsAffected() != 1 {
			return nil, conflict("Replenishment reservation is no longer valid.")
		}
		if action == "confirm" {
			if err = session.move(source, line.Product, -line.Quantity, "Shelf replenishment confirmed (source)", id); err != nil {
				return nil, err
			}
			if err = session.move(destination, line.Product, line.Quantity, "Shelf replenishment confirmed (shelf)", id); err != nil {
				return nil, err
			}
		}
	}
	next := "cancelled"
	if action == "confirm" {
		next = "confirmed"
	}
	_, err = session.tx.Exec(session.ctx, `UPDATE replenishment_tasks SET status=$3,
 confirmed_at=CASE WHEN $3='confirmed' THEN now() END,
 cancelled_at=CASE WHEN $3='cancelled' THEN now() END
 WHERE organization_id=$1 AND id=$2`, session.org, id, next)
	if err != nil {
		return nil, err
	}
	return session.replenishmentObject(id)
}
