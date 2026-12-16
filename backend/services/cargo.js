import { z } from "zod";
import { check, qty } from "../validation.js";
const dimension = z.number().int().min(1).max(5000);
const dims = {
  length_cm: dimension,
  width_cm: dimension,
  height_cm: dimension,
};
export const materials = [
  "GENERAL",
  "FOOD",
  "BUILDING",
  "LONG",
  "FRAGILE",
  "CHILLED",
];
export const spec = z.object({
  // The original NOT NULL catalog uses zero for an unmeasured dimension.
  length_cm: dimension.optional().default(0),
  width_cm: dimension.optional().default(0),
  height_cm: dimension.optional().default(0),
  unit_type: z.string().trim().min(1).max(32).default("Unit"),
  sku: z.string().trim().min(1).max(80).toUpperCase(),
  material: z.enum(materials),
  pack_days: z.number().int().min(0).max(365).optional().default(-1),
});
export const space = z.object({
  ...dims,
  materials: z.array(z.enum(materials)).min(1).max(materials.length),
});
export async function setSpec(db, pid, data) {
  if (data.spec) {
    await db.query("DELETE FROM cargo_specs WHERE product_id=?", [pid]);
    const {unit_type = "Unit", ...dims} = data.spec;
    await db.insert("cargo_specs", { product_id: pid, ...dims });
    await db.query("DELETE FROM product_packs WHERE product_id=?", [pid]);
    await db.insert("product_packs", {product_id:pid, unit_type});
  }
}
export function incomplete(i) {
  return !(i.unit_kg > 0 && i.length_cm > 0 && i.width_cm > 0 && i.height_cm > 0)
    || i.pack_days == null || i.pack_days < 0;
}
const margin = Number(process.env.LOAD_MARGIN_PERCENT ?? 10);
if (!Number.isFinite(margin) || margin < 0 || margin >= 100)
  throw Error("LOAD_MARGIN_PERCENT must be between 0 and 100 (exclusive upper bound)");
export const usable = n => Math.floor(n * (100 - margin) / 100);
export const classes = [
  [750, 250, 160, 100],
  [2000, 320, 175, 180],
  [4000, 500, 200, 200],
  [5000, 500, 210, 215],
  [10000, 750, 240, 245],
  [15000, 950, 245, 255],
  [20000, 1200, 245, 260],
  [25000, 1250, 250, 270],
  [30000, 1350, 250, 275],
].map(([capacity, length_cm, width_cm, height_cm]) => ({
  capacity,
  length_cm,
  width_cm,
  height_cm,
  materials: materials.filter((m) => m !== "CHILLED"),
}));
const volume = (x) => x.length_cm * x.width_cm * x.height_cm;
export const round = (n) => Math.round(n * 100) / 100;
export function summarize(items, packing = 0) {
  const units = items.reduce((a, i) => a + i.quantity, 0);
  const kg =
    items.reduce((a, i) => a + Math.round(i.unit_kg * 100) * i.quantity, 0) /
    100;
  const spaceCm = items.reduce((a, i) => a + volume(i) * i.quantity, 0);
  return {
    margin,
    types: items.length,
    units,
    kg,
    packing,
    gross: round(kg + packing),
    m3: spaceCm / 1e6,
    days: Math.max(...items.map((i) => i.pack_days)),
  };
}
export function fits(v, i) {
  const allowed = Array.isArray(v.materials)
    ? v.materials
    : v.materials.split(",");
  return (
    allowed.includes(i.material) &&
    i.length_cm <= v.length_cm &&
    i.width_cm <= v.width_cm &&
    i.height_cm <= v.height_cm
  );
}
// Pack whole selling units, longest first. Retain each unit's declared orientation.
// Mixed loads use a volume bound and require physical verification at loading.
export function distribute(items, vehicles, gross) {
  if (items.some(incomplete)) return null;
  const base = summarize(items).kg;
  if (!base || gross < base) return null;
  const bins = vehicles.map((v) => ({
    vehicle: v,
    remaining: usable(volume(v)),
    net: 0,
    items: [],
  }));
  for (const item of [...items].sort(
    (a, b) => b.length_cm - a.length_cm || volume(b) - volume(a),
  )) {
    let left = item.quantity;
    for (const bin of bins) {
      const v = bin.vehicle;
      if (!fits(v, item)) continue;
      const grid =
        Math.floor(v.length_cm / item.length_cm) *
        Math.floor(v.width_cm / item.width_cm) *
        Math.floor(v.height_cm / item.height_cm);
      const n = Math.min(
        left,
        grid,
        Math.floor(bin.remaining / volume(item)),
        Math.floor(
          ((usable(v.capacity) * base) / gross - bin.net + 1e-8) / item.unit_kg,
        ),
      );
      if (n <= 0) continue;
      bin.items.push({ ...item, quantity: n });
      bin.remaining -= volume(item) * n;
      bin.net = round(bin.net + n * item.unit_kg);
      left -= n;
      if (!left) break;
    }
    if (left) return null;
  }
  return bins
    .filter((b) => b.items.length)
    .map((b) => ({
      vehicle: b.vehicle,
      items: b.items,
      weight: Math.ceil(round((b.net * gross) / base)),
    }));
}
export function recommend(items, packing = 0) {
  if (items.some(incomplete)) return {
    pending:true, options:[], types:items.length,
    units:items.reduce((n,i)=>n+i.quantity,0),
    days:items.some(i=>i.pack_days==null || i.pack_days<0) ? null : Math.max(...items.map(i=>i.pack_days)),
    gross:null, kg:null, m3:null
  };
  const summary = summarize(items, packing);
  const options = [];
  for (const vehicle of classes) {
    const v = items.some((i) => i.material === "CHILLED")
      ? { ...vehicle, materials: ["CHILLED", "FOOD"] }
      : vehicle;
    if (items.some((i) => !fits(v, i))) continue;
    const count = distribute(items, Array(100).fill(v), summary.gross)?.length;
    if (count)
      options.push({
        capacity: v.capacity,
        count,
        refrigerated: v !== vehicle,
        length_cm: v.length_cm,
      });
  }
  options.sort((a, b) => a.count - b.count || a.capacity - b.capacity);
  return { ...summary, options };
}
