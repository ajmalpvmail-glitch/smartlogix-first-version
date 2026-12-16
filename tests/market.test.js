import test from "node:test";
import assert from "node:assert/strict";
import { setup, store } from "./helpers.js";
test("warehouse approval, listing visibility, tenant isolation and stock history", async (t) => {
  const ctx = await setup(t);
  const { owner, pid } = await store(ctx);
  const customer = await ctx.add("customer");
  assert.equal(
    (await customer.get("/api/products?q=Rice")).body.data.length,
    1,
  );
  await customer
    .post("/api/inventory/" + pid)
    .send({ delta: 2 })
    .expect(403);
  await (
    await ctx.add("warehouse_owner", null)
  )
    .get("/api/inventory/" + pid)
    .expect(403);
  await owner
    .post("/api/inventory/" + pid)
    .send({ delta: -11 })
    .expect(409);
  await owner
    .post("/api/inventory/" + pid)
    .send({ delta: 2 })
    .expect(201);
  assert.equal((await owner.get("/api/inventory/" + pid)).body.data.length, 2);
});
