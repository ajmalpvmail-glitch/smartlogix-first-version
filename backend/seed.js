import { database } from "./db.js";
import { login } from "./validation.js";
import { hash } from "./services/auth.js";
const db = database();
try {
  const { email, password } = login.parse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  await db.transaction(async (s) => {
    const existing = await s.one("SELECT role FROM users WHERE email=?", [
      email,
    ]);
    if (existing && existing.role !== "admin")
      throw Error("Choose an unused admin email");
    if (!existing)
      await s.insert("users", {
        name: "Platform Admin",
        email,
        password_hash: await hash(password),
        role: "admin",
        status: "APPROVED",
      });
    for (const name of [
      "Food grains",
      "Construction",
      "Packaging",
      "General goods",
    ])
      if (!(await s.one("SELECT id FROM categories WHERE name=?", [name])))
        await s.insert("categories", { name });
  });
} finally {
  await db.close();
}
