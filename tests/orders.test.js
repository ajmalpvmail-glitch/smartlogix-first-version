import test from "node:test";
import assert from "node:assert/strict";
import { setup, store } from "./helpers.js";
test("atomic reservation, negotiation, completion and cancellation", async (t) => {
  const ctx = await setup(t),
    { owner, pid } = await store(ctx),
    a = await ctx.add("customer"),
    b = await ctx.add("customer");
  const buy = (c, quantity) =>
    c.post("/api/orders").send({ items: [{ product_id: pid, quantity }] });
  await buy(a, 2).expect(400);
  const results = await Promise.all([buy(a, 7), buy(b, 7)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const buyer = results[0].status === 201 ? a : b;
  const path =
    "/api/orders/" + results.find((r) => r.status === 201).body.data.id;
  await buyer.patch(path).send({ status: "ACCEPTED" }).expect(409);
  await owner.patch(path).send({ total: 125 }).expect(200);
  await buyer.patch(path).send({ status: "ACCEPTED" }).expect(200);
  for (const status of ["PROCESSING", "READY_FOR_PICKUP", "COMPLETED"])
    await owner.patch(path).send({ status }).expect(200);
  const other = await buy(a, 3).expect(201);
  await a
    .patch("/api/orders/" + other.body.data.id)
    .send({ status: "CANCELLED" })
    .expect(200);
  const p = await ctx.db.one("SELECT * FROM products WHERE id=?", [pid]);
  assert.equal(p.available, 3);
  assert.equal(p.reserved, 0);
  assert.equal(
    (await buyer.get("/api/orders")).body.data.at(-1).offers.length,
    2,
  );
});
