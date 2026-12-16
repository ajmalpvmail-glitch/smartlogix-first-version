import test from "node:test";
import assert from "node:assert/strict";
import { setup, store, driver } from "./helpers.js";
const input = {
  name: "Cement",
  photo: driver.photo,
  price: 400,
  category_id: 1,
  minimum: 1,
  unit_kg: 50,
  spec: {
    sku: "OPC-50",
    material: "BUILDING",
    length_cm: 65,
    width_cm: 40,
    height_cm: 12,
    pack_days: 1,
  },
};
test("three depots supply 1000 bags in a single transaction", async (t) => {
  const ctx = await setup(t),
    { owner } = await store(ctx),
    buyer = await ctx.add("customer");
  let product_id;
  for (const [i, stock] of [400, 350, 250].entries()) {
    const warehouse_id = (
      await owner
        .post("/api/warehouses")
        .send({ name: "Depot " + i, location: "Pune", photo: driver.photo })
        .expect(201)
    ).body.data.id;
    await ctx.db.update("warehouses", warehouse_id, { status: "APPROVED" });
    const p = await owner
      .post("/api/products")
      .send({
        ...input,
        warehouse_id,
        available: stock,
        spec: { ...input.spec, pack_days: i + 1 },
      })
      .expect(201);
    product_id ??= p.body.data.id;
  }
  const body = {
    items: [{ product_id, quantity: 1000 }],
    autosource: true,
    destination: "Mumbai",
    mode: "COMBINED",
    checkout: {
      method: "TRANSPORT",
      destination: "Mumbai",
      address: "Test",
      contact: "A",
      phone: "0000000000",
    },
  };
  const { sites, choices } = (
    await buyer.post("/api/procurement/preview").send(body).expect(201)
  ).body.data;
  assert.deepEqual(
    sites.map((s) => s.summary.kg),
    [20000, 17500, 12500],
  );
  assert.equal(new Set(choices.COMBINED.legs.map((l) => l.day)).size, 1);
  assert.equal(new Set(choices.PARTIAL.legs.map((l) => l.day)).size, 3);
  body.signature = sites.map((s) =>
    s.items.map((i) => [
      i.product_id,
      i.quantity,
      i.price,
      i.unit_kg,
      i.length_cm,
      i.width_cm,
      i.height_cm,
    ]),
  );
  await buyer.post("/api/procurement").send(body).expect(201);
  await buyer.post("/api/procurement").send(body).expect(409);
  assert.equal((await buyer.get("/api/orders")).body.data.length, 3);
});
