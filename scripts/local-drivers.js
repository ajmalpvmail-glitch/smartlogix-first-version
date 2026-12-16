import { chromium } from "playwright-core";
import { readFileSync, appendFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const base = "http://127.0.0.1:18081/api";
const file = ".env.demo";
const config = parseEnv(readFileSync(file, "utf8"));
const samples = [
  ["Arun K", "Aluva", "Truck", 25000, 38, 2200, "Cement", 40],
  ["Maya R", "Aluva", "Pickup", 1500, 18, 550],
  ["Nikhil V", "Kochi", "Truck", 12000, 32, 1500, "Rice", 30],
  ["Asha P", "Kochi", "Van", 1000, 16, 450],
  ["Kiran S", "Thrissur", "Truck", 18000, 35, 1800],
  ["Dev M", "Thrissur", "Pickup", 2000, 20, 650],
];
async function request(path, method = "GET", body, cookie) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
  });
  if (!response.ok) throw Error(path + " failed (" + response.status + ")");
  return {
    data: (await response.json()).data,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}
async function session(email, password, fn) {
  const { cookie } = await request("/auth/login", "POST", { email, password });
  const api = async (path, method, body) =>
    (await request(path, method, body, cookie)).data;
  try {
    return await fn(api);
  } finally {
    await api("/auth/logout", "POST");
  }
}
await session(
  process.env.ADMIN_EMAIL,
  process.env.ADMIN_PASSWORD,
  async (admin) => {
    assert.equal((await admin("/me")).role, "admin");
    const users = await admin("/admin/users");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 220, height: 220 },
      });
      for (const [
        i,
        [name, location, vehicle, capacity, per_km, minimum, product, rate],
      ] of samples.entries()) {
        const key = "driver" + (i + 1),
          email = key + "@demo.logitrack.local",
          plate = "DEMO-KL-0" + (i + 1);
        const existing = users.find((u) => u.email === email);
        let password = config[key + "_PASSWORD"];
        if (existing) {
          assert.ok(
            password &&
              existing.role === "driver" &&
              existing.plate === plate &&
              existing.status === "APPROVED",
            "Existing account conflict. No changes made to that account.",
          );
        } else {
          if (!password) {
            password = randomBytes(18).toString("base64url");
            appendFileSync(
              file,
              "\n" +
                key +
                "_EMAIL=" +
                email +
                "\n" +
                key +
                "_PASSWORD=" +
                password +
                "\n",
            );
          }
          const color = [
            "#1c5ca8",
            "#9a4524",
            "#23705a",
            "#703e97",
            "#ad354c",
            "#116980",
          ][i];
          await page.setContent(
            "<style>body{margin:0;background:linear-gradient(135deg," +
              color +
              ",#14264b);height:100vh;display:grid;place-content:center;text-align:center;color:white;font:600 80px Segoe UI,sans-serif}small{font-size:18px;letter-spacing:4px}</style>" +
              name
                .split(" ")
                .map((w) => w[0])
                .join("") +
              "<small>DEMO</small>",
          );
          const photo =
            "data:image/png;base64," +
            (await page.screenshot()).toString("base64");
          const {
            data: { id },
          } = await request("/auth/register", "POST", {
            email,
            password,
            name: name + " (Demo)",
            role: "driver",
            driver: {
              plate,
              photo,
              phone: "000000000" + (i + 1),
              location,
              vehicle,
              capacity,
            },
          });
          await admin("/admin/users/" + id, "PATCH", { status: "APPROVED" });
        }
        await session(email, password, async (driver) => {
          assert.equal((await driver("/me")).role, "driver");
          if (!existing)
            await driver("/drivers/me", "PATCH", {
              online: true,
              per_km,
              minimum,
              rates: product ? [{ product, price: rate }] : [],
              bio: "Demo driver for local tests. Phone number is a placeholder. Do not call.",
            });
          const [profile] = await driver("/drivers");
          assert.equal(profile.plate, plate);
          console.log(
            key,
            profile.location,
            profile.vehicle,
            profile.capacity,
            profile.online ? "online" : "offline",
          );
        });
      }
    } finally {
      await browser.close();
    }
  },
);
await session(
  config.customer1_EMAIL,
  config.customer1_PASSWORD,
  async (customer) => {
    const all = await customer("/drivers");
    const visible = all.filter((d) => /^DEMO-KL-0[1-6]$/.test(d.plate));
    console.log("Demo drivers in customer search:", visible.length);
    for (const d of visible) {
      const params = new URLSearchParams({
        pickup: d.location,
        weight: d.capacity,
        vehicle: d.vehicle,
        distance: 100,
      });
      const hits = await customer("/drivers?" + params);
      assert.ok(hits.some((h) => h.id === d.id && h.estimate > 0));
    }
    console.log("Filtered searches and estimates verified");
  },
);
