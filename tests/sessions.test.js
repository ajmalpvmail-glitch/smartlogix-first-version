import test from "node:test";
import { randomUUID } from "node:crypto";
import { setup, password } from "./helpers.js";
test("shared cookies isolate tabs and logout revokes only the selected login", async (t) => {
  const { add, client, db } = await setup(t),
    account = await add("customer");
  const { email } = await db.one("SELECT email FROM users WHERE id=?", [
    account.uid,
  ]);
  const browser = client(),
    a = randomUUID(),
    b = randomUUID();
  const login = (tab) =>
    browser
      .post("/api/auth/login")
      .set("X-Tab-Id", tab)
      .send({ email, password })
      .expect(201);
  const me = (tab) => browser.get("/api/me").set("X-Tab-Id", tab);
  const first = await login(a);
  const cookie = first.headers["set-cookie"][0].split(";")[0];
  await me(b).expect(401);
  await me("invalid").expect(400);
  await login(b);
  await me(a).expect(200);
  await me(b).expect(200);
  await browser.post("/api/auth/logout").set("X-Tab-Id", a).expect(201);
  await client()
    .get("/api/me")
    .set("X-Tab-Id", a)
    .set("Cookie", cookie)
    .expect(401);
  await me(b).expect(200);
  await login(a);
  await browser
    .patch("/api/auth/password")
    .set("X-Tab-Id", b)
    .send({ current: password, password: randomUUID() })
    .expect(200);
  await me(a).expect(401);
});
