import { check, id } from "../validation.js";
import { details } from "../services/packing.js";
import { latest } from "../services/fulfillment.js";
import { place, change } from "../services/orders.js";
export function orders(route) {
  const roles = "customer warehouse_owner warehouse_staff admin";
  route("get", "/orders/:id/photo", roles, async ({ db, user, params }) => {
    const row = await db.one(
      "SELECT e.photo,o.customer_id,w.company_id FROM packing_evidence e JOIN orders o ON o.id=e.order_id JOIN warehouses w ON w.id=o.warehouse_id WHERE o.id=?",
      [id.parse(params.id)],
    );
    check(
      row &&
        (user.role === "admin" ||
          row.customer_id === user.id ||
          row.company_id === user.company_id),
    );
    return row.photo;
  });
  route("post", "/orders", "customer", place);
  route("patch", "/orders/:id", roles, change);
  route("get", "/orders", roles, async ({ db, user }) => {
    const admin = user.role === "admin",
      customer = user.role === "customer";
    const rows = await db.query(
      "SELECT o.*,w.name AS warehouse,u.name AS customer FROM orders o JOIN warehouses w ON o.warehouse_id=w.id JOIN users u ON u.id=o.customer_id " +
        (admin
          ? ""
          : customer
            ? "WHERE customer_id=?"
            : "WHERE w.company_id=?") +
        " ORDER BY o.id DESC",
      admin ? [] : [customer ? user.id : user.company_id],
    );
    for (const row of rows) {
      row.plan = await details(db, row.id);
      row.booking = await latest(db, row.id);
      row.events = await db.query(
        "SELECT * FROM order_events WHERE order_id=? ORDER BY id",
        [row.id],
      );
      row.checkout = await db.one("SELECT * FROM checkouts WHERE order_id=?", [
        row.id,
      ]);
      row.items = await db.query("SELECT * FROM order_items WHERE order_id=?", [
        row.id,
      ]);
      row.offers = await db.query(
        "SELECT * FROM offers WHERE order_id=? ORDER BY id",
        [row.id],
      );
    }
    return rows;
  });
}
