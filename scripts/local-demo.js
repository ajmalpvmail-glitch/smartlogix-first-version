import { chromium } from "playwright-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as icons from "lucide-react";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
import { catalog, accounts } from "../backend/demo-catalog.js";
import assert from "node:assert/strict";

const file = ".env.demo";
if (!existsSync(file)) {
  const lines = accounts.map(
    ({ key, email }) =>
      key +
      "_EMAIL=" +
      email +
      "\n" +
      key +
      "_PASSWORD=" +
      randomBytes(18).toString("base64url"),
  );
  writeFileSync(file, lines.join("\n\n") + "\n", { flag: "wx", mode: 0o600 });
}
const config = parseEnv(readFileSync(file, "utf8"));
const passwords = Object.fromEntries(
  accounts.map(({ key }) => [key, config[key + "_PASSWORD"]]),
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const images = {};
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 360 } });
  let i = 0;
  for (const site of catalog) {
    for (const [label, , , , , icon] of [
      [site.name, null, null, null, null, "Warehouse"],
      ...site.items,
    ]) {
      const color = ["#164797", "#9c4918", "#24655f", "#694795", "#245879"][
        i++ % 5
      ];
      const svg = renderToStaticMarkup(
        createElement(icons[icon], { size: 110, strokeWidth: 1.3 }),
      );
      await page.setContent(
        "<style>body{background:linear-gradient(125deg," +
          color +
          ",#11223d);display:flex;flex-direction:column;justify-content:center;align-items:center;color:white;font:600 31px Segoe UI,sans-serif;gap:18px;height:100vh;margin:0}small{color:#d6e7ff;letter-spacing:4px;font:600 16px Segoe UI,sans-serif}</style><small>LOGITRACK &nbsp; / &nbsp; DEMO</small>" +
          svg +
          "<div>" +
          label.split(" • ")[0] +
          "</div>",
      );
      images[label] =
        "data:image/png;base64," + (await page.screenshot()).toString("base64");
    }
  }
} finally {
  await browser.close();
}
const script = `
 import {database} from './backend/db.js'
 import {seedDemo} from './backend/demo.js'
 if(process.env.DB_HOST!=='mysql'||process.env.DB_NAME!=='logitrack')throw Error("Only local LogiTrack Compose supported")
 let data=""
 for await(const part of process.stdin)data+=part
 const db=database()
 try{console.log(await seedDemo(db,JSON.parse(data)))}finally{await db.close()}
`;
const result = spawnSync(
  "docker",
  [
    "compose",
    "exec",
    "-T",
    "backend",
    "node",
    "--input-type=module",
    "-e",
    script,
  ],
  { input: JSON.stringify({ images, passwords }), encoding: "utf8" },
);
if (result.status !== 0)
  throw Error(
    result.error?.message ||
      result.stderr
        .split("\n")
        .filter((l) => l.length < 300)
        .join("\n"),
  );
console.log(result.stdout);
for (const a of accounts) {
  const base = "http://127.0.0.1:18081/api";
  const r = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: a.email, password: passwords[a.key] }),
  });
  assert.equal(r.status, 201);
  const headers = { cookie: r.headers.get("set-cookie").split(";")[0] };
  try {
    const get = async (path) =>
      (await (await fetch(base + path, { headers })).json()).data;
    assert.equal((await get("/me")).role, a.role);
    const w = await get("/warehouses?q=Demo&limit=100"),
      p = await get("/products?q=Demo&limit=100");
    assert.equal(
      w.filter((x) => catalog.some((site) => site.name + " (Demo)" === x.name))
        .length,
      3,
    );
    assert.equal(
      p.filter((x) =>
        catalog.some(
          (site) =>
            site.name + " (Demo)" === x.warehouse &&
            site.items.some(([title]) => x.name === title + " (Demo)"),
        ),
      ).length,
      12,
    );
    console.log(a.email, "verified 3 warehouses and 12 products");
  } finally {
    await fetch(base + "/auth/logout", { method: "POST", headers });
  }
}
