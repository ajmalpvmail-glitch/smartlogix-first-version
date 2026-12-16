import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { check, driver } from "../validation.js";
const derive = promisify(scrypt);
export async function hash(password, salt = randomBytes(16).toString("hex")) {
  return (
    salt +
    ":" +
    (
      await derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
    ).toString("hex")
  );
}
export async function verify(password, stored) {
  const actual = await hash(password, stored?.split(":")[0]);
  return !!stored && timingSafeEqual(Buffer.from(actual), Buffer.from(stored));
}
export async function register(db, input, owner) {
  const { email, password, name, role } = input;
  let company_id = owner?.company_id ?? null;
  if (!owner && role !== "driver") {
    check(input.company, 400, "Company name required");
    company_id = await db.insert("companies", {
      name: input.company,
      kind: role,
    });
  }
  const id = await db.insert("users", {
    name,
    email,
    role,
    company_id,
    password_hash: await hash(password),
    status: owner && role !== "driver" ? "APPROVED" : "PENDING",
  });
  if (role === "driver")
    await db.insert("drivers", { id, ...driver.parse(input.driver) });
  return { id };
}
export const identity =
  "SELECT u.id,u.name,u.role,u.email,u.company_id,u.version,u.status,c.status AS company_status,c.name AS company FROM users u LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?";
