import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.js";
test("only completed trips count and only the booking customer reviews once", async (t) => {
  const { add } = await setup(t),
    d = await add("driver"),
    c = await add("customer"),
    other = await add("customer");
  await d
    .patch("/api/drivers/me")
    .send({ online: true, rates: [] })
    .expect(200);
  const {
    body: {
      data: { id },
    },
  } = await c
    .post("/api/transport")
    .send({
      driver_id: d.uid,
      pickup: "Pune",
      destination: "Mumbai",
      cargo: "Rice",
      weight: 200,
      agreed: 500,
    })
    .expect(201);
  const profile = async () => (await c.get("/api/drivers")).body.data[0];
  const review = (u) =>
    u.post("/api/reviews").send({ trip_id: id, stars: 5, feedback: "Good" });
  await review(c).expect(403);
  assert.equal((await profile()).history.length, 0);
  await d
    .patch("/api/trips/" + id)
    .send({ status: "COMPLETED" })
    .expect(409);
  for (const status of ["ACCEPTED", "STARTED", "COMPLETED"])
    await d
      .patch("/api/trips/" + id)
      .send({ status })
      .expect(200);
  await review(other).expect(403);
  await review(c).expect(201);
  await review(c).expect(409);
  const p = await profile();
  assert.equal(p.rating, 5);
  assert.equal(p.history.length, 1);
  assert.ok(p.history[0].duration >= 0);
});
