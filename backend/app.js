import { updates } from "./controllers/updates.js";
import { procurement } from "./controllers/procurement.js";
import { inbox } from "./controllers/inbox.js";
import { market } from "./controllers/market.js";
import { orders } from "./controllers/orders.js";
import { drivers } from "./controllers/drivers.js";
import { trips } from "./controllers/trips.js";
import { admin } from "./controllers/admin.js";
import { dashboard } from "./controllers/dashboard.js";
import express from "express";
import cookies from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { authenticate, errors } from "./middleware.js";
import { auth } from "./controllers/auth.js";
export function app(db, secret = process.env.JWT_SECRET) {
  if (!secret || secret.length < 32)
    throw Error("Set JWT_SECRET to at least 32 random characters");
  const api = express();
  api.use(helmet(), cookies(), express.json({ limit: "1mb" }));
  api.get("/health", (_, res) => res.json({ status: "ok" }));
  api.get("/ready", async (_, res) => {
    try {
      await db.query("SELECT id FROM users LIMIT 1");
      res.json({ status: "ready" });
    } catch {
      res.sendStatus(503);
    }
  });
  api.use(
    "/api/auth",
    rateLimit({
      limit: 60,
      windowMs: 60000,
      message: { error: "Try again in a minute" },
    }),
  );
  function route(method, path, roles, handler) {
    api[method]("/api" + path, async (req, res) => {
      res.set("Cache-Control", "no-store");
      const data = await db.transaction(async (db) => {
        const user = roles ? await authenticate(db, req, secret, roles) : null;
        return handler({
          db,
          user,
          req,
          body: req.body || {},
          params: req.params,
          query: req.query,
          res,
        });
      });
      res
        .status(method === "post" ? 201 : 200)
        .json({ data: data?.affectedRows !== undefined ? true : data });
    });
  }
  auth(route, secret);
  updates(route);
  procurement(route);
  inbox(route);
  market(route);
  orders(route);
  drivers(route);
  trips(route);
  admin(route);
  dashboard(route);
  api.use((req, res) => res.status(404).json({ error: "Not found" }));
  api.use(errors);
  return api;
}
