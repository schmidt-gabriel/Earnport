.PHONY: up down logs rebuild backend frontend test bundle admin

## Docker (local stack)
up:            ## start backend + frontend
	docker compose up --build -d

down:          ## stop the stack
	docker compose down

logs:
	docker compose logs -f

rebuild:
	docker compose build --no-cache

## Local development (without Docker)
backend:       ## run PocketBase locally on :8090
	cd backend && go run . serve --http=127.0.0.1:8090

frontend:      ## run Vite locally on :5173
	cd frontend && npm install && npm run dev

test:          ## backend and frontend tests
	cd backend && go test ./...
	cd frontend && npm test

bundle:        ## write the pending rules the backend runs (backend/internal/pending)
	cd frontend && npm install && npm run bundle:pending

admin:         ## create the owner user (usage: make admin EMAIL=.. PASS=..)
	cd backend && go run . superuser create $(EMAIL) $(PASS)
