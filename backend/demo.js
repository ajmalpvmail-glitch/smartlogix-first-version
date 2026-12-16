import { savePricing } from "./services/pricing.js";
import { catalog, accounts } from "./demo-catalog.js";
import { hash, verify } from "./services/auth.js";
import { move } from "./services/inventory.js";
import { photo } from "./validation.js";
export async function seedDemo(connection, { passwords, images }) {
  if (process.env.NODE_ENV === "production") throw Error("Local demo only");
  return connection.transaction(async (db) => {
    let owner;
    for (const { key, email, name, role } of accounts) {
      const password = passwords[key];
      if (!password || password.length < 20)
        throw Error("Missing demo credential");
      let user = await db.one("SELECT * FROM users WHERE email=?", [email]);
      if (user) {
        if (
          user.role !== role ||
          user.status !== "APPROVED" ||
          !(await verify(password, user.password_hash))
        )
          throw Error("Existing account conflict. Skipping demo import.");
      } else {
        const company_id = await db.insert("companies", {
          name,
          kind: role,
          status: "APPROVED",
        });
        const id = await db.insert("users", {
          email,
          name,
          role,
          company_id,
          password_hash: await hash(password),
          status: "APPROVED",
        });
        user = { id, company_id };
      }
      if (role === "warehouse_owner") owner = user;
    }
    let created = 0;
    for (const site of catalog) {
      const name = site.name + " (Demo)";
      const warehouse_id =
        (
          await db.one(
            "SELECT id FROM warehouses WHERE name=? AND company_id=?",
            [name, owner.company_id],
          )
        )?.id ??
        (await db.insert("warehouses", {
          name,
          location: site.location,
          company_id: owner.company_id,
          photo: photo.parse(images[site.name]),
          details: "Demo warehouse for local ordering tests.",
          status: "APPROVED",
        }));
      for (const [title, category, price, available, minimum] of site.items) {
        const productName = title + " (Demo)";
        if (
          await db.one(
            "SELECT id FROM products WHERE warehouse_id=? AND name=?",
            [warehouse_id, productName],
          )
        )
          continue;
        const c = await db.one(
          "SELECT id FROM categories WHERE name=? AND status='APPROVED'",
          [category],
        );
        if (!c) throw Error("Missing category " + category);
        const id = await db.insert("products", {
          name: productName,
          warehouse_id,
          price,
          minimum,
          category_id: c.id,
          photo: photo.parse(images[title]),
        });
        await move(
          db,
          { id, available: 0, reserved: 0 },
          owner.id,
          "OPENING",
          available,
        );
        created++;
      }
    }
    return { productsAdded: created, priced: await addDemoRates(db, owner) };
  });
}

const weights = [
  [50, 10.66, 300, 20],
  [25, 10, 25, 5],
  [12, 1, 2, 3],
];
export async function addDemoRates(db, owner) {
  let updated = 0;
  for (const [j, site] of catalog.entries()) {
    for (const [i, [name, , price, , minimum]] of site.items.entries()) {
      const row = await db.one(
        "SELECT p.id,p.price,p.minimum FROM products p JOIN warehouses w ON w.id=p.warehouse_id WHERE w.company_id=? AND w.name=? AND p.name=? FOR UPDATE",
        [owner.company_id, site.name + " (Demo)", name + " (Demo)"],
      );
      if (!row || row.price !== price || row.minimum !== minimum) continue;
      if (
        (await db.one(
          "SELECT product_id FROM product_units WHERE product_id=?",
          [row.id],
        )) ||
        (await db.one("SELECT id FROM price_tiers WHERE product_id=?", [
          row.id,
        ]))
      )
        continue;
      const tiers =
        j === 0 && i === 0
          ? [
              { units: 100, price: 340 },
              { units: 300, price: 330 },
              { units: 500, price: 320 },
            ]
          : [
              { units: minimum * 3, price: Math.floor(price * 0.96) },
              { units: minimum * 6, price: Math.floor(price * 0.92) },
            ];
      await savePricing(db, row.id, {
        price,
        minimum,
        tiers,
        unit_kg: weights[j][i],
      });
      updated++;
    }
  }
  return updated;
}
