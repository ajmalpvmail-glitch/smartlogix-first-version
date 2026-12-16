import test from "node:test";
import assert from "node:assert/strict";
import { setup, password, driver } from "./helpers.js";
import { estimate } from "../backend/services/drivers.js";
test("estimate uses optional minimum, weight and specific rates", () => {
  assert.equal(estimate({ rates: [] }, { distance: 5 }), null);
  const d = {
    rates: [{ product: "Rice", price: 12 }],
    per_km: 8,
    per_kg: 2,
    minimum: 100,
  };
  assert.equal(estimate(d, { distance: 2, weight: 1 }), 100);
  assert.equal(estimate(d, { distance: 10, weight: 10, product: "rice" }), 140);
});
test("registration, approval, online status and route filters", async (t) => {
  const { client, db, add } = await setup(t),
    c = await add("customer"),
    d = client();
  const input = {
    email: "test@example.org",
    name: "New",
    role: "driver",
    password,
    driver,
  };
  const {
    body: {
      data: { id },
    },
  } = await d.post("/api/auth/register").send(input).expect(201);
  await d.post("/api/auth/login").send(input).expect(403);
  await db.update("users", id, { status: "APPROVED" });
  await d.post("/api/auth/login").send(input).expect(201);
  const find = async (q) =>
    (await c.get("/api/drivers").query(q).expect(200)).body.data;
  assert.equal((await find({})).length, 0);
  await d
    .patch("/api/drivers/me")
    .send({ online: true, rates: [], destinations: "Delhi", per_km: 10 })
    .expect(200);
  assert.equal(
    (await find({ pickup: "pune", distance: 25, destination: "Delhi" }))[0]
      .estimate,
    250,
  );
  for (const q of [
    { weight: 501 },
    { destination: "Mumbai" },
    { vehicle: "Truck" },
  ])
    assert.equal((await find(q)).length, 0);
});

test("availability toggles without touching rates and profile edits preserve availability", async (t) => {
  const { add } = await setup(t),
    driver = await add("driver"),
    buyer = await add("customer");
  const path = "/api/drivers/me";
  await buyer.patch(path).send({ online: true }).expect(403);
  await driver.patch(path).send({ online: "no" }).expect(400);
  await driver
    .patch(path)
    .send({ rates: [{ product: "Rice", price: 30 }] })
    .expect(200);
  await driver.patch(path).send({ online: true }).expect(200);
  await driver.patch(path).send({ bio: "Test" }).expect(200);
  const result = (await buyer.get("/api/drivers").expect(200)).body.data;
  assert.equal(result.length, 1);
  assert.equal(result[0].rates[0].price, 30);
  await driver.patch(path).send({ online: false }).expect(200);
  assert.equal((await buyer.get("/api/drivers")).body.data.length, 0);
});
