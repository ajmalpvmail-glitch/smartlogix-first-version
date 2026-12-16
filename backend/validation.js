import { z } from "zod";
export const str = z.string().trim().min(1).max(120),
  id = z.coerce.number().int().positive().max(2147483647),
  qty = z.number().int().positive().max(1000000),
  money = z.number().positive().max(99999999).multipleOf(0.01);
export const photo = z
  .string()
  .max(700000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/);
export function check(ok, status = 403, message = "Access denied") {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export const driver = z.object({
  phone: z.string().regex(/^\+?[0-9]{7,15}$/),
  photo,
  location: str,
  vehicle: str,
  plate: str.max(30),
  capacity: qty,
});
export const login = z.object({
  email: z.email().max(200).toLowerCase(),
  password: z.string().min(10).max(128),
});
export const signup = login.extend({
  name: str,
  role: z.enum(["warehouse_owner", "customer", "fleet_owner", "driver"]),
  company: str.optional(),
  driver: driver.optional(),
});
