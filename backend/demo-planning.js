import { database } from "./db.js";
import { catalog } from "./demo-catalog.js";
import { move } from "./services/inventory.js";
import { savePricing } from "./services/pricing.js";
if (
  process.env.NODE_ENV === "production" ||
  process.env.DB_HOST !== "mysql" ||
  process.env.DB_NAME !== "logitrack"
)
  throw Error("Local demo Compose database only");
const specs = [
  [65, 40, 12, "BUILDING"],
  [1200, 2, 2, "LONG"],
  [100, 60, 60, "BUILDING"],
  [45, 30, 12, "BUILDING"],
  [60, 40, 12, "FOOD"],
  [45, 30, 10, "FOOD"],
  [60, 40, 12, "FOOD"],
  [22, 15, 32, "FOOD"],
  [85, 55, 45, "GENERAL"],
  [50, 10, 10, "GENERAL"],
  [36, 24, 12, "GENERAL"],
  [60, 40, 28, "GENERAL"],
];
const spaces = [
  [1250, 250, 270],
  [300, 165, 165],
  [800, 230, 240],
  [240, 150, 150],
  [1050, 245, 250],
  [320, 175, 180],
];
const connection = database();
try {
  await connection.transaction(async (db) => {
    const owner = await db.one(
      "SELECT id,company_id FROM users WHERE email='owner@demo.logitrack.local' AND role='warehouse_owner' AND name='Demo Wholesale' FOR UPDATE",
    );
    if (!owner) throw Error("Load demo catalog first");
    let cement;
    for (const [j, site] of catalog.entries()) {
      const { id: warehouse_id } = await db.one(
        "SELECT id FROM warehouses WHERE company_id=? AND name=?",
        [owner.company_id, site.name + " (Demo)"],
      );
      for (const [i, [title]] of site.items.entries()) {
        const p = await db.one(
          "SELECT * FROM products WHERE warehouse_id=? AND name=?",
          [warehouse_id, title + " (Demo)"],
        );
        if (!p) continue;
        if (!j && !i) cement = p;
        await addSpec(p.id, 4 * j + i, j + 1);
      }
      if (
        j &&
        cement &&
        !(await db.one(
          "SELECT id FROM products WHERE warehouse_id=? AND name=?",
          [warehouse_id, cement.name],
        ))
      ) {
        const { category_id, name, photo, minimum } = cement;
        const price = j === 1 ? 335 : 340;
        const id = await db.insert("products", {
          warehouse_id,
          category_id,
          name,
          photo,
          minimum,
          price,
        });
        await move(
          db,
          { id, available: 0, reserved: 0 },
          owner.id,
          "OPENING",
          j === 1 ? 200 : 300,
        );
        await savePricing(db, id, {
          price,
          unit_kg: 50,
          minimum,
          tiers: [{ units: 100, price: price - 5 }],
        });
        await addSpec(id, 0, j + 1);
      }
    }
    async function addSpec(product_id, index, pack_days) {
      if (
        await db.one("SELECT product_id FROM cargo_specs WHERE product_id=?", [
          product_id,
        ])
      )
        return;
      const [length_cm, width_cm, height_cm, material] = specs[index];
      await db.insert("cargo_specs", {
        product_id,
        sku: "DEMO-" + index,
        length_cm,
        width_cm,
        height_cm,
        material,
        pack_days,
      });
    }
    for (const [i, [length_cm, width_cm, height_cm]] of spaces.entries()) {
      const d = await db.one(
        "SELECT d.id FROM drivers d JOIN users u ON u.id=d.id LEFT JOIN load_spaces s ON s.driver_id=d.id WHERE u.email=? AND d.plate=? AND s.driver_id IS NULL",
        ["driver" + (i + 1) + "@demo.logitrack.local", "DEMO-KL-0" + (i + 1)],
      );
      if (d)
        await db.insert("load_spaces", {
          driver_id: d.id,
          length_cm,
          width_cm,
          height_cm,
          materials: "BUILDING,GENERAL,FOOD,FRAGILE" + (i === 0 ? ",LONG" : ""),
        });
    }
  });
} finally {
  await connection.close();
}
