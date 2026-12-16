import test from "node:test";
import assert from "node:assert/strict";
import { setup, password } from "./helpers.js";
test("admin approves businesses, suspends drivers and handles complaints", async (t) => {
  const { client, add, db } = await setup(t),
    admin = await add("admin"),
    d = await add("driver"),
    c = client();
  const input = {
    name: "Customer",
    email: "shop@example.org",
    company: "Shop",
    role: "customer",
    password,
  };
  await c.post("/api/auth/register").send(input).expect(201);
  const company = (await admin.get("/api/admin/companies")).body.data[0];
  const update = (path, status) =>
    admin
      .patch("/api/admin/" + path)
      .send({ status })
      .expect(200);
  await update("companies/" + company.id, "APPROVED");
  await c.post("/api/auth/login").send(input).expect(201);
  await c.get("/api/admin/users").expect(403);
  const complaint = await c
    .post("/api/complaints")
    .send({ message: "Help" })
    .expect(201);
  await update("complaints/" + complaint.body.data.id, "RESOLVED");
  await update("users/" + d.uid, "SUSPENDED");
  await d.get("/api/me").expect(401);
  assert.equal((await admin.get("/api/admin/summary")).body.data.pending, 0);
  assert.equal((await db.query("SELECT * FROM audit_logs")).length, 3);
});
