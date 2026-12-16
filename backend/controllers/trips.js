import { advanceTrip, linkedRequest, record } from "../services/fulfillment.js";
import { z } from "zod";
import { check, id, str, qty, money } from "../validation.js";
import { matches, eligible } from "../services/drivers.js";
const request = z.object({
  driver_id: id,
  pickup: str,
  destination: str,
  cargo: str,
  weight: qty,
  agreed: money,
});
export function trips(route) {
  route("post", "/transport", "customer", async ({ db, user, body }) => {
    const { input, link } =
      body.order_id === undefined
        ? { input: request.parse(body) }
        : await linkedRequest(db, user, body);
    const d = await db.one("SELECT d.*" + eligible + " AND d.id=? FOR UPDATE", [
      input.driver_id,
    ]);
    check(
      d && matches(d, input),
      409,
      "Driver unavailable for this route or weight",
    );
    const tid = await db.insert("trips", {
      ...input,
      customer_id: user.id,
      vehicle: d.vehicle + " · " + d.plate,
    });
    if (link) await db.insert("order_trips", { trip_id: tid, ...link });
    await record(db, user.id, link?.order_id ?? null, tid, "Booking requested");
    return { id: tid };
  });
  route(
    "get",
    "/trips",
    "customer driver fleet_owner fleet_manager admin",
    async ({ db, user }) => {
      const scope = {
        customer: ["t.customer_id", user.id],
        driver: ["t.driver_id", user.id],
        fleet_owner: ["d.company_id", user.company_id],
        fleet_manager: ["d.company_id", user.company_id],
      }[user.role];
      const rows = await db.query(
        "SELECT t.*,a.expires,a.confirmed,dt.required_at,sp.phase,ds.start_at,ds.load_minutes,ds.manifest,x.order_id,x.pickup_date,o.status AS order_status,o.total AS goods_total,h.site_name,h.buyer_name,h.contact,h.phone AS customer_phone,h.address,h.required_date,v.phone AS driver_phone,d.name AS driver,c.name AS customer,r.id AS review_id,r.stars,r.feedback FROM trips t JOIN users d ON d.id=t.driver_id JOIN users c ON c.id=t.customer_id JOIN drivers v ON v.id=t.driver_id LEFT JOIN order_trips x ON x.trip_id=t.id LEFT JOIN orders o ON o.id=x.order_id LEFT JOIN dispatch_slots ds ON t.id=ds.trip_id LEFT JOIN dispatch_alerts a ON a.trip_id=t.id LEFT JOIN delivery_targets dt ON dt.order_id=x.order_id LEFT JOIN shipment_plans sp ON sp.id=x.order_id LEFT JOIN checkouts h ON h.order_id=x.order_id LEFT JOIN reviews r ON r.trip_id=t.id " +
          (scope ? "WHERE " + scope[0] + "=? " : "") +
          "ORDER BY t.id DESC",
        scope ? [scope[1]] : [],
      );
      for (const r of rows) {
        if (r.manifest) {
          const cargo = JSON.parse(r.manifest);
          r.departure = cargo.departure ?? null;
          r.items = (cargo.items ?? cargo).map(({ name, quantity }) => ({
            name,
            quantity,
          }));
          delete r.manifest;
        } else if (r.order_id)
          r.items = await db.query(
            "SELECT name,quantity FROM order_items WHERE order_id=?",
            [r.order_id],
          );
        if(r.status==="STARTED" && ["driver","customer","admin"].includes(user.role)){
          r.gps=await db.one("SELECT lat,lon,measured FROM trip_fixes WHERE trip_id=? AND measured>=?",[r.id,Date.now()-300000]);
          r.maps=Boolean(process.env.AZURE_MAPS_KEY);
        }
        if (r.status === "STARTED")
          r.location = await db.one(
            "SELECT town,reported_at,remaining_km FROM route_reports WHERE trip_id=?",
            [r.id],
          );
        if (!["customer", "admin"].includes(user.role)) delete r.goods_total;
        if (
          ["CANCELLED", "REJECTED"].includes(r.status) &&
          user.role !== "admin"
        ) {
          delete r.customer_phone;
          delete r.address;
          delete r.driver_phone;
        }
      }
      return rows;
    },
  );
  route("patch", "/trips/:id", "driver admin customer", advanceTrip);
  route("post", "/reviews", "customer", async ({ db, user, body }) => {
    const input = z
      .object({
        trip_id: id,
        stars: z.number().int().min(1).max(5),
        feedback: z.string().max(1000).optional(),
      })
      .parse(body);
    check(
      await db.one(
        "SELECT id FROM trips WHERE id=? AND customer_id=? AND status='COMPLETED'",
        [input.trip_id, user.id],
      ),
    );
    return { id: await db.insert("reviews", input) };
  });
}
