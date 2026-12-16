import jwt from "jsonwebtoken";
import { check } from "./validation.js";
import { identity } from "./services/auth.js";
export function sessionCookie(req) {
  const tabId = req.get("X-Tab-Id");

  if (!tabId) return "session";

  check(
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      tabId,
    ),
    400,
    "Invalid tab ID",
  );

  return `session_${tabId}`;
}
export async function authenticate(db, req, secret, roles) {
  const name = sessionCookie(req);
  let claims;
  try {
    claims = jwt.verify(req.cookies[name], secret, {
      algorithms: ["HS256"],
      audience: name,
    });
  } catch {
    check(false, 401, "Sign in required");
  }
  check(
    claims.jti &&
      (await db.one(
        "SELECT sid FROM login_sessions WHERE sid=? AND user_id=? AND expires_at>?",
        [claims.jti, claims.id, Date.now()],
      )),
    401,
    "Session expired",
  );
  req.sessionId = claims.jti;
  const user = await db.one(identity, [claims.id]);
  check(user && user.version === claims.version, 401, "Session expired");
  check(
    user.status === "APPROVED" &&
      (!user.company_id || user.company_status === "APPROVED"),
    403,
    "Account or company awaiting approval or inactive",
  );
  check(roles === "*" || roles.split(" ").includes(user.role));
  return user;
}
export function errors(err, req, res, next) {
  if (err.name === "ZodError")
    return res.status(400).json({
      error: err.issues
        .map((i) => i.path.join(".") + " " + i.message)
        .join(", "),
    });
  if (err.code === "ER_DUP_ENTRY" || err.message.includes("UNIQUE constraint"))
    return res.status(409).json({ error: "Record already exists" });
  const status = err.status || 500;
  if (status >= 500) console.error(err.code || err.name);
  res
    .status(status)
    .json({ error: status >= 500 ? "Request failed" : err.message });
}
