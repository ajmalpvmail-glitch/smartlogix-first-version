import test from "node:test";
import assert from "node:assert/strict";
import { setup, store } from "./helpers.js";
test("dashboard totals are scoped to company and role", async (t) => {
  const ctx = await setup(t);
  const { owner } = await store(ctx);
  const overview = async (c) =>
    (await c.get("/api/dashboard").expect(200)).body.data;
  assert.equal((await overview(owner)).products, 1);
  assert.equal((await overview(await ctx.add("customer"))).products, 1);
  assert.equal((await overview(await ctx.add("driver"))).completed, 0);
  const company = await ctx.db.insert("companies", {
    name: "Fleet",
    kind: "fleet_owner",
    status: "APPROVED",
  });
  assert.equal(
    (await overview(await ctx.add("fleet_manager", company))).drivers,
    0,
  );
});
