import { dispatchAlerts } from "../services/packing.js";
import { tracking } from "./tracking.js";
import { signalConfig, truckDistance } from "../services/cloud.js";
import { check, str, id } from "../validation.js";
import { record } from "../services/fulfillment.js";
import { india } from "../services/sourcing.js";
export async function reminders(db) {
  const due = await db.query(
    "SELECT id FROM shipment_plans WHERE phase IN ('CONFIRMED','PACKING','READY') AND reminded=0 AND ready_at<=? FOR UPDATE",
    [india(Date.now() + 3600000)],
  );
  for (const { id } of due) {
    await db.update("shipment_plans", id, { reminded: 1 });
    await record(
      db,
      0,
      id,
      null,
      "Packing reminder · packing due within an hour or overdue",
    );
  }
  return due.length;
}
export function updates(route) {
  tracking(route);
  route("get", "/live", "*", () => ({
    signal: signalConfig(),
    maps: Boolean(process.env.AZURE_MAPS_KEY),
  }));
  route(
    "post",
    "/distance",
    "customer warehouse_owner warehouse_staff",
    async ({ body }) => {
      const km = await truckDistance(
        str.parse(body.origin),
        str.parse(body.destination),
      );
      check(
        km,
        503,
        "Automatic distance unavailable. Enter kilometres manually.",
      );
      return km;
    },
  );
  route(
    "post",
    "/trips/:id/location",
    "driver",
    async ({ db, user, body, params }) => {
      const trip_id = id.parse(params.id),
        town = str.parse(body.town);
      const t = await db.one(
        "SELECT t.*,x.order_id FROM trips t LEFT JOIN order_trips x ON x.trip_id=t.id WHERE t.id=? AND t.driver_id=? AND t.status='STARTED' FOR UPDATE",
        [trip_id, user.id],
      );
      check(t);
      const remaining_km = await truckDistance(town, t.destination).catch(
        () => null,
      );
      await db.query("DELETE FROM route_reports WHERE trip_id=?", [trip_id]);
      await db.insert("route_reports", {
        trip_id,
        town,
        reported_at: Date.now(),
        remaining_km,
      });
      await record(
        db,
        user.id,
        t.order_id,
        trip_id,
        "Driver shared a location update",
      );
      return true;
    },
  );
  if (process.env.PACKING_TIMER_SECRET?.length >= 32)
    route("post", "/internal/reminders", null, ({ db, req }) => {
      check(
        req.get("authorization") ===
          "Bearer " + process.env.PACKING_TIMER_SECRET,
      );
      return reminders(db);
    });
}
export function startWorker(db) {
  let active = false;
  const timer = setInterval(async () => {
    if (active) return;
    active = true;
    try {
      if (process.env.PACKING_TIMER_MODE !== "function")
        await db.transaction(reminders);
      await db.transaction(dispatchAlerts);
      const { flush } = await import("../services/cloud.js");
      await flush(db);
    } catch (e) {
      console.error("Shipment worker", e.code || e.name);
    } finally {
      active = false;
    }
  }, 10000);
  timer.unref();
  return timer;
}
