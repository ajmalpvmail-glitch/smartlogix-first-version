import { kmBetween, shiftFits, serviceable } from "./schedule.js";
import { z } from "zod";
import { check, qty, id, str } from "../validation.js";
import { quote } from "./pricing.js";
import { recommend, distribute, round, usable, summarize, incomplete } from "./cargo.js";
import { matches, estimate, eligible } from "./drivers.js";
import { place } from "./orders.js";
export const india = (time = Date.now()) =>
  new Date(time + 19800000).toISOString().slice(0, 16);
export const dateAfter = (day, n) =>
  new Date(Date.parse(day + "T00:00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
export const amount = z.number().min(0).max(1000000).multipleOf(0.01);
export const lines = z
  .array(z.object({ product_id: id, quantity: qty }))
  .min(1)
  .max(50);
export const distances = z
  .record(z.string(), z.number().positive().max(50000))
  .default({});
const query =
  "SELECT p.id AS product_id,p.name,p.warehouse_id,p.price,p.available,p.minimum,w.name AS warehouse,w.location AS pickup,u.unit_kg,s.length_cm,s.width_cm,s.height_cm,s.material,s.pack_days,s.sku,COALESCE(pp.unit_type,'Unit') AS unit_type FROM products p LEFT JOIN product_packs pp ON pp.product_id=p.id LEFT JOIN product_units u ON u.product_id=p.id JOIN cargo_specs s ON s.product_id=p.id JOIN warehouses w ON p.warehouse_id=w.id JOIN companies c ON w.company_id=c.id JOIN categories k ON k.id=p.category_id WHERE p.status='APPROVED' AND w.status='APPROVED' AND c.status='APPROVED' AND k.status='APPROVED'";
export async function allocate(db, input, autosource) {
  const want = lines.parse(input);
  check(
    new Set(want.map((x) => x.product_id)).size === want.length,
    400,
    "Combine repeated products",
  );
  const available = new Map(),
    parts = new Map();
  for (const { product_id, quantity } of want) {
    const target = await db.one(query + " AND p.id=?", [product_id]);
    check(
      target,
      409,
      "This item needs dimensions and weight from its warehouse",
    );
    const options = autosource && !incomplete(target)
      ? await db.query(
          query +
            " AND s.sku=? AND COALESCE(pp.unit_type,'Unit')=? AND s.material=? AND u.unit_kg=? AND s.length_cm=? AND s.width_cm=? AND s.height_cm=? ORDER BY (p.id=?) DESC,p.price,p.id",
          [
            target.sku,
            target.unit_type,
            target.material,
            target.unit_kg,
            target.length_cm,
            target.width_cm,
            target.height_cm,
            product_id,
          ],
        )
      : [target];
    let left = quantity;
    for (const p of options) {
      const stock = available.get(p.product_id) ?? p.available;
      let n = Math.min(stock, left);
      if (n < p.minimum && !parts.has(p.product_id)) continue;
      if (n === 0) continue;
      if (left > n) {
        const candidates = options
          .slice(options.indexOf(p) + 1)
          .filter((x) => x.available >= x.minimum);
        const min = Math.min(...candidates.map((x) => x.minimum));
        if (left - n < min && left - min >= p.minimum) n = left - min;
      }
      available.set(p.product_id, stock - n);
      const prior = parts.get(p.product_id);
      parts.set(p.product_id, { ...p, quantity: (prior?.quantity || 0) + n });
      left -= n;
      if (!left) break;
    }
    check(
      left === 0,
      409,
      "Insufficient compatible stock or minimum quantity not met for " +
        target.name,
    );
  }
  const sites = new Map();
  for (const p of parts.values()) {
    const price = (await quote(db, { ...p, id: p.product_id }, p.quantity))
      .price;
    const tiers = await db.query(
      "SELECT units,price FROM price_tiers WHERE product_id=? ORDER BY units",
      [p.product_id],
    );
    const { warehouse, warehouse_id, pickup, available: stock, ...rest } = p;
    if (!sites.has(warehouse_id))
      sites.set(warehouse_id, { warehouse_id, warehouse, pickup, items: [] });
    sites
      .get(warehouse_id)
      .items.push({ ...rest, base_price: p.price, price, tiers });
  }
  return [...sites.values()].sort((a, b) => a.warehouse_id - b.warehouse_id);
}
export const goods = (items) =>
  items.reduce((sum, p) => sum + Math.round(p.price * 100) * p.quantity, 0) /
  100;
export async function fleet(
  db,
  {
    pickup,
    destination,
    day,
    distance,
    items,
    gross,
    minCapacity = 0,
    lock = false,
    exclude = [],
    all = false,
    start, end, point,
  },
) {
  const candidates = await db.query(
    "SELECT d.online,d.id,d.plate,d.vehicle,d.capacity,d.location,d.destinations,d.per_km,d.per_kg,d.minimum,u.name,s.length_cm,s.width_cm,s.height_cm,s.materials" +
      (start && !point ? eligible.replace(" AND d.online=1","") : eligible).replace(
        " WHERE",
        " JOIN load_spaces s ON d.id=s.driver_id WHERE",
      ) +
      " AND d.capacity>=?" + (point ? "" : " AND LOWER(d.location)=LOWER(?)") + " ORDER BY d.id" +
      (lock ? " FOR UPDATE" : ""),
    point ? [minCapacity] : [minCapacity, pickup],
  );
  const drivers = [];
  for (const d of candidates) {
    if (exclude.includes(d.id) || !matches(d, { pickup:point ? null : pickup, destination }))
      continue;
    const clearance=await db.one("SELECT * FROM vehicle_clearance WHERE driver_id=?",[d.id]);
    if(!serviceable(clearance,(end || day).slice(0,10)))continue;
    const shifts = await db.query("SELECT begins,ends FROM driver_shifts WHERE driver_id=?", [d.id]);
    if (start) {
      if ((!d.online && !shifts.length) || !shiftFits(shifts,start,end)) continue;
    } else if (shifts.length && !shifts.some(s=>s.begins.slice(0,10)<=day && s.ends.slice(0,10)>=day)) continue;
    if (point) {
      const fix = await db.one("SELECT * FROM pickup_fixes WHERE driver_id=? AND measured>=?", [d.id,Date.now()-60000]);
      if (!fix || kmBetween(point,fix)>20) continue;
      d.nearby = round(kmBetween(point,fix));
    }
    if (start && await db.one("SELECT t.id FROM trips t WHERE t.driver_id=? AND t.status='STARTED' AND ?=? LIMIT 1"+(lock?" FOR UPDATE":""),[d.id,day,india().slice(0,10)]))continue;
    const busy = await db.one(
      "SELECT trip_id FROM dispatch_slots WHERE driver_id=? AND slot_day=?" +
        (lock ? " FOR UPDATE" : ""),
      [d.id, day],
    );
    if (busy) continue;
    if (
      await db.one(
        "SELECT t.id FROM trips t JOIN order_trips x ON x.trip_id=t.id WHERE t.driver_id=? AND x.pickup_date=? AND t.status IN ('REQUESTED','ACCEPTED','STARTED') LIMIT 1" +
          (lock ? " FOR UPDATE" : ""),
        [d.id, day],
      )
    )
      continue;
    d.rates = await db.query(
      "SELECT product,price FROM rates WHERE driver_id=?",
      [d.id],
    );
    drivers.push(d);
  }
  const product =
    items.length === 1 ? items[0].name.split(" • ")[0] : "General goods";
  const options = [];
  for (const first of drivers) {
    const load = distribute(
      items,
      [
        first,
        ...drivers
          .filter((d) => d !== first)
          .sort((a, b) => b.capacity - a.capacity),
      ],
      gross,
    );
    if (!load) continue;
    const trucks = load.map(({ vehicle: d, weight, items }) => ({
      driver_id: d.id,
      plate: d.plate,
      name: d.name,
      capacity: d.capacity,
      vehicle: d.vehicle,
      weight,
      usable_kg: usable(d.capacity),
      usable_m3: usable(d.length_cm*d.width_cm*d.height_cm)/1e6,
      m3: summarize(items).m3,
      nearby: d.nearby,
      items,
      estimate: estimate(d, { product, distance, weight }),
    }));
    const cost = trucks.every((x) => x.estimate != null)
      ? round(trucks.reduce((s, x) => s + x.estimate, 0))
      : null;
    options.push({ trucks, cost });
  }
  options.sort(
    (a, b) =>
      a.trucks.length - b.trucks.length ||
      (point ? a.trucks[0].nearby - b.trucks[0].nearby : 0) ||
      (a.cost ?? Infinity) - (b.cost ?? Infinity) ||
      a.trucks[0].capacity - b.trucks[0].capacity,
  );
  return all ? options : options[0] || null;
}
export async function preview({ db, body }) {
  const sites = await allocate(db, body.items, body.autosource === true);
  const destination = str.parse(body.destination);
  const km = distances.parse(body.distances);
  for (const s of sites) {
    s.summary = recommend(s.items);
    check(s.summary.gross <= 1000000, 400, "Split very large orders");
    s.total = goods(s.items);
    s.distance = km[s.warehouse_id] ?? null;
    s.ready = s.summary.days==null ? null : dateAfter(india().slice(0, 10), s.summary.days);
  }
  const latest = sites.some(s=>!s.ready) ? null : sites
    .map((s) => s.ready)
    .sort()
    .at(-1);
  const choices = {};
  for (const mode of ["PARTIAL", "COMBINED"]) {
    const used = new Map(),
      legs = [];
    for (const s of sites) {
      const day = mode === "COMBINED" ? latest : s.ready;
      const exclude = used.get(day) ?? [];
      const option = s.summary.pending || !day ? null : await fleet(db, {
        ...s,
        destination,
        day,
        gross: s.summary.gross,
        exclude,
      });
      if (option)
        used.set(day, [...exclude, ...option.trucks.map((x) => x.driver_id)]);
      const arrival = day && s.distance
        ? dateAfter(day, Math.max(0, Math.ceil(s.distance / 300) - 1))
        : null;
      legs.push({
        warehouse: s.warehouse,
        day,
        arrival,
        cost: option?.cost ?? null,
        trucks: option?.trucks.length ?? null,
      });
    }
    choices[mode] = {
      legs,
      cost: legs.every((l) => l.cost != null)
        ? round(legs.reduce((n, l) => n + l.cost, 0))
        : null,
    };
  }
  return {
    sites,
    choices,
    total: round(sites.reduce((sum, s) => sum + s.total, 0)),
  };
}
export async function procure(ctx) {
  const { db, user, body } = ctx;
  const { sites, total } = await preview({
    ...ctx,
    body: { ...body, destination: body.checkout?.destination || "Self pickup" },
  });
  const mode = z.enum(["PARTIAL", "COMBINED"]).parse(body.mode);
  const signature = sites.map((s) =>
    s.items.map((i) => [
      i.product_id,
      i.quantity,
      i.price,
      i.unit_kg,
      i.length_cm,
      i.width_cm,
      i.height_cm,
    ]),
  );
  check(
    JSON.stringify(signature) === JSON.stringify(body.signature),
    409,
    "Stock, sourcing or price changed. Compare again.",
  );
  const batch_id = await db.insert("procurements", {
    buyer: user.id,
    delivery_mode: mode,
  });
  const orders = [];
  for (const s of sites) {
    const items = s.items.map(({ product_id, quantity }) => ({
      product_id,
      quantity,
    }));
    const { id } = await place({
      ...ctx,
      plannedCheckout: true,
      body: {
        items,
        checkout: body.checkout,
        listed_total: s.total,
        total: sites.length === 1 ? body.total : undefined,
        message: body.message ?? "",
      },
    });
    await db.insert("shipment_plans", {
      id,
      batch_id,
      phase: "WAREHOUSE_REVIEW",
      manifest: JSON.stringify(s.items),
      distance_km: s.distance,
    });
    if (body.required_at && body.checkout.method === "TRANSPORT") {
      const required_at = z.iso.datetime({local:true,precision:-1}).parse(body.required_at);
      check(required_at > india(),400,"Select a future delivery time (IST)");
      await db.insert("delivery_targets",{order_id:id,required_at});
    }
    orders.push(id);
  }
  return { batch_id, orders, total };
}
