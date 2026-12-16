import { database } from "../backend/db.js";
import { migrate } from "../backend/migration.js";
import test from "node:test";
import assert from "node:assert/strict";
import { setup, store } from "./helpers.js";
test("order to booking, dispatch, completion and review", async (t) => {
  let external;
  if (
    process.env.RUN_MYSQL === "yes" &&
    process.env.DB_NAME === "logitrack_test"
  ) {
    process.env.DB_ENGINE = "mysql";
    external = database();
    t.after(() => external.close());
    await migrate(external);
    await migrate(external);
    assert.equal((await external.one("SELECT COUNT(*) AS n FROM users")).n, 0);
  }
  const ctx = await setup(t, external),
    { owner, pid } = await store(ctx),
    a = await ctx.add("customer"),
    b = await ctx.add("customer"),
    d = await ctx.add("driver");
  await d.patch("/api/drivers/me").send({ online: true }).expect(200);
  const checkout = {
    contact: "Test Buyer",
    phone: "0000000000",
    destination: "Mumbai",
    address: "Example street",
    weight: 200,
    required_date: "2099-01-01",
    method: "TRANSPORT",
  };
  const create = async () =>
    (
      await a
        .post("/api/orders")
        .send({ items: [{ product_id: pid, quantity: 5 }], checkout })
        .expect(201)
    ).body.data.id;
  const order_id = await create();
  const book = (c, oid = order_id) =>
    c
      .post("/api/transport")
      .send({
        order_id: oid,
        driver_id: d.uid,
        pickup_date: checkout.required_date,
        weight: 1,
        agreed: 500,
      });
  const advance = (status, oid = order_id) =>
    owner.patch("/api/orders/" + oid).send({ status });
  await book(a).expect(409);
  await advance("ACCEPTED").expect(200);
  await book(b).expect(403);
  const tid = (await book(a).expect(201)).body.data.id;
  await book(a).expect(409);
  const trip = (await d.get("/api/trips")).body.data[0];
  assert.equal(trip.weight, 200);
  assert.equal(trip.contact, checkout.contact);
  assert.equal((await b.get("/api/trips")).body.data.length, 0);
  const step = (status) => d.patch("/api/trips/" + tid).send({ status });
  await step("ACCEPTED").expect(200);
  await step("STARTED").expect(409);
  await advance("PROCESSING").expect(200);
  await advance("READY_FOR_PICKUP").expect(200);
  await advance("COMPLETED").expect(409);
  await step("STARTED").expect(200);
  await advance("CANCELLED").expect(409);
  await step("COMPLETED").expect(200);
  await step("COMPLETED").expect(409);
  const order = (await a.get("/api/orders")).body.data[0];
  assert.equal(order.status, "COMPLETED");
  assert.equal(order.booking.id, tid);
  assert.equal(order.events.at(-1).activity, "Delivered");
  assert.equal(
    (await ctx.db.one("SELECT reserved FROM products WHERE id=?", [pid]))
      .reserved,
    0,
  );
  await a.post("/api/reviews").send({ trip_id: tid, stars: 5 }).expect(201);
  assert.ok((await d.get("/api/notifications")).body.data.length);
  assert.equal((await b.get("/api/notifications")).body.data.length, 0);
  const next = await create();
  await advance("ACCEPTED", next).expect(200);
  const other = (await book(a, next)).body.data.id;
  await d
    .patch("/api/trips/" + other)
    .send({ status: "REJECTED" })
    .expect(200);
  await book(a, next).expect(201);
  await advance("CANCELLED", next).expect(200);
  assert.equal((await d.get("/api/trips")).body.data[0].status, "CANCELLED");
});
