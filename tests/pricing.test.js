import test from "node:test";
import assert from "node:assert/strict";
import { setup, store, driver } from "./helpers.js";
export const checkout = {
  method: "TRANSPORT",
  contact: "Test Buyer",
  phone: "0000000000",
  required_date: "2099-03-01",
  destination: "Mumbai",
  address: "Test street",
};
test("price tiers, checkout validation and immutable order quote", async (t) => {
  const ctx = await setup(t),
    { owner, pid } = await store(ctx),
    buyer = await ctx.add("customer");
  const p = (await owner.get("/api/products")).body.data[0];
  const update = (tiers) =>
    owner.patch("/api/products/" + pid).send({ ...p, tiers, unit_kg: 2.25 });
  await update([{ units: 3, price: 19 }]).expect(400);
  await update([
    { units: 5, price: 19.25 },
    { units: 10, price: 18 },
  ]).expect(200);
  const buy = (n, details) =>
    buyer
      .post("/api/orders")
      .send({
        items: [{ product_id: pid, quantity: n, price: 1 }],
        checkout: details,
      });
  await buy(5, { ...checkout, required_date: "1999-01-01" }).expect(400);
  await buy(5, { ...checkout, weight: 1 }).expect(201);
  await buy(4, checkout).expect(201);
  await update([]).expect(200);
  const [a, b] = (await buyer.get("/api/orders")).body.data;
  assert.equal(a.total, 80);
  assert.equal(b.total, 96.25);
  assert.equal(b.items[0].price, 19.25);
  assert.equal(b.checkout.weight, 12);
  assert.equal(b.checkout.pickup, "Pune");
});
