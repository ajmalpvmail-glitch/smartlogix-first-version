# Development record

The project directory was empty at inspection. It had no application files, local Git metadata, package manifests or database schema. Git detected a repository above the project. Changes are confined to this directory. Inspect `git rev-parse --show-toplevel` before staging files.

Run `npm ci` first. Use `npm run migrate` after a schema change, then `npm run seed`, `npm start` and `npm run dev` as described in the README. Tests create their own fixtures.

| Phase | Main files added or changed | Verification |
| --- | --- | --- |
| Identity and company access | package.json, package-lock.json, .gitignore, .env.example, backend/{app,server,db,migration,migrate,middleware,validation}.js, migrations/001_identity.sql, controllers/auth.js, services/auth.js, tests/helpers.js | node --test tests/auth.test.js covers registration, approvals, session invalidation, password changes and role restrictions |
| Listings and inventory | backend/migrations/002_market.sql, controllers/market.js, services/inventory.js | node --test tests/market.test.js checks listing access, cross-company isolation and adjustments |
| Orders | backend/migrations/003_orders.sql, controllers/orders.js, services/orders.js | node --test tests/orders.test.js checks concurrent requests, counteroffers, release and completion |
| Drivers | backend/migrations/004_rates.sql, controllers/drivers.js, services/drivers.js | node --test tests/drivers.test.js checks filters, online status, approval and optional rates |
| Delivery history | backend/migrations/005_trips.sql, controllers/trips.js, services/drivers.js | node --test tests/trips.test.js checks trip transitions, duration, ownership and review uniqueness |
| Administration and summaries | backend/migrations/006_admin.sql, backend/seed.js, controllers/admin.js, controllers/dashboard.js | node --test tests/admin.test.js tests/dashboard.test.js covers moderation and scoped counts |
| Client | frontend/index.html, vite.config.js, public/dock.svg, src/{main,App,Auth,ui,Management,Market,Transport}.jsx, src/style.css | node --test tests/ui.test.js checks registration, minimum quantities, driver contact and seven role menus. npm run build bundles the client |
| MySQL integration | backend/db.js and tests/mysql.test.js | Use the isolated test instructions in README.md. MySQL 8.0 passed concurrent stock reservation and migration replay |
| Local containers | .dockerignore, backend/Dockerfile, frontend/Dockerfile, frontend/nginx.conf, docker-compose.yml | docker compose config --quiet and docker compose build validate configuration and images |

Paths under controllers, services and migrations are relative to backend. The Express route adapter in backend/app.js registers each module and wraps API handlers in transactions. Monetary amounts are stored as DECIMAL. Each user has one role and at most one company. The driver table models one registered vehicle per driver. Stock reservation quantities are the order items of nonterminal orders. Completed trips provide history without a duplicate history table.

The regular test suite uses SQLite for speed and jsdom for component checks. The MySQL test is separate because SQLite serializes writers and cannot verify InnoDB locking. Browser layout and real phone dialing require device testing.

## Verification

Twelve default tests passed. The separately enabled MySQL test also passed. Vite built the frontend. Docker Compose started the three services locally on host port 18081. The smoke run seeded the admin, fetched /dashboard (HTTP 200), checked /health and /ready, signed in and requested the protected summary. The test stack and its disposable volume were removed. Port 8080 was already occupied, so FRONTEND_PORT defaults to 18081.
