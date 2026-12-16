import { z } from "zod";
import { id, str, check } from "../validation.js";
import { eligible } from "../services/drivers.js";
const tables = z.enum([
  "users",
  "companies",
  "warehouses",
  "products",
  "categories",
  "reviews",
  "complaints",
]);
export function admin(route) {
  route("get", "/admin/summary", "admin", async ({ db }) => {
    const counts = {};
    for (const table of [
      "users",
      "warehouses",
      "products",
      "orders",
      "drivers",
    ])
      counts[table] = (await db.one("SELECT COUNT(*) AS n FROM " + table)).n;
    counts.online = (await db.one("SELECT COUNT(*) AS n" + eligible)).n;
    counts.completed = (
      await db.one("SELECT COUNT(*) AS n FROM trips WHERE status='COMPLETED'")
    ).n;
    counts.pending = 0;
    for (const table of ["users", "companies", "warehouses"])
      counts.pending += (
        await db.one(
          "SELECT COUNT(*) AS n FROM " + table + " WHERE status='PENDING'",
        )
      ).n;
    return counts;
  });
  route("get", "/admin/:table", "admin", ({ db, params }) => {
    const table = tables.parse(params.table);
    if (table === "users")
      return db.query(
        "SELECT u.id,u.name,u.role,u.email,u.status,c.name AS company,d.phone,d.location,d.vehicle,d.capacity,d.plate,d.photo FROM users u LEFT JOIN drivers d ON u.id=d.id LEFT JOIN companies c ON c.id=u.company_id ORDER BY u.id DESC",
      );
    return db.query("SELECT * FROM " + table + " ORDER BY id DESC");
  });
  route(
    "patch",
    "/admin/:table/:id",
    "admin",
    async ({ db, user, body, params }) => {
      const table = tables.parse(params.table),
        target = id.parse(params.id);
      const status = (
        table === "complaints"
          ? z.enum(["OPEN", "RESOLVED"])
          : z.enum(["APPROVED", "REJECTED", "SUSPENDED"])
      ).parse(body.status);
      const row = await db.one(
        "SELECT * FROM " + table + " WHERE id=? FOR UPDATE",
        [target],
      );
      check(row, 404, "Record not found");
      check(table !== "users" || row.role !== "admin");
      await db.update(
        table,
        target,
        table === "users" ? { status, version: row.version + 1 } : { status },
      );
      if (table === "companies") {
        await db.query(
          "UPDATE users SET version=version+1 WHERE company_id=?",
          [target],
        );
        if (status === "APPROVED")
          await db.query(
            "UPDATE users SET status='APPROVED' WHERE company_id=? AND role=? AND status='PENDING'",
            [target, row.kind],
          );
      }
      await db.insert("audit_logs", {
        actor: user.id,
        entity: table,
        target,
        status,
      });
      return true;
    },
  );
  route("post", "/categories", "admin", async ({ db, body }) => ({
    id: await db.insert("categories", { name: str.parse(body.name) }),
  }));
  route("post", "/complaints", "customer", async ({ db, body, user }) => ({
    id: await db.insert("complaints", {
      customer_id: user.id,
      message: z.string().trim().min(1).max(1000).parse(body.message),
    }),
  }));
  route("get", "/complaints", "customer", ({ db, user }) =>
    db.query("SELECT * FROM complaints WHERE customer_id=?", [user.id]),
  );
}
