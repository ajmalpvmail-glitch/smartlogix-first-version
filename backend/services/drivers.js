import { z } from "zod";
import { qty, str, money } from "../validation.js";
export const eligible =
  " FROM drivers d JOIN users u ON d.id=u.id LEFT JOIN companies c ON c.id=u.company_id WHERE u.status='APPROVED' AND (u.company_id IS NULL OR c.status='APPROVED') AND d.online=1";
const lower = (s) => s?.trim().toLowerCase();
export function matches(d, q) {
  return (
    (!q.pickup || lower(d.location) === lower(q.pickup)) &&
    (!q.vehicle || lower(d.vehicle) === lower(q.vehicle)) &&
    (!q.destination ||
      !d.destinations ||
      d.destinations.split(",").map(lower).includes(lower(q.destination))) &&
    (!q.weight || d.capacity >= q.weight)
  );
}
export function estimate(d, q) {
  const km =
    d.rates.find((r) => lower(r.product) === lower(q.product))?.price ??
    d.per_km;
  if (!km && !d.per_kg && !d.minimum) return null;
  if ((km && !q.distance) || (d.per_kg && !q.weight)) return null;
  return Math.max(
    d.minimum || 0,
    Math.round(
      ((km || 0) * (q.distance || 0) + (d.per_kg || 0) * (q.weight || 0)) * 100,
    ) / 100,
  );
}
export const filters = z.object({
  pickup: str.optional(),
  destination: str.optional(),
  vehicle: str.optional(),
  weight: z.coerce.number().pipe(qty).optional(),
  distance: z.coerce.number().positive().max(50000).optional(),
  product: str.optional(),
});
export const profile = z
  .object({
    online: z.boolean().transform(Number).optional(),
    bio: z.string().max(1000).optional(),
    destinations: z.string().trim().max(500).optional(),
    per_km: money.nullish(),
    per_kg: money.nullish(),
    minimum: money.nullish(),
    rates: z
      .array(z.object({ product: str, price: money }))
      .max(40)
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide a driver profile field",
  });
export async function enrich(db, d, q) {
  d.rates = await db.query(
    "SELECT product,price FROM rates WHERE driver_id=?",
    [d.id],
  );
  d.estimate = estimate(d, q);
  d.history = await db.query(
    "SELECT t.pickup,t.destination,t.completed,t.completed-t.started AS duration,t.vehicle,r.stars,r.feedback FROM trips t LEFT JOIN reviews r ON t.id=r.trip_id AND r.status='APPROVED' WHERE t.driver_id=? AND t.status='COMPLETED' ORDER BY t.completed DESC",
    [d.id],
  );
  const rated = d.history.filter((t) => t.stars);
  d.reviews = rated.length;
  d.rating = rated.length
    ? rated.reduce((s, t) => s + t.stars, 0) / rated.length
    : null;
  return d;
}
