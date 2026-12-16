# REST API

All application routes start with /api. Send JSON and retain the HttpOnly session cookie. The web client sends X-Tab-Id (a random UUID) with every request. Each tab uses its own HttpOnly cookie. Reload preserves the tab ID. Clients without the header use the session cookie. Password changes invalidate all sessions for the account. Successful responses contain a data field and errors contain an error string. POST returns 201. Reads, updates and deletions return 200. Errors include 400 for invalid input, 401 for missing or revoked sessions, 403 for denied access, 404 for missing resources, 409 for conflicts and 429 for rate limits.

| Methods and path | Purpose and input |
| --- | --- |
| POST /auth/register | name, email, password, role and company for warehouse_owner, fleet_owner or customer. For driver supply driver with phone, photo, location, vehicle, plate and capacity instead of company |
| POST /auth/login, POST /auth/logout | Email and password for login. Logout invalidates only the current session |
| PATCH /auth/password | current, password. Revokes all sessions |
| GET, PATCH /me | Current identity or name change |
| GET, POST /companies/members | Company roster or new member with name, email, password and permitted role. Fleet drivers need the driver object |
| GET /dashboard, GET /admin/summary | Scoped counts and platform metrics respectively |
| GET, POST /warehouses | List or create with name, location, photo and optional details |
| PATCH, DELETE /warehouses/:id | Replace warehouse fields or archive |
| GET, POST /categories | Read categories or add a name as admin |
| GET, POST /products | List or create with warehouse_id, category_id, name, price, minimum, available and photo |
| PATCH, DELETE /products/:id | Replace category_id, name, price, minimum and photo or archive |
| GET, POST /inventory/:id | Product movement log or signed integer delta |
| GET, POST /orders | Orders with line items and offers or submit items containing product_id and quantity. Optional total and message |
| PATCH /orders/:id | Send total and optional message or a status change |
| GET /drivers | Optional pickup, destination, weight, vehicle, product and distance parameters |
| PATCH /drivers/me | Optional boolean online and optional rates array containing product and price. Optional bio, destinations, per_km, per_kg and minimum. Empty array removes product rates. Null clears numeric rates |
| POST /transport | driver_id, pickup, destination, cargo, weight and agreed |
| GET /trips, PATCH /trips/:id | Scoped delivery history or change status |
| POST /reviews | trip_id, stars from 1 through 5 and optional feedback |
| GET, POST /complaints | Customer records or new message |
| GET /admin/:table, PATCH /admin/:table/:id | users, companies, warehouses, products, categories, complaints or reviews. Send status for changes. Driver approvals use users |

Warehouse and product lists support q, page and limit (default 24, maximum 100). Products also accept category and sort=price. Use integer quantities, positive INR amounts with up to two decimals and base64 image data URLs.

Orders progress from PENDING through optional NEGOTIATING, then ACCEPTED, PROCESSING, READY_FOR_PICKUP and COMPLETED. Warehouse owners and admins can cancel before completion. Transport moves from REQUESTED to REJECTED or ACCEPTED, then STARTED and COMPLETED. Admin cancellation is limited to requested and accepted trips. Started and completed timestamps are Unix milliseconds.

Moderation uses APPROVED, REJECTED and SUSPENDED. Complaints use OPEN and RESOLVED. Status changes via admin endpoints are recorded in audit_logs.

## Checkout and booking additions

- POST and PATCH /products accept unit_kg (positive, up to two decimals, null clears) and tiers (ordered pairs of units and price, empty array clears). GET /products returns both. Quantities select an all-units price. Existing order items retain the quoted price.
- POST /orders accepts listed_total for stale-price checks and checkout with method SELF_PICKUP or TRANSPORT, contact, phone, optional legacy required_date (YYYY-MM-DD in India), destination, address and fallback weight in kg. Old clients omitting checkout create pickup orders. PATCH /orders/:id accepts method SELF_PICKUP for an eligible transport order without an active trip.
- GET /orders includes checkout, events and the latest linked booking. GET /trips includes linked order and cargo details for authorized participants. POST /transport accepts order_id, driver_id, pickup_date and agreed. The API derives route, items and weight from the order. The previous standalone transport payload is still accepted. Customers may cancel their pending requests via PATCH /trips/:id. Linked trips require READY_FOR_PICKUP before STARTED. The order moves through IN_TRANSIT to COMPLETED.
- GET /notifications returns the current user's 60 most recent notices. PATCH /notifications marks that user's notices read. No external messaging is sent.

## Shipment planning under /api

- POST /products requires unit_kg and spec containing sku, length_cm, width_cm, height_cm, pack_days and material. PATCH /drivers/space accepts the three dimensions and materials array. Material codes are GENERAL, FOOD, BUILDING, LONG, FRAGILE and CHILLED.
- POST /procurement/preview accepts items with product_id and quantity, autosource, destination and distances keyed by warehouse ID in km. POST /procurement adds checkout, mode PARTIAL or COMBINED and signature. For each site in response order, supply an array of tuples [product_id, quantity, price, unit_kg, length_cm, width_cm, height_cm]. Recalculate on conflict.
- GET /orders includes plan, revision, proposal and slots. PATCH /orders/:id/packing accepts revision and action. PROPOSE uses ready_at (YYYY-MM-DDTHH:mm IST), pack_days, loading minutes, packing kg, minimum_capacity kg and optional quantities, fare, distance and message. CONFIRM accepts the packing proposal without booking transport. After approval VEHICLES takes customer-selected day (YYYY-MM-DD), time (HH:mm IST) and optional departure (YYYY-MM-DDTHH:mm IST). BOOK requires the same schedule and vehicle set to the selected offer key. Warehouse readiness determines the earliest pickup independently of any legacy checkout deadline. It stays in ready_at and the customer schedule is stored in proposal.pickup and proposal.departure. A changed rate or unavailable vehicle causes a conflict. Refresh with VEHICLES before retrying. Self pickup uses CONFIRM without vehicle fields. CHANGES and DELAY require a message. START, READY, VERIFY (actual_kg and optional photo), LOAD and COLLECT progress the shipment. CANCEL releases eligible reservations. GET /orders/:id/photo retrieves authorized evidence.
- GET /live returns feature availability and optional SignalR credentials. POST /distance accepts origin and destination. POST /trips/:id/location accepts town from the assigned driver during transit. GET /trips includes the latest report during transit.
- POST /internal/reminders requires a configured timer bearer secret.
