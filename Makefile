.PHONY: up up-obs down test migrate seed backup reconcile

up:
	docker compose up --build -d

up-obs:
	docker compose --profile observability up --build -d

down:
	docker compose --profile observability down

test:
	cd backend && npx tsc --noEmit && npm test && npm run test:integration
	cd frontend && npx next typegen && npx tsc --noEmit && npm run lint && npm test && npm run build

migrate:
	cd backend && npx prisma migrate deploy

seed:
	cd backend && npm run db:seed

backup:
	./infra/scripts/backup-db.sh

reconcile:
	cd backend && npx tsx --env-file=.env src/scripts/reconcile-ledger.ts
