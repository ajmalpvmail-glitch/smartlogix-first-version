import { choices, quoteTrucks } from "./vehicles.js";
import { z } from "zod";
import { check, id, qty, money } from "../validation.js";
import { move, product } from "./inventory.js";
import { latest, lockOrder, record, releaseStock } from "./fulfillment.js";
import { fleet, india, goods, amount } from "./sourcing.js";
import { recommend, round, distribute } from "./cargo.js";
import { eligible } from "./drivers.js";
const planInput = z.object({
  ready_at: z.iso.datetime({ local: true, precision: -1 }),
  pack_days: z.number().int().min(0).max(365),
  loading: z.number().int().min(1).max(1440),
  packing: amount,
  minimum_capacity: z.number().int().min(0).max(1000000),
  message: z.string().trim().max(500).default(""),
  fare: money.optional(),
  distance: money.optional(),
  quantities: z.array(qty).optional(),
});
const message = z.string().trim().min(1).max(500);
export async function planFor(db, oid, lock = false) {
  const p = await db.one(
    "SELECT s.*,b.delivery_mode FROM shipment_plans s JOIN procurements b ON b.id=s.batch_id WHERE s.id=?" +
      (lock ? " FOR UPDATE" : ""),
    [oid],
  );
  if (!p) return null;
  p.manifest = JSON.parse(p.manifest);
  p.proposal = JSON.parse(p.proposal || "null");
  return p;
}
export async function details(db, oid) {
  const p = await planFor(db, oid);
  if (!p) return null;
  p.summary = recommend(p.manifest, p.proposal?.packing || 0);
  p.slots = await db.query(
    "SELECT t.id,t.status,t.vehicle,t.agreed,t.weight,u.name AS driver,d.phone AS driver_phone,s.start_at,s.load_minutes FROM trips t JOIN order_trips x ON t.id=x.trip_id JOIN dispatch_slots s ON s.trip_id=t.id JOIN users u ON t.driver_id=u.id JOIN drivers d ON d.id=u.id WHERE x.order_id=? AND t.status NOT IN ('REJECTED','CANCELLED') ORDER BY t.id",
    [oid],
  );
  p.has_photo = !!(await db.one(
    "SELECT order_id FROM packing_evidence WHERE order_id=?",
    [oid],
  ));
  return p;
}
async function active(db, oid) {
  return db.query(
    "SELECT t.*,s.manifest FROM order_trips x JOIN trips t ON t.id=x.trip_id JOIN dispatch_slots s ON s.trip_id=t.id WHERE x.order_id=? AND t.status NOT IN ('REJECTED','CANCELLED') ORDER BY t.id FOR UPDATE",
    [oid],
  );
}
async function cancelSlots(db, oid, actor, reason) {
  for (const trip of await active(db, oid)) {
    check(
      ["ACCEPTED", "REQUESTED"].includes(trip.status),
      409,
      "Dispatch already started",
    );
    await db.update("trips", trip.id, { status: "CANCELLED" });
    await db.query("UPDATE dispatch_slots SET slot_day=NULL WHERE trip_id=?", [
      trip.id,
    ]);
    await record(db, actor, oid, trip.id, reason);
  }
}
async function save(db, p, patch) {
  await db.update("shipment_plans", p.id, {
    ...patch,
    revision: p.revision + 1,
  });
}
async function send(db, p, actor, text) {
  await record(db, actor, p.id, null, text);
}
export function openWindow(data, now = Date.now()) {
  return (
    data.ready_at.slice(0, 10) >= india(now).slice(0, 10) &&
    Date.parse(data.ready_at + ":00+05:30") + data.loading * 60000 > now
  );
}
async function build(db, o, p, c, body, lock = false) {
  const data = planInput.parse(body);
  const day = data.ready_at.slice(0, 10);
  check(
    data.ready_at >= india(),
    400,
    "Choose a packing completion time now or later (IST)",
  );
  const quantities = data.quantities ?? p.manifest.map((x) => x.quantity);
  check(quantities.length === p.manifest.length, 400, "Enter each quantity");
  let changed = false;
  const items = p.manifest.map((item, i) => {
    const quantity = quantities[i];
    check(
      quantity >= item.minimum && quantity <= item.quantity,
      400,
      "Keep quantities between the minimum and reserved amount",
    );
    changed ||= quantity !== item.quantity;
    const price = item.tiers.reduce(
      (price, t) => (quantity >= t.units ? t.price : price),
      item.base_price,
    );
    return { ...item, quantity, price };
  });
  const summary = recommend(items, data.packing);
  const gross = p.actual_kg ?? summary.gross;
  check(gross >= summary.kg && gross <= 1000000, 400, "Invalid packed weight");
  const total = changed ? goods(items) : o.total;
  const transport = c.method === "TRANSPORT";
  const option = transport
    ? await fleet(db, {
        ...c,
        items,
        day,
        distance: data.distance ?? p.distance_km,
        gross,
        minCapacity: data.minimum_capacity,
        lock,
      })
    : null;
  const fare = transport ? (data.fare ?? option?.cost ?? null) : 0;
  const trucks = option && fare ? quoteTrucks(option, data.fare) : [];
  return {
    data,
    items,
    summary,
    total,
    gross,
    trucks,
    freight: fare,
    estimated: transport && !data.fare,
    packing: data.packing,
  };
}
async function commit(db, p, o, c, user) {
  const q = p.proposal;
  if (c.method === "TRANSPORT") {
    q.trucks = [];
    q.freight = null;
  } else check(openWindow(q.data), 409, "Pickup window expired");
  for (const [i, item] of q.items.entries()) {
    const delta = p.manifest[i].quantity - item.quantity;
    if (delta) {
      await move(
        db,
        await product(db, item.product_id),
        user.id,
        "REDUCED",
        delta,
        -delta,
      );
      await db.query(
        "UPDATE order_items SET quantity=?,price=? WHERE order_id=? AND product_id=?",
        [item.quantity, item.price, p.id, item.product_id],
      );
    }
  }
  if (o.total !== q.total)
    await db.insert("offers", {
      actor: user.id,
      order_id: p.id,
      total: q.total,
      message: "Confirmed revised quantities",
    });
  await db.update("orders", p.id, { total: q.total, status: "ACCEPTED" });
  await db.query("UPDATE checkouts SET weight=? WHERE order_id=?", [
    Math.ceil(q.gross),
    p.id,
  ]);
  await save(db, p, {
    phase: "CONFIRMED",
    ready_at: p.ready_at,
    proposal: JSON.stringify(q),
    reminded: 0,
    manifest: JSON.stringify(q.items),
  });
  await send(db, p, user.id, "Packing plan approved");
}
async function book(db, p, c, user, body) {
  const q = await choices(db, p, c, body, true);
  if (p.delivery_mode === "COMBINED") {
    const peers = await db.query(
      "SELECT s.ready_at,s.phase,(SELECT MIN(ds.slot_day) FROM order_trips x JOIN dispatch_slots ds ON ds.trip_id=x.trip_id WHERE x.order_id=s.id) AS booked FROM shipment_plans s JOIN orders o ON o.id=s.id WHERE s.batch_id=? AND s.id<>? AND o.status<>'CANCELLED' FOR UPDATE",
      [p.batch_id, p.id],
    );
    check(
      peers.every(
        (r) =>
          r.ready_at &&
          (!r.booked
            ? r.ready_at.slice(0, 10) <= q.pickup.slice(0, 10)
            : r.booked === q.pickup.slice(0, 10)) &&
          !["WAREHOUSE_REVIEW", "CHANGES"].includes(r.phase),
      ),
      409,
      "Coordinate all warehouse plans for the same pickup day before confirming",
    );
  }

  await save(db, p, { proposal: JSON.stringify(q), note: q.data.message });

  for (const load of q.trucks) {
    const d = await db.one("SELECT d.*" + eligible + " AND d.id=? FOR UPDATE", [
      load.driver_id,
    ]);
    check(d, 409, "Driver unavailable");
    const tid = await db.insert("trips", {
      customer_id: user.id,
      driver_id: d.id,
      pickup: c.pickup,
      destination: c.destination,
      weight: load.weight,
      agreed: load.charge,
      vehicle: d.vehicle + " · " + d.plate,
      cargo: "Shipment for ORD-" + p.id,
    });
    const day = q.pickup.slice(0, 10);
    await db.insert("order_trips", {
      order_id: p.id,
      trip_id: tid,
      pickup_date: day,
    });
    await db.insert("dispatch_slots", {
      trip_id: tid,
      driver_id: d.id,
      slot_day: day,
      start_at: q.pickup,
      load_minutes: q.data.loading,
      manifest: JSON.stringify({ items: load.items, departure: q.departure }),
    });
    await record(
      db,
      user.id,
      p.id,
      tid,
      "Pickup " + q.pickup.replace("T", " ") + " IST",
    );
  }
}
export async function packing({ db, user, params, body }) {
  const oid = id.parse(params.id);
  const p = await planFor(db, oid, true);
  check(p, 404, "Shipment plan not found");
  const o = await lockOrder(db, oid);
  const c = await db.one("SELECT * FROM checkouts WHERE order_id=?", [oid]);
  const buyer = user.role === "customer" && user.id === o.customer_id;
  const seller =
    ["warehouse_staff", "warehouse_owner"].includes(user.role) &&
    o.company_id === user.company_id;
  check(seller || buyer || user.role === "admin");
  check(
    body.revision === p.revision,
    409,
    "The plan changed. Refresh and review again.",
  );
  check(
    !["IN_TRANSIT", "CANCELLED", "COMPLETED"].includes(o.status),
    409,
    "Shipment already closed or dispatched",
  );
  const action = body.action;
  if (action === "VEHICLES" || action === "BOOK") {
    check(
      buyer &&
        c.method === "TRANSPORT" &&
        ["CONFIRMED", "PACKING", "READY", "VERIFIED"].includes(p.phase),
    );
    check(!(await active(db, oid)).length, 409, "Pickup already requested");
    if (action === "BOOK") {
      await book(db, p, c, user, body);
      return true;
    }
    return choices(db, p, c, body);
  }
  if (action === "CANCEL") {
    check(
      buyer ||
        user.role === "admin" ||
        (seller && user.role === "warehouse_owner"),
    );
    await cancelSlots(db, oid, user.id, "Booking cancelled");
    await releaseStock(db, oid, user.id, "CANCELLED");
    await db.update("orders", oid, { status: "CANCELLED" });
    await save(db, p, { phase: "CANCELLED" });
    await send(db, p, user.id, "Order cancelled");
  } else if (action === "PROPOSE") {
    check(seller);
    check(
      o.status === "ACCEPTED" &&
        ["WAREHOUSE_REVIEW", "CHANGES", "PROPOSED"].includes(p.phase),
      409,
      "Accept the goods offer before planning",
    );
    const q = await build(db, o, p, c, body);
    await save(db, p, {
      phase: "PROPOSED",
      note: q.data.message,
      ready_at: q.data.ready_at,
      proposal: JSON.stringify(q),
      reminded: 0,
    });
    await send(
      db,
      p,
      user.id,
      "Packing proposed " +
        q.gross +
        " kg · " +
        q.data.ready_at +
        (q.freight ? " · INR " + q.freight : " · Choose vehicle"),
    );
  } else if (action === "CONFIRM") {
    check(buyer && p.phase === "PROPOSED");
    await commit(db, p, o, c, user);
  } else if (action === "CHANGES" || action === "DELAY") {
    check(
      action === "CHANGES"
        ? buyer && p.phase === "PROPOSED"
        : seller &&
            ["PROPOSED", "CONFIRMED", "PACKING", "READY", "VERIFIED"].includes(
              p.phase,
            ),
    );
    const note = message.parse(body.message);
    await cancelSlots(
      db,
      oid,
      user.id,
      "Packing delay · pickup cancelled, awaiting new time",
    );
    await save(db, p, { phase: "CHANGES", note, ready_at: null, reminded: 0 });
    await db.update("orders", oid, { status: "ACCEPTED" });
    await send(
      db,
      p,
      user.id,
      action === "CHANGES"
        ? "Customer requested changes"
        : "Packing delay · rescheduling",
    );
  } else if (action === "START") {
    check(seller && p.phase === "CONFIRMED");
    await save(db, p, { phase: "PACKING" });
    await db.update("orders", oid, { status: "PROCESSING" });
    await send(db, p, user.id, "Packing started");
  } else if (action === "READY") {
    check(seller && p.phase === "PACKING");
    await save(db, p, { phase: "READY" });
    await send(db, p, user.id, "Packed · waiting for final weight");
  } else if (action === "VERIFY") {
    check(seller && p.phase === "READY");
    const kg = money.parse(body.actual_kg);
    check(
      kg >= p.proposal.summary.kg && kg <= 1000000,
      400,
      "Packed weight must include all goods",
    );
    const trips = await active(db, oid);
    let fitsAll = true;
    for (const t of trips) {
      const v = await db.one(
        "SELECT d.capacity,s.* FROM drivers d JOIN load_spaces s ON s.driver_id=d.id WHERE d.id=? FOR UPDATE",
        [t.driver_id],
      );
      const manifest = JSON.parse(t.manifest);
      const items = manifest.items ?? manifest;
      const net = recommend(items).kg;
      const weight = Math.ceil(round((kg * net) / p.proposal.summary.kg));
      if (!v || !distribute(items, [v], Math.max(net, weight))) fitsAll = false;
      await db.update("trips", t.id, { weight });
      await db.query("UPDATE dispatch_slots SET checked_kg=? WHERE trip_id=?", [
        weight,
        t.id,
      ]);
    }
    if (body.photo) {
      const { photo } = await import("../validation.js");
      await db.query("DELETE FROM packing_evidence WHERE order_id=?", [oid]);
      await db.insert("packing_evidence", {
        order_id: oid,
        photo: photo.parse(body.photo),
      });
    }
    await db.query("UPDATE checkouts SET weight=? WHERE order_id=?", [
      Math.ceil(kg),
      oid,
    ]);
    if (!fitsAll) {
      await cancelSlots(
        db,
        oid,
        user.id,
        "Capacity exceeded · replacement required",
      );
      await db.update("orders", oid, { status: "ACCEPTED" });
      await save(db, p, {
        phase: "CHANGES",
        actual_kg: kg,
        ready_at: null,
        note: "Vehicle too small. Submit a replacement plan for " + kg + " kg.",
      });
      await send(db, p, user.id, "Capacity exceeded · replacement required");
    } else {
      await save(db, p, { phase: "VERIFIED", actual_kg: kg });
      await db.update("orders", oid, { status: "READY_FOR_PICKUP" });
      await send(db, p, user.id, "Final weight verified · " + kg + " kg");
      for (const t of trips)
        await record(
          db,
          user.id,
          oid,
          t.id,
          "Ready for pickup · " + t.weight + " kg",
        );
    }
  } else if (action === "LOAD") {
    check(seller && p.phase === "VERIFIED");
    if (p.delivery_mode === "COMBINED") {
      const peers = await db.query(
        "SELECT phase FROM shipment_plans WHERE batch_id=? FOR UPDATE",
        [p.batch_id],
      );
      check(
        peers.every((x) =>
          [
            "VERIFIED",
            "LOADING",
            "IN_TRANSIT",
            "DELIVERED",
            "CANCELLED",
          ].includes(x.phase),
        ),
        409,
        "Wait for all warehouses to verify packing",
      );
    }
    const trips = await active(db, oid);
    check(
      (c.method !== "TRANSPORT" || trips.length > 0) &&
        trips.every((t) => t.status === "ACCEPTED"),
      409,
      "Wait for all drivers to accept",
    );
    const pickup = p.proposal.pickup ?? p.ready_at;
    check(india() >= pickup, 409, "Scheduled pickup time has not arrived");
    check(
      openWindow({ ...p.proposal.data, ready_at: pickup }),
      409,
      "Loading window expired. Report delay and reschedule",
    );
    await save(db, p, { phase: "LOADING" });
    await send(db, p, user.id, "Loading started");
    for (const t of trips)
      await record(db, user.id, oid, t.id, "Loading started");
  } else if (action === "COLLECT") {
    check(seller && p.phase === "LOADING" && c.method === "SELF_PICKUP");
    await releaseStock(db, oid, user.id, "COMPLETED");
    await save(db, p, { phase: "DELIVERED" });
    await db.update("orders", oid, { status: "COMPLETED" });
    await send(db, p, user.id, "Collected · invoice available");
  } else check(false, 400, "Unknown packing action");
  return true;
}
export async function shipmentTrip(db, o, t, status, user) {
  const p = await planFor(db, o.id, true);
  if (!p) return false;
  const slots = await active(db, o.id);
  check(
    slots.some((x) => x.id === t.id),
    409,
    "Inactive booking",
  );
  if (["REJECTED", "CANCELLED"].includes(status)) {
    await cancelSlots(
      db,
      o.id,
      user.id,
      "Pickup cancelled · new plan required",
    );
    const q = p.proposal;
    await save(db, p, {
      phase: p.phase === "LOADING" ? "VERIFIED" : p.phase,
      ready_at: q.earliest ?? p.ready_at,
      proposal: JSON.stringify({
        ...q,
        pickup: null,
        departure: null,
        trucks: [],
        freight: null,
      }),
      note: "Booking released. Choose another vehicle or pickup date.",
    });
  } else if (status === "STARTED") {
    check(
      ["LOADING", "IN_TRANSIT"].includes(p.phase),
      409,
      "Wait for packing verification and warehouse loading",
    );
    check(
      !p.proposal.departure || india() >= p.proposal.departure,
      409,
      "Wait for the customer's scheduled departure",
    );
    await db.update("orders", o.id, { status: "IN_TRANSIT" });
    await save(db, p, { phase: "IN_TRANSIT" });
  } else if (status === "COMPLETED") {
    await db.query("UPDATE dispatch_slots SET slot_day=NULL WHERE trip_id=?", [
      t.id,
    ]);
    if (slots.every((v) => v.id === t.id || v.status === "COMPLETED")) {
      await releaseStock(db, o.id, user.id, "COMPLETED");
      await db.update("orders", o.id, { status: "COMPLETED" });
      await save(db, p, { phase: "DELIVERED" });
      await send(db, p, user.id, "Delivered · invoice available");
    }
  }
  const patch = { status };
  if (status === "STARTED") patch.started = Date.now();
  if (status === "COMPLETED") patch.completed = Date.now();
  await db.update("trips", t.id, patch);
  await record(db, user.id, o.id, t.id, "Pickup " + status.toLowerCase());
  return true;
}
