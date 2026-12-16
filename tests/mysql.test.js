import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../backend/db.js";
import { migrate } from "../backend/migration.js";
import { setup, store } from "./helpers.js";
test(
  "MySQL InnoDB race and migration replay",
  {
    skip:
      process.env.DB_NAME !== "logitrack_test" ||
      process.env.RUN_MYSQL !== "yes",
  },
  async (t) => {
    process.env.DB_ENGINE = "mysql";
    const db = database();
    t.after(() => db.close());
    await migrate(db);
    await migrate(db);
    assert.equal(
      (await db.one("SELECT COUNT(*) AS n FROM users")).n,
      0,
      "Use a fresh test schema",
    );
    const ctx = await setup(t, db);
    const { pid } = await store(ctx);
    const buy = (c) =>
      c.post("/api/orders").send({ items: [{ product_id: pid, quantity: 6 }] });
    const a = await ctx.add("customer"),
      b = await ctx.add("customer");
    const results = await Promise.all([buy(a), buy(b)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const row = await db.one(
      "SELECT available,reserved FROM products WHERE id=?",
      [pid],
    );
    assert.equal(row.available, 4);
    assert.equal(row.reserved, 6);
  },
);
