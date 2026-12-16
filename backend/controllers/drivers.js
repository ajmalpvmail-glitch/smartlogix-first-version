import { space } from "../services/cargo.js";
import {
  profile,
  filters,
  enrich,
  matches,
  eligible,
} from "../services/drivers.js";
export function drivers(route) {
  route(
    "get",
    "/drivers",
    "customer driver fleet_owner fleet_manager admin",
    async ({ db, user, query }) => {
      const q = filters.parse(query);
      let rows;
      if (user.role === "customer")
        rows = await db.query("SELECT d.*,u.name" + eligible);
      else {
        const admin = user.role === "admin",
          self = user.role === "driver";
        rows = await db.query(
          "SELECT d.*,u.name,u.status FROM drivers d JOIN users u ON u.id=d.id" +
            (admin ? "" : self ? " WHERE d.id=?" : " WHERE u.company_id=?"),
          admin ? [] : [self ? user.id : user.company_id],
        );
      }
      const result = [];
      for (const d of rows)
        if (matches(d, q)) {
          d.space = await db.one(
            "SELECT * FROM load_spaces WHERE driver_id=?",
            [d.id],
          );
          result.push(await enrich(db, d, q));
        }
      return result;
    },
  );
  route("patch", "/drivers/space", "driver", async ({ db, user, body }) => {
    const input = space.parse(body);
    await db.one("SELECT id FROM drivers WHERE id=? FOR UPDATE", [user.id]);
    await db.query("DELETE FROM load_spaces WHERE driver_id=?", [user.id]);
    await db.insert("load_spaces", {
      driver_id: user.id,
      ...input,
      materials: input.materials.join(","),
    });
    return true;
  });
  route("patch", "/drivers/me", "driver", async ({ db, user, body }) => {
    const { rates, ...data } = profile.parse(body);
    if (Object.keys(data).length) await db.update("drivers", user.id, data);
    if (rates === undefined) return true;
    await db.query("DELETE FROM rates WHERE driver_id=?", [user.id]);
    for (const rate of rates)
      await db.insert("rates", { driver_id: user.id, ...rate });
    return true;
  });
}
