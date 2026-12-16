import { sessionCookie } from "../middleware.js";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { login, signup, str, check } from "../validation.js";
import { register, verify, hash } from "../services/auth.js";
export function auth(route, secret) {
  route("post", "/auth/register", null, ({ db, body }) =>
    register(db, signup.parse(body)),
  );

  route("post", "/auth/login", null, async ({ db, body, res, req }) => {
    const { email, password } = login.parse(body);
    const u = await db.one("SELECT * FROM users WHERE email=?", [email]);
    check(await verify(password, u?.password_hash), 401, "Invalid credentials");
    check(
      u.status === "APPROVED" &&
        (!u.company_id ||
          (await db.one(
            "SELECT id FROM companies WHERE id=? AND status='APPROVED'",
            [u.company_id],
          ))),
      403,
      "Registration awaiting approval or inactive",
    );
    const name = sessionCookie(req);
    const sid = randomUUID();
    await db.query("DELETE FROM login_sessions WHERE expires_at <= ?", [
      Date.now(),
    ]);
    await db.insert("login_sessions", {
      sid,
      user_id: u.id,
      expires_at: Date.now() + 28800000,
    });
    res.cookie(
      name,
      jwt.sign({ id: u.id, version: u.version }, secret, {
        expiresIn: "8h",
        jwtid: sid,
        audience: name,
      }),
      {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.COOKIE_SECURE === "true",
        maxAge: 28800000,
      },
    );
    return { id: u.id };
  });
  route("post", "/auth/logout", "*", async ({ user, db, res, req }) => {
    await db.query("DELETE FROM login_sessions WHERE sid=? AND user_id=?", [
      req.sessionId,
      user.id,
    ]);

    res.clearCookie(sessionCookie(req));
    return true;
  });
  route(
    "patch",
    "/auth/password",
    "*",
    async ({ user, db, body, res, req }) => {
      const { current, password } = z
        .object({
          current: login.shape.password,
          password: login.shape.password,
        })
        .parse(body);
      const u = await db.one(
        "SELECT password_hash FROM users WHERE id=? FOR UPDATE",
        [user.id],
      );
      check(
        await verify(current, u.password_hash),
        400,
        "Incorrect current password",
      );
      await db.query(
        "UPDATE users SET password_hash=?, version=version+1 WHERE id=?",
        [await hash(password), user.id],
      );
      res.clearCookie(sessionCookie(req));
      return true;
    },
  );
  route("get", "/me", "*", ({ user }) => user);
  route("patch", "/me", "*", ({ user, db, body }) =>
    db.update("users", user.id, { name: str.parse(body.name) }),
  );
  route(
    "get",
    "/companies/members",
    "warehouse_owner fleet_owner fleet_manager",
    ({ user, db }) =>
      db.query(
        "SELECT id,name,email,role,status FROM users WHERE company_id=?",
        [user.company_id],
      ),
  );
  route(
    "post",
    "/companies/members",
    "warehouse_owner fleet_owner",
    ({ user, db, body }) => {
      const roles =
        user.role === "warehouse_owner"
          ? ["warehouse_staff"]
          : ["fleet_manager", "driver"];
      return register(
        db,
        login
          .extend({
            name: str,
            role: z.enum(roles),
            driver: signup.shape.driver,
          })
          .parse(body),
        user,
      );
    },
  );
}
