# SmartLogix

A B2B warehouse and transport marketplace. React, Vite, React Router and Axios provide the client. Express, JWT cookies and MySQL form a modular Node application. One npm lockfile covers both applications.

## Local development

Use Node 24, npm and MySQL 8.0 or newer. Run commands from the project root. In PowerShell, use `npm.cmd` if execution policy blocks npm.ps1.

1. Run `npm ci` and `Copy-Item .env.example .env` on Windows or `cp .env.example .env` on macOS/Linux.
2. Generate a secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`. Set JWT_SECRET, ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 10 characters. Keep .env private.
3. Supply an empty MySQL database and application user with schema and data privileges on that database. Fill in DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. For a quick single-process development session, set DB_ENGINE=sqlite and keep SQLITE_FILE=logitrack.sqlite. SQLite uses Node's built-in adapter and is excluded in production.
4. Run the following commands in order.

```sh
npm run migrate
npm run seed
npm start
```

5. Start `npm run dev` in a second terminal. Open [LogiTrack](http://localhost:5173). Vite forwards API requests to port 3000. If you change PORT, update frontend/vite.config.js accordingly.
6. Sign in with the seeded administrator. Seeding creates only that account and four categories. It never overwrites a password or invents deliveries, users, ratings or listings. Remove bootstrap credentials from your environment after use.

### Local Docker Compose

Docker Compose v2 uses MySQL 8.0 and a named volume. Set DB_PASSWORD, MYSQL_ROOT_PASSWORD and JWT_SECRET in .env to distinct random values. Use the default database and user names or override them before first startup. Compose supplies the internal host, local authentication and port. Changing an environment password later does not rotate an existing MySQL volume's credentials.

```sh
docker compose config --quiet
docker compose up --build -d --wait
```

Migrations run at API startup. To seed once, export ADMIN_EMAIL and ADMIN_PASSWORD in the current shell. PowerShell 7 can prompt privately.

```powershell
$env:ADMIN_EMAIL = Read-Host 'Admin email'
$env:ADMIN_PASSWORD = Read-Host 'Admin password' -MaskInput
docker compose exec -T -e ADMIN_EMAIL -e ADMIN_PASSWORD backend node backend/seed.js
Remove-Item Env:ADMIN_PASSWORD
```

Open [the containerized app](http://127.0.0.1:18081). Change FRONTEND_PORT if 18081 is occupied. Nginx handles SPA navigation and forwards API and health requests. Run `docker compose logs backend` to diagnose startup and `docker compose down` to stop services while retaining data. No cloud resources or deployment pipeline are required.

## Using the marketplace

| Role | Access |
| --- | --- |
| Platform admin | Approve companies and drivers, moderate users, warehouses, listings, categories and reviews, resolve complaints, inspect orders and deliveries, cancel eligible transactions |
| Warehouse owner | Manage warehouses, products, staff, stock, offers and fulfillment |
| Warehouse staff | Read company listings, adjust stock, view movements and advance accepted orders |
| Business customer | Browse approved listings, negotiate bulk purchases, find drivers, request transport, rate completed deliveries and report problems |
| Fleet owner | Add managers and drivers, view fleet profiles and trips |
| Fleet manager | View company team, drivers and deliveries |
| Driver | Edit optional rates and profile, toggle availability, accept or reject requests, start and finish trips |

Register a customer, warehouse owner or fleet owner with a company. Admin approval under Companies activates the original applicant. Owners add team accounts under Company team. Staff should change their initial password under Profile. Independent drivers and fleet drivers require separate approval under Driver applications. The admin can suspend an account even after sign-in.

Upload a PNG, JPEG or WebP up to 510 KB. Images are stored as bounded data URLs in MySQL for this version. Warehouse edits require another review. Choose a seeded category or add one in the admin dashboard. Stock adjustments are signed deltas. Low stock means available units are at or below the order minimum.

A bulk request combines up to 50 different products from one warehouse. The server locks products in ID order and reserves quantities on submission. Offers are totals in INR for the entire request. The other side may counter or accept. Reservations remain until cancellation or completion. Rejection uses CANCELLED and returns stock. There is no timed expiry. Customers can cancel open negotiations. The warehouse handles processing, pickup and completion.

Driver search uses case-insensitive city and vehicle matches, optional comma-separated destinations and capacity in kg. A blank destination list allows all destinations. Enter the distance manually. Product rates override the general kilometre rate. The estimate adds the weight charge and applies the minimum trip charge as a floor. Missing required inputs or a missing rate card suppress the estimate. Contact the driver by phone and enter the agreed amount separately. Only recorded completed trips count toward history. One review is allowed per completed trip. Hiding a review removes it from public averages.

## API and tests

See [API conventions and workflows](docs/API.md) and [implementation phases](docs/DEVELOPMENT.md).

- `GET /health` returns liveness. `GET /ready` queries the users table and returns 503 if unavailable.
- `npm test` runs Node unit tests, Express requests against isolated in-memory databases and React component tests in jsdom. The live MySQL case is opt-in.
- To run the MySQL test, prepare a **fresh disposable** schema named logitrack_test. Supply its DB_* settings in the shell or a separate ignored .env.test file with RUN_MYSQL=yes and DB_NAME=logitrack_test. Run `node --env-file=.env.test --test tests/mysql.test.js`. This migrates the schema twice and writes test fixtures. Use a new schema per run.
- `npm run build` writes the React bundle to frontend/dist. The backend runs directly with Node.

## Handoff

Use verified MySQL TLS for remote databases, HTTPS with secure cookies and independently managed secrets. DB_LOCAL_AUTH is only for trusted local development on localhost, 127.0.0.1 or the Compose service mysql. It allows MySQL public key retrieval on that connection and is ignored in production. Run migrations once before scaling API processes. Keep the client and API on the same origin. The current implementation uses process-local login throttling, embedded image storage and client-side pagination on administrative history screens. Review these choices for larger deployments. Infrastructure, CI/CD and production rollout remain with DevOps.

## Separate browser tabs

Open a fresh tab for each account on the same localhost URL. Reload keeps the current session. Sign out ends that login only. Changing the password signs the account out everywhere. The tab keeps a random ID in sessionStorage and the signed session stays in an HttpOnly cookie. Existing sessions require a fresh login after this upgrade.

With Chrome installed, run `npm run build` and then `node --test tests/tabs.browser.js` for an isolated two-tab test.

### Optional demo data

With the local Compose app running on port 18081 and Chrome installed, run `node scripts/local-demo.js` from the project root. It adds a separate sample warehouse owner, three sample customers, three approved warehouses and twelve stocked products. Demo names and illustrations identify sample data. No deliveries or ratings are seeded. Keep the generated .env.demo private. Reuse it when rerunning so existing demo accounts can be verified. Reruns skip existing listings by name and preserve their stock. Use only with the local default database.

### Try multi-warehouse planning

After loading the sample catalog, use the local admin credentials in .env with `node --env-file=.env scripts/local-drivers.js` to add six example drivers. Then run `docker compose exec -T backend node backend/demo-planning.js` to add missing measurements, truck spaces and two additional demo cement listings. This leaves existing quantities and driver availability intact. Use separate fresh tabs for customer1, owner and driver1 with the generated .env.demo credentials.

## Procurement and dispatch

1. Register a product with a shared SKU, weight per selling unit, price, dimensions in cm, material and packing days. Set optional price breaks. Drivers enter usable loading dimensions and supported materials and switch online.
2. Choose 1,000 demo cement bags in Aluva. Enter a destination and choose Compare delivery options. Initial demo stock splits into 500, 200 and 300 bags. Each source applies its own prices. Add distances and recalculate freight. Select independent pickups or coordinate separate trucks on the same day after all sites verify packing. Combined pickup does not physically consolidate loads. The estimate assumes 300 km per travel day and omits unknown charges. Review the breakdown before submitting.
3. Checkout does not require a customer date. Each site receives its own order under a shared SL number and sets its packing completion time. Accept or negotiate goods, then propose quantities, packing kg, pickup time in IST, loading minutes and freight. The customer can request changes or confirm. For transport, open My orders and choose a pickup day and vehicle or leave Auto select enabled. Accept packing plan approves goods and allows packing to start. It sends no driver request. Under Book driver, the customer enters the pickup date and arrival time in IST and can set a departure after loading. Travel estimates use 300 km/day when distance is known. Only Approve freight & request pickup sends the advance request and reserves the selected drivers. A rejection releases the group and lets the customer choose again. Each driver must accept. Report delays before loading to release slots and reschedule.
4. Start packing, mark ready, then enter actual weight and an optional packing photo. Excess payload requires a replacement proposal. Start loading within the pickup window. Drivers start trips, optionally share their current town and complete delivery. The final truck closes the order. Print the invoice from Orders. Self pickup ends with warehouse collection confirmation.
5. Truck selection uses declared orientation, a per-product grid, mixed volume and proportional packing weight. It tries available drivers in different starting positions and prioritizes fewer trucks, then price. Warehouse staff must confirm physical fit. The estimate cannot guarantee an optimal arrangement or live traffic conditions.

### Optional integrations

Local polling, manual distances, printable invoices and the reminder worker operate with the cloud settings empty. The server checks upcoming pickups every ten seconds and sends one reminder per plan within an hour of pickup. Reported towns are manual updates. Continuous GPS tracking is outside this workflow.

- Set AZURE_MAPS_KEY for truck distances. SIGNALR_ENDPOINT and SIGNALR_KEY enable client refresh events. APPLICATIONINSIGHTS_CONNECTION_STRING enables server telemetry.
- SERVICE_BUS_CONNECTION and SERVICE_BUS_QUEUE publish order events. COMMUNICATION_CONNECTION and EMAIL_SENDER require ENABLE_NOTIFICATION_EMAIL=true to send email. BLOB_CONNECTION and BLOB_CONTAINER archive packing photos and completed invoice JSON. Use private storage. Delivery retries every five minutes up to eight attempts. Inspect event_outbox for exhausted jobs. Receivers should tolerate duplicates.
- To use the separate timer application, run `npm ci --prefix functions`. Supply SMARTLOGIX_API_ORIGIN over HTTPS to the function and the same random PACKING_TIMER_SECRET of at least 32 characters to both processes. Set PACKING_TIMER_MODE=function on the API once the timer is operational. The function calls the API every five minutes. No cloud resources are created by this repository.

Run `npm test` and `npm run build`, then `node --test tests/tabs.browser.js`. Run tests/packing.test.js with RUN_MYSQL=yes in its own fresh logitrack_test schema, separate from tests/mysql.test.js.

## Earlier orders without shipment plans

1. A warehouse owner sets a base price, minimum units, shipping weight in kg per selling unit and optional price breaks under Products. Each subsequent quantity must be higher and the price lower. The qualifying price applies to every unit of that product.
2. A customer selects quantities and reviews one warehouse per order. Enter a contact and phone number. For Find transport, enter the destination city and full delivery address. The API rounds the combined shipment up to a whole kilogram. If any weight is missing, enter the total manually. A price offer covers goods only.
3. The warehouse owner can accept, reject or counter. Once accepted, the buyer can select Book transport in My orders. Drivers match the pickup city, destination preferences and shipment capacity. Enter a route distance for optional estimates. The pickup city must match the driver's registered city. The final fare must be entered separately after contacting the driver. Demo numbers cannot be called.
4. The driver accepts or rejects under Deliveries. The customer can cancel an unanswered request, rebook after rejection or switch to self pickup before an active booking. The warehouse progresses to Processing and Ready for pickup. Self pickup ends with warehouse confirmation. For transport, the driver starts and completes the trip. This completes the order and consumes the reservation in one transaction.
5. My bookings links back to the order. Track order shows the event timeline. The bell lists recent in-app updates, refreshed every 20 seconds or on opening. Use the page refresh icon to fetch the latest actions. Print or save the invoice as PDF through the browser. It is pro forma until completion, with no tax computation or payment collection. Customer ratings are available on completed trips.
6. Legacy standalone bookings and pre-checkout orders remain accessible. Existing orders without checkout details retain their previous pickup workflow. Demo rates and weights are examples, not supplier quotes. Test the integration with npm run build and node --test tests/tabs.browser.js. For MySQL, use the disposable schema instructions above with tests/booking.test.js in a separate fresh schema.
