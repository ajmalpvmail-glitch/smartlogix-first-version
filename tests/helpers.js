import { database } from "../backend/db.js";
import { migrate } from "../backend/migration.js";
import { app } from "../backend/app.js";
import { hash } from "../backend/services/auth.js";
import { randomUUID } from "node:crypto";
import request from "supertest";
export const password = randomUUID();
export const driver = {
  photo: "data:image/png;base64,AAAA",
  phone: "9876543210",
  plate: "KA01",
  vehicle: "Van",
  location: "Pune",
  capacity: 500,
};
export async function setup(t, external) {
  let db = external;
  if (!db) {
    process.env.DB_ENGINE = "sqlite";
    process.env.SQLITE_FILE = ":memory:";
    db = database();
    t.after(() => db.close());
    await migrate(db);
  }
  const api = app(db, randomUUID());
  const client = () => request.agent(api);
  const password_hash = await hash(password);
  async function add(role, company_id = null) {
    const email = randomUUID() + "@test.in";
    const id = await db.insert("users", {
      name: role,
      role,
      email,
      password_hash,
      company_id,
      status: "APPROVED",
    });
    if (role === "driver") await db.insert("drivers", { id, ...driver });
    const c = client();
    c.uid = id;
    await c.post("/api/auth/login").send({ email, password }).expect(201);
    return c;
  }
  return { db, add, client };
}
export async function store({ db, add }) {
  const company = await db.insert("companies", {
    name: "Test",
    kind: "warehouse_owner",
    status: "APPROVED",
  });
  const owner = await add("warehouse_owner", company);
  const { photo } = driver;
  const warehouse_id = (
    await owner
      .post("/api/warehouses")
      .send({ name: "Store", location: "Pune", photo })
      .expect(201)
  ).body.data.id;
  await db.update("warehouses", warehouse_id, { status: "APPROVED" });
  const category_id = await db.insert("categories", { name: "Grain" });
  const pid = (
    await owner
      .post("/api/products")
      .send({
        name: "Rice",
        warehouse_id,
        category_id,
        price: 20,
        unit_kg: 40,
        spec: {
          sku: "RICE",
          material: "FOOD",
          length_cm: 50,
          width_cm: 30,
          height_cm: 10,
          pack_days: 1,
        },
        minimum: 3,
        available: 10,
        photo,
      })
      .expect(201)
  ).body.data.id;
  return { owner, pid };
}
