import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.js";
import { flush, truckDistance } from "../backend/services/cloud.js";
test("Outbox retries a failed shipment update and consumes success", async (t) => {
  const { db, client } = await setup(t);
  await client().get("/api/live").expect(401);
  await db.insert("event_outbox", { channel: "refresh", payload: "{}" });
  await flush(db, async () => {
    throw Error("Offline");
  });
  assert.equal((await db.one("SELECT attempts FROM event_outbox")).attempts, 1);
  await db.query("UPDATE event_outbox SET next_at=0");
  await flush(db, async () => {});
  assert.equal((await db.query("SELECT id FROM event_outbox")).length, 0);
});
test("Truck route rounds up to km with mocked Azure responses", async (t) => {
  const prev = process.env.AZURE_MAPS_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.AZURE_MAPS_KEY;
    else process.env.AZURE_MAPS_KEY = prev;
  });
  process.env.AZURE_MAPS_KEY = "example";
  assert.equal(
    await truckDistance("Aluva", "Kochi", async (url, opt) => {
      if (opt.method) assert.equal(JSON.parse(opt.body).travelMode, "truck");
      return {
        json: async () => ({
          features: [
            opt.method
              ? { properties: { type: "RoutePath", distanceInMeters: 23401 } }
              : { geometry: { coordinates: [76, 10] } },
          ],
        }),
      };
    }),
    24,
  );
});
