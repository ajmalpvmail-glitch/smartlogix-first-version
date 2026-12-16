import { enqueue } from "./cloud.js";
import { check, id, money } from "../validation.js";
import { z } from "zod";
import { product, move } from "./inventory.js";

export async function lockOrder(db, oid) {
  const row = await db.one(
    "SELECT o.*,w.company_id FROM orders o JOIN warehouses w ON w.id=o.warehouse_id WHERE o.id=? FOR UPDATE",
    [oid],
  );
  check(row, 404, "Order not found");
  return row;
}
export const latest = (db, oid, lock = false) =>
  db.one(
    "SELECT t.*,x.pickup_date,u.name AS driver,d.phone AS driver_phone FROM order_trips x JOIN trips t ON t.id=x.trip_id JOIN users u ON u.id=t.driver_id JOIN drivers d ON d.id=t.driver_id WHERE x.order_id=? ORDER BY x.trip_id DESC LIMIT 1" +
      (lock ? " FOR UPDATE" : ""),
    [oid],
  );
export async function record(db, actor, order_id, trip_id, activity) {
  const event = { order_id, trip_id, activity };
  const targets = new Set();
  if (order_id) {
    await db.insert("order_events", event);
    const o = await db.one(
      "SELECT o.customer_id,w.company_id FROM orders o JOIN warehouses w ON o.warehouse_id=w.id WHERE o.id=?",
      [order_id],
    );
    targets.add(o.customer_id);
    for (const r of await db.query(
      "SELECT id FROM users WHERE company_id=? AND role IN ('warehouse_staff','warehouse_owner')",
      [o.company_id],
    ))
      targets.add(r.id);
  }
  if (trip_id) {
    const trip = await db.one(
      "SELECT driver_id,customer_id FROM trips WHERE id=?",
      [trip_id],
    );
    targets.add(trip.driver_id);
    targets.add(trip.customer_id);
  }
  targets.delete(actor);
  await enqueue(db, { ...event, to: [...targets] });
  for (const user_id of targets)
    await db.insert("notifications", { user_id, ...event });
}
export async function releaseStock(db, order_id, actor, status) {
  for (const item of await db.query(
    "SELECT * FROM order_items WHERE order_id=? ORDER BY product_id",
    [order_id],
  )) {
    await move(
      db,
      await product(db, item.product_id),
      actor,
      status,
      status === "CANCELLED" ? item.quantity : 0,
      -item.quantity,
    );
  }
}
export async function prepareOrderChange(db, order, user, status) {
  const trip = await latest(db, order.id, true);
  if (status === "COMPLETED") {
    const details = await db.one(
      "SELECT method FROM checkouts WHERE order_id=?",
      [order.id],
    );
    check(
      details?.method !== "TRANSPORT",
      409,
      "The driver must complete delivery",
    );
  }
  if (
    status === "CANCELLED" &&
    trip &&
    ["REQUESTED", "ACCEPTED"].includes(trip.status)
  ) {
    await db.update("trips", trip.id, { status: "CANCELLED" });
    await record(db, user.id, order.id, trip.id, "Booking cancelled");
  }
  if (["COMPLETED", "CANCELLED"].includes(status))
    await releaseStock(db, order.id, user.id, status);
  await record(
    db,
    user.id,
    order.id,
    trip && !["CANCELLED", "REJECTED"].includes(trip.status) ? trip.id : null,
    "Order " + status.toLowerCase().replaceAll("_", " "),
  );
}
export async function linkedRequest(db, user, body) {
  const order_id = id.parse(body.order_id);
  const o = await lockOrder(db, order_id);
  check(o.customer_id === user.id);
  check(
    !(await db.one("SELECT id FROM shipment_plans WHERE id=?", [order_id])),
    409,
    "Approve the warehouse plan to schedule pickup",
  );
  check(
    ["ACCEPTED", "PROCESSING", "READY_FOR_PICKUP"].includes(o.status),
    409,
    "Order must be accepted and awaiting pickup",
  );
  const c = await db.one("SELECT * FROM checkouts WHERE order_id=?", [
    order_id,
  ]);
  check(c?.method === "TRANSPORT", 409, "Transport checkout required");
  const last = await latest(db, order_id, true);
  check(
    !last || ["CANCELLED", "REJECTED"].includes(last.status),
    409,
    "Already booked for this order",
  );
  const pickup_date = z.iso.date().parse(body.pickup_date);
  check(
    pickup_date >= new Date(Date.now() + 19800000).toISOString().slice(0, 10) &&
      (!c.required_date || pickup_date <= c.required_date),
    400,
    "Choose a valid pickup date from today onward",
  );
  const items = await db.query(
    "SELECT name,quantity FROM order_items WHERE order_id=? ORDER BY id",
    [order_id],
  );
  return {
    link: { order_id, pickup_date },
    input: {
      driver_id: id.parse(body.driver_id),
      agreed: money.parse(body.agreed),
      pickup: c.pickup,
      destination: c.destination,
      weight: c.weight,
      cargo:
        items.length === 1
          ? items[0].name
          : items.length + " products for ORD-" + order_id,
    },
  };
}
export async function advanceTrip({ db, user, params, body }) {
  const tid = id.parse(params.id);
  const link = await db.one(
    "SELECT order_id FROM order_trips WHERE trip_id=?",
    [tid],
  );
  const o = link && (await lockOrder(db, link.order_id));
  const t = await db.one("SELECT * FROM trips WHERE id=? FOR UPDATE", [tid]);
  check(t, 404, "Trip not found");
  const { status } = body;
  if (user.role === "admin" || user.role === "customer") {
    check(user.role === "admin" || t.customer_id === user.id);
    check(
      status === "CANCELLED" &&
        (t.status === "REQUESTED" ||
          (user.role === "admin" && t.status === "ACCEPTED")),
      409,
      "Cannot cancel this booking",
    );
  } else {
    check(user.id === t.driver_id);
    const withdraw = link && status==="REJECTED" && t.status==="ACCEPTED" &&
      await db.one("SELECT id FROM shipment_plans WHERE id=? AND phase NOT IN ('LOADING','IN_TRANSIT')",[link.order_id]);
    check(
      {
        REQUESTED: ["ACCEPTED", "REJECTED"],
        ACCEPTED: ["STARTED"],
        STARTED: ["COMPLETED"],
      }[t.status]?.includes(status) || withdraw,
      409,
      "Invalid trip transition",
    );
  }
  if (status==="COMPLETED") await db.query("DELETE FROM trip_fixes WHERE trip_id=?",[tid]);
  if (o) {
    const { shipmentTrip } = await import("./packing.js");
    if (await shipmentTrip(db, o, t, status, user)) return true;
  }
  const patch = { status };
  if (status === "STARTED") {
    patch.started = Date.now();
    if (o) {
      check(
        o.status === "READY_FOR_PICKUP",
        409,
        "Waiting for warehouse to mark ready for pickup",
      );
      await db.update("orders", o.id, { status: "IN_TRANSIT" });
    }
  }
  if (status === "COMPLETED") {
    patch.completed = Date.now();
    if (o) {
      check(o.status === "IN_TRANSIT", 409, "This order is not in transit");
      await releaseStock(db, o.id, user.id, "COMPLETED");
      await db.update("orders", o.id, { status: "COMPLETED" });
    }
  }
  await db.update("trips", tid, patch);
  await record(
    db,
    user.id,
    o?.id ?? null,
    tid,
    status === "STARTED"
      ? "In transit"
      : status === "COMPLETED"
        ? "Delivered"
        : "Booking " + status.toLowerCase(),
  );
  return true;
}
