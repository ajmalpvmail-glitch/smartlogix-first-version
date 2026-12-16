# Scheduling wholesale deliveries

Use the existing SmartLogix installation and MySQL volume. Back up the database before upgrading. Keep the existing Compose project name and .env. From the project root run `docker compose up -d --build` then `docker compose ps`. The API applies migration 012 at startup. The default web address is http://localhost:18081 unless FRONTEND_PORT overrides it.

## Packing and booking responsibilities

For products with a SKU, the warehouse enters weight per packed unit, dimensions and packing days once. Omitted measurements stay pending. Preview estimates never treat missing values as zero cargo. The packing form asks only for missing values, which are saved to the catalog on sending. A zero-day packing time means same-day preparation.

Choose **Preview truck suggestion** to check the weight, volume and suggested truck size. **Send suggestion to customer** sends the plan without reserving any vehicles. The customer supplies distance for kilometre rates, approves packing and selects the actual truck, pickup time and freight. Verify the prefilled total against the packed shipment and correct any difference before loading.

## Try an order

1. As warehouse owner, add approved products with SKU, category, packaging unit, dimensions in cm, pack days, kg per unit, price and stock. Existing products without a packaging label use Unit. Use identical SKU, pack unit, dimensions, material and weight for equivalent stock across warehouses.
2. As a driver, set rates and load space under Drivers. Add valid vehicle dates, select suitable cargo materials and publish a shift covering pickup through expected delivery. Without saved shifts an online driver can receive scheduled offers. A saved shift can receive offers while offline. Removing availability leaves existing bookings intact. The existing database guarantees one planned reservation per driver per pickup day.
3. As customer, add planned products, choose transport, compare options, enter distance and recalculate. Enter an optional delivery deadline (IST) and submit. The warehouse accepts the goods offer then proposes the packing completion time, optional loading adjustment and optional warehouse pin. Coordinates use latitude, longitude.
4. With 120 km, 30 min loading and 30 min traffic allowance, a 10:00 deadline suggests 06:00 pickup. Planning uses 40 km/h if travel minutes are absent. Allow extra time when choosing pickup for longer routes. A missed deadline needs a revised target or earlier packing. Confirm packing, review the recommendation and approve freight to reserve vehicles before packing finishes.
5. For immediate pickup the warehouse must provide a pin. The driver goes online and shares GPS in Drivers. Choose nearby pickup within 15 minutes. Only fixes within 20 km and 60 seconds are considered. Distances are straight-line estimates. Keep the browser open on localhost or HTTPS.
6. Optional replacement retries the group at or below approved freight after rejection, withdrawal or expiry. It releases the previous group, including accepted slots. If no match remains, review and rebook. The service checks every ten seconds. In-app reminders cover 24 h, 2 h, 1 h and overdue pickups. Reconfirm from Deliveries.
7. Warehouse starts packing, marks packed, verifies actual weight and starts loading after all drivers accept. Use the existing delay flow to reschedule. Driver starts the trip and separately enables GPS in Deliveries. The assigned customer, driver and admin see the latest fix. Stop sharing or complete the trip to remove it. Stale trip fixes expire after five minutes. Optional Azure Maps snapshots require AZURE_MAPS_KEY and incur map API usage only when requested. Manual town updates remain available.
8. Confirm delivery and view the existing invoice.

## Configuration and limits

LOAD_MARGIN_PERCENT defaults to 10 for both payload and volume. OFFER_TTL_SECONDS defaults to 120 for automatic replacement. Set them in .env and recreate the backend to change them. Rating classes are examples. Confirm actual fit, stacking, vehicle documentation and legal loading limits before loading. Vehicle document dates are self-reported. Older vehicles missing clearance records remain eligible until their dates are entered. GPS depends on browser permission and foreground operation. No live traffic prediction is implied.

Run `npm ci`, `npm run build` and `npm test` with Node 22. The integration workflow uses a disposable MySQL database. Never run integration fixtures on production data.
