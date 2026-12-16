import { check, id } from "../validation.js";
export async function product(db, pid) {
  const p = await db.one(
    "SELECT p.*,w.company_id,w.status AS warehouse_status,c.status AS company_status,k.status AS category_status FROM products p JOIN warehouses w ON w.id=p.warehouse_id JOIN companies c ON c.id=w.company_id JOIN categories k ON k.id=p.category_id WHERE p.id=? FOR UPDATE",
    [id.parse(pid)],
  );
  check(p, 404, "Product not found");
  return p;
}
export async function move(
  db,
  p,
  actor,
  reason,
  available_delta,
  reserved_delta = 0,
) {
  const available = p.available + available_delta,
    reserved = p.reserved + reserved_delta;
  check(available >= 0 && reserved >= 0, 409, "Insufficient stock");
  await db.update("products", p.id, { available, reserved });
  await db.insert("movements", {
    product_id: p.id,
    actor,
    reason,
    available_delta,
    reserved_delta,
  });
  return { available, reserved };
}
