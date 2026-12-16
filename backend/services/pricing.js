import { z } from "zod";
import { money, qty, check, str } from "../validation.js";
export const pricing = {
  unit_kg: money.nullish(),
  tiers: z
    .array(z.object({ units: qty, price: money }))
    .max(20)
    .optional(),
};
export async function savePricing(db, pid, { price, minimum, tiers, unit_kg }) {
  const steps =
    tiers ??
    (await db.query("SELECT units,price FROM price_tiers WHERE product_id=?", [
      pid,
    ]));
  let from = minimum,
    previous = price;
  for (const tier of steps.sort((a, b) => a.units - b.units)) {
    check(
      tier.units > from && tier.price < previous,
      400,
      "Each price break must increase units and lower the price",
    );
    from = tier.units;
    previous = tier.price;
  }
  if (tiers) {
    await db.query("DELETE FROM price_tiers WHERE product_id=?", [pid]);
    for (const step of steps)
      await db.insert("price_tiers", { product_id: pid, ...step });
  }
  if (unit_kg !== undefined) {
    await db.query("DELETE FROM product_units WHERE product_id=?", [pid]);
    if (unit_kg) await db.insert("product_units", { product_id: pid, unit_kg });
  }
}
export async function prices(db, products) {
  if (!products.length) return products;
  const ids = products.map((p) => p.id);
  const rows = await db.query(
    "SELECT product_id,units,price FROM price_tiers WHERE product_id IN (" +
      ids.map(() => "?") +
      ") ORDER BY units",
    ids,
  );
  for (const p of products) p.tiers = rows.filter((r) => r.product_id === p.id);
  return products;
}
export async function quote(db, p, n) {
  const tier = await db.one(
    "SELECT price FROM price_tiers WHERE product_id=? AND units<=? ORDER BY units DESC LIMIT 1",
    [p.id, n],
  );
  const unit = await db.one(
    "SELECT unit_kg FROM product_units WHERE product_id=?",
    [p.id],
  );
  return {
    price: tier?.price ?? p.price,
    hundredths: unit ? Math.round(unit.unit_kg * 100) * n : null,
  };
}
const checkout = z.object({
  method: z.enum(["SELF_PICKUP", "TRANSPORT"]),
  contact: str,
  phone: z.string().regex(/^\+?[0-9]{7,15}$/),
  required_date: z.iso.date().optional(),
  destination: str.optional(),
  address: z.string().trim().min(1).max(500).optional(),
  weight: qty.optional(),
});
export async function saveCheckout(
  db,
  user,
  body,
  order_id,
  warehouse_id,
  calculated,
  plannedCheckout=false,
) {
  const data = checkout.parse(body);
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  if (data.required_date)
    check(data.required_date >= today, 400, "Choose today or a future date");
  const weight = calculated == null ? (plannedCheckout ? null : data.weight) : Math.ceil(calculated / 100);
  if (data.method === "TRANSPORT") {
    check(
      data.address && data.destination && (weight || plannedCheckout),
      400,
      "Enter city, delivery address and shipment weight",
    );
    if (weight != null) qty.parse(weight);
  }
  const site = await db.one(
    "SELECT w.name AS site_name,w.location AS pickup,c.name AS seller_name FROM warehouses w JOIN companies c ON w.company_id=c.id WHERE w.id=?",
    [warehouse_id],
  );
  await db.insert("checkouts", {
    order_id,
    ...site,
    // Legacy VARCHAR column is non-null. An empty value means no customer deadline.
    required_date: "",
    ...data,
    buyer_name: user.company || user.name,
    weight: weight ?? null,
  });
}
