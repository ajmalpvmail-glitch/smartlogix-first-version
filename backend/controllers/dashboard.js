import { eligible } from "../services/drivers.js";
export function dashboard(route) {
  route(
    "get",
    "/dashboard",
    "customer warehouse_owner warehouse_staff fleet_owner fleet_manager driver",
    async ({ user, db }) => {
      const count = async (sql, ...args) =>
        (await db.one("SELECT COUNT(*) AS n FROM " + sql, args)).n;
      const { role, id, company_id } = user;
      if (role === "customer") {
        const visible =
          "warehouses w JOIN companies c ON c.id=w.company_id WHERE w.status='APPROVED' AND c.status='APPROVED'";
        return {
          warehouses: await count(visible),
          products: await count(
            "products p JOIN categories k ON k.id=p.category_id JOIN " +
              visible +
              " AND w.id=p.warehouse_id AND p.status='APPROVED' AND k.status='APPROVED'",
          ),
          open_orders: await count(
            "orders WHERE customer_id=? AND status NOT IN ('COMPLETED','CANCELLED')",
            id,
          ),
          available_drivers: (await db.one("SELECT COUNT(*) AS n" + eligible))
            .n,
          deliveries: await count("trips WHERE customer_id=?", id),
        };
      }
      if (role.startsWith("warehouse_")) {
        const listings =
          "products p JOIN warehouses w ON w.id=p.warehouse_id WHERE w.company_id=? AND p.status!='REMOVED' AND w.status!='REMOVED'";
        return {
          warehouses: await count(
            "warehouses WHERE company_id=? AND status!='REMOVED'",
            company_id,
          ),
          products: await count(listings, company_id),
          low_stock: await count(
            listings + " AND p.available<=p.minimum",
            company_id,
          ),
          open_orders: await count(
            "orders o JOIN warehouses w ON w.id=o.warehouse_id WHERE w.company_id=? AND o.status NOT IN ('COMPLETED','CANCELLED')",
            company_id,
          ),
        };
      }
      if (role === "driver") {
        const avg = await db.one(
          "SELECT AVG(r.stars) AS score FROM reviews r JOIN trips t ON t.id=r.trip_id WHERE t.driver_id=? AND t.status='COMPLETED' AND r.status='APPROVED'",
          [id],
        );
        return {
          availability: (
            await db.one("SELECT online FROM drivers WHERE id=?", [id])
          ).online
            ? "Online"
            : "Offline",
          requests: await count(
            "trips WHERE driver_id=? AND status='REQUESTED'",
            id,
          ),
          completed: await count(
            "trips WHERE driver_id=? AND status='COMPLETED'",
            id,
          ),
          rating: avg.score ? Number(avg.score).toFixed(1) : "Unrated",
        };
      }
      const trips =
        "trips t JOIN users u ON u.id=t.driver_id WHERE u.company_id=?";
      return {
        members: await count("users WHERE company_id=?", company_id),
        drivers: await count(
          "users WHERE company_id=? AND role='driver'",
          company_id,
        ),
        active_trips: await count(
          trips + " AND t.status='STARTED'",
          company_id,
        ),
        completed: await count(trips + " AND t.status='COMPLETED'", company_id),
      };
    },
  );
}
