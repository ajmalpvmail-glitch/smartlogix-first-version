import test from "node:test";
import assert from "node:assert/strict";
import { recommend, distribute, classes } from "../backend/services/cargo.js";
const cargo = [
  [100, 50, 65, 40, 12],
  [50, 12, 600, 2, 2],
  [40, 25, 50, 35, 12],
  [500, 3, 20, 10, 8],
].map(([quantity, unit_kg, length_cm, width_cm, height_cm]) => ({
  quantity,
  unit_kg,
  length_cm,
  width_cm,
  height_cm,
  material: "BUILDING",
  pack_days: 2,
}));
test("reference order, additional packing, long items and volume", () => {
  const a = recommend(cargo, 150);
  assert.equal(a.units, 690);
  assert.equal(a.kg, 8100);
  assert.equal(a.gross, 8250);
  assert.equal(a.options[0].capacity, 10000);
  assert.ok(!a.options.some((x) => x.capacity === 5000));
  assert.equal(
    recommend([{ ...cargo[0], quantity: 162 }]).options.find(
      (x) => x.capacity === 2000,
    ).count,
    5,
  );
  assert.equal(
    distribute([{ ...cargo[0], material: "CHILLED" }], classes, 5000),
    null,
  );
  assert.equal(
    distribute([{ ...cargo[0], height_cm: 170 }], [classes[0]], 5000),
    null,
  );
  assert.equal(
    recommend([{ ...cargo[0], length_cm: 1200 }]).options[0].capacity,
    20000,
  );
});
