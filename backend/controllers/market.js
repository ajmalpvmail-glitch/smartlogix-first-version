import { spec, setSpec } from "../services/cargo.js";
import { pricing, savePricing, prices } from "../services/pricing.js";
import { z } from "zod";
import { id, str, qty, money, photo, check } from "../validation.js";
import { product, move } from "../services/inventory.js";
const owner = "warehouse_owner",
  team = owner + " warehouse_staff",
  read = team + " customer admin";
const warehouse = z.object({
  name: str,
  location: str,
  details: z.string().max(1000).optional(),
  photo,
});
const listing = z.object({
  ...pricing,
  spec: spec.optional(),
  name: str,
  photo,
  category_id: id,
  price: money,
  minimum: qty,
});
async function owned(db, user, wid) {
  check(
    await db.one(
      "SELECT id FROM warehouses WHERE id=? AND company_id=? FOR UPDATE",
      [id.parse(wid), user.company_id],
    ),
  );
}
async function category(db, input) {
  check(
    await db.one("SELECT id FROM categories WHERE id=? AND status='APPROVED'", [
      input.category_id,
    ]),
    400,
    "Choose an active category",
  );
}
export function market(route) {
  route("get", "/categories", read, ({ db, user }) =>
    db.query(
      "SELECT * FROM categories" +
        (user.role === "admin" ? "" : " WHERE status='APPROVED'"),
    ),
  );
  for (const table of ["warehouses", "products"]) {
    const products = table === "products";
    route("get", "/" + table, read, async ({ db, user, query }) => {
      const clauses = ["1=1"],
        args = [];
      let sql = products
        ? "SELECT p.*,pu.unit_kg,pp.unit_type,s.sku,s.material,NULLIF(s.length_cm,0) AS length_cm,NULLIF(s.width_cm,0) AS width_cm,NULLIF(s.height_cm,0) AS height_cm,NULLIF(s.pack_days,-1) AS pack_days,w.name AS warehouse,w.location,k.name AS category FROM products p LEFT JOIN product_packs pp ON pp.product_id=p.id LEFT JOIN cargo_specs s ON s.product_id=p.id LEFT JOIN product_units pu ON pu.product_id=p.id JOIN categories k ON k.id=p.category_id JOIN warehouses w ON w.id=p.warehouse_id"
        : "SELECT w.* FROM warehouses w";
      sql += " JOIN companies c ON c.id=w.company_id";
      if (user.role === "customer") {
        clauses.push("w.status='APPROVED' AND c.status='APPROVED'");
        if (products)
          clauses.push("p.status='APPROVED' AND k.status='APPROVED'");
      } else if (user.role !== "admin") {
        clauses.push("w.company_id=?");
        args.push(user.company_id);
      }
      if (query.q) {
        clauses.push(
          "(w.location LIKE ? OR w.name LIKE ?" +
            (products ? " OR p.name LIKE ?" : "") +
            ")",
        );
        args.push(
          ...Array(products ? 3 : 2).fill("%" + str.parse(query.q) + "%"),
        );
      }
      if (products && query.category) {
        clauses.push("p.category_id=?");
        args.push(id.parse(query.category));
      }
      const sort =
        products && query.sort === "price"
          ? "p.price,p.id"
          : products
            ? "p.id DESC"
            : "w.id DESC";
      const limit = Math.min(id.parse(query.limit || 24), 100);
      const rows = await db.query(
        sql +
          " WHERE " +
          clauses.join(" AND ") +
          " ORDER BY " +
          sort +
          " LIMIT " +
          limit +
          " OFFSET " +
          (id.parse(query.page || 1) - 1) * limit,
        args,
      );
      return products ? prices(db, rows) : rows;
    });
    route(
      "delete",
      "/" + table + "/:id",
      owner,
      async ({ db, user, params }) => {
        if (products) {
          const p = await product(db, params.id);
          check(p.company_id === user.company_id);
        } else await owned(db, user, params.id);
        return db.update(table, params.id, { status: "REMOVED" });
      },
    );
  }
  route("post", "/warehouses", owner, async ({ db, user, body }) => ({
    id: await db.insert("warehouses", {
      company_id: user.company_id,
      ...warehouse.parse(body),
    }),
  }));
  route(
    "patch",
    "/warehouses/:id",
    owner,
    async ({ db, user, body, params }) => {
      await owned(db, user, params.id);
      return db.update("warehouses", params.id, {
        ...warehouse.parse(body),
        status: "PENDING",
      });
    },
  );
  route("post", "/products", owner, async ({ db, user, body }) => {
    const input = listing.extend({ warehouse_id: id, spec }).parse(body);
    await owned(db, user, input.warehouse_id);
    await category(db, input);
    const { unit_kg, tiers, spec: dimensions, ...fields } = input;
    const pid = await db.insert("products", fields);
    await setSpec(db, pid, input);
    await savePricing(db, pid, input);
    await move(
      db,
      { id: pid, available: 0, reserved: 0 },
      user.id,
      "OPENING",
      qty.or(z.literal(0)).parse(body.available),
    );
    return { id: pid };
  });
  route("patch", "/products/:id", owner, async ({ db, user, params, body }) => {
    const p = await product(db, params.id);
    check(p.company_id === user.company_id);
    const input = listing.parse(body);
    await category(db, input);
    await savePricing(db, p.id, input);
    await setSpec(db, p.id, input);
    const { unit_kg, tiers, spec: dimensions, ...fields } = input;
    return db.update("products", p.id, fields);
  });
  for (const method of ["get", "post"])
    route(
      method,
      "/inventory/:id",
      team,
      async ({ db, user, params, body }) => {
        const p = await product(db, params.id);
        check(p.company_id === user.company_id);
        if (method === "get")
          return db.query(
            "SELECT * FROM movements WHERE product_id=? ORDER BY id DESC",
            [p.id],
          );
        return move(
          db,
          p,
          user.id,
          "ADJUST",
          z.number().int().min(-1000000).max(1000000).parse(body.delta),
        );
      },
    );
}
