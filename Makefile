.PHONY: up down logs test infra-test infra-synth

up:
	docker compose up --build

down:
	docker compose down

logs:
	docker compose logs --follow

test:
	cd services/api && go test ./...
	npm test --workspace @stocksense/infra

infra-test:
	npm test --workspace @stocksense/infra

infra-synth:
	npm run synth --workspace @stocksense/infra
