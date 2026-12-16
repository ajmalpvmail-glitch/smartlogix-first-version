import test from "node:test";
import { setup, password } from "./helpers.js";
test("registration requires approval, blocks admin signup and revokes sessions", async (t) => {
  const { db, client } = await setup(t),
    c = client(),
    data = {
      name: "Test",
      email: "owner@test.in",
      password,
      company: "Example",
    };
  await c.get("/api/me").expect(401);
  await c
    .post("/api/auth/register")
    .send({ ...data, role: "admin" })
    .expect(400);
  await c
    .post("/api/auth/register")
    .send({ ...data, role: "warehouse_owner" })
    .expect(201);
  await c.post("/api/auth/login").send(data).expect(403);
  for (const table of ["users", "companies"])
    await db.update(table, 1, { status: "APPROVED" });
  await c.post("/api/auth/login").send(data).expect(201);
  await c.get("/api/me").expect(200);
  await c
    .post("/api/companies/members")
    .send({ ...data, email: "other@test.in", role: "fleet_manager" })
    .expect(400);
  await c.post("/api/auth/logout").expect(201);
  await c.get("/api/me").expect(401);
  await c.post("/api/auth/login").send(data).expect(201);
  await c
    .patch("/api/auth/password")
    .send({ current: password, password: password + "2" })
    .expect(200);
  await c.get("/api/me").expect(401);
  await c.post("/api/auth/login").send(data).expect(401);
  await c
    .post("/api/auth/login")
    .send({ ...data, password: password + "2" })
    .expect(201);
  await c.get("/ready").expect(200);
});
