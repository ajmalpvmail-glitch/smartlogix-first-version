import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setup, driver } from "./helpers.js";
import { seedDemo } from "../backend/demo.js";
import { catalog, accounts } from "../backend/demo-catalog.js";
test("demo customers see approved stock, rerunning preserves adjustments", async (t) => {
  const { db, client } = await setup(t);
  const passwords = Object.fromEntries(
    accounts.map((a) => [a.key, randomUUID()]),
  );
  const images = {};
  for (const site of catalog) {
    images[site.name] = driver.photo;
    for (const [name, cat] of site.items) {
      images[name] = driver.photo;
      if (!(await db.one("SELECT id FROM categories WHERE name=?", [cat])))
        await db.insert("categories", { name: cat });
    }
  }
  assert.equal((await seedDemo(db, { passwords, images })).productsAdded, 12);
  const c = client();
  await c
    .post("/api/auth/login")
    .send({ email: accounts[1].email, password: passwords.customer1 })
    .expect(201);
  assert.equal((await c.get("/api/warehouses")).body.data.length, 3);
  const products = (await c.get("/api/products")).body.data;
  assert.equal(products.length, 12);
  const cement = products.find((p) => p.name.startsWith("Cement"));
  assert.equal(cement.unit_kg, 50);
  assert.equal(cement.tiers.at(-1).price, 320);
  await db.update("products", products[0].id, { available: 7 });
  assert.equal((await seedDemo(db, { passwords, images })).productsAdded, 0);
  assert.equal(
    (
      await db.one("SELECT available FROM products WHERE id=?", [
        products[0].id,
      ])
    ).available,
    7,
  );
  assert.equal((await db.query("SELECT id FROM movements")).length, 12);
});
