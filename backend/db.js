import mysql from "mysql2/promise";
import { DatabaseSync } from "node:sqlite";

export function database() {
  const local = process.env.DB_ENGINE === "sqlite";
  if (local && process.env.NODE_ENV === "production")
    throw Error("Production requires MySQL");
  const sqlite =
    local && new DatabaseSync(process.env.SQLITE_FILE || ":memory:");
  const pool =
    !local &&
    mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      decimalNumbers: true,
      allowPublicKeyRetrieval:
        process.env.DB_LOCAL_AUTH === "true" &&
        process.env.NODE_ENV !== "production" &&
        ["127.0.0.1", "localhost", "mysql"].includes(process.env.DB_HOST),
      ssl:
        process.env.DB_SSL === "true"
          ? { rejectUnauthorized: true }
          : undefined,
    });
  function session(conn) {
    async function query(sql, args = []) {
      if (!local)
        return (
          await (args.length ? conn.execute(sql, args) : conn.query(sql))
        )[0];
      const q = sqlite.prepare(sql.replace(/ FOR UPDATE/g, ""));
      if (q.columns().length) return q.all(...args);
      const r = q.run(...args);
      return { insertId: Number(r.lastInsertRowid), affectedRows: r.changes };
    }
    return {
      query,
      one: async (...args) => (await query(...args))[0],
      insert: async (table, obj) =>
        (
          await query(
            "INSERT INTO " +
              table +
              " (" +
              Object.keys(obj) +
              ") VALUES (" +
              Object.keys(obj).map(() => "?") +
              ")",
            Object.values(obj),
          )
        ).insertId,
      update: (table, id, obj) =>
        query(
          "UPDATE " +
            table +
            " SET " +
            Object.keys(obj).map((k) => k + "=?") +
            " WHERE id=?",
          [...Object.values(obj), id],
        ),
    };
  }
  let queue = Promise.resolve();
  async function run(fn) {
    const c = local ? sqlite : await pool.getConnection();
    const s = session(c);
    try {
      await s.query(local ? "BEGIN IMMEDIATE" : "START TRANSACTION");
      const data = await fn(s);
      await s.query("COMMIT");
      return data;
    } catch (e) {
      await s.query("ROLLBACK");
      throw e;
    } finally {
      if (!local) c.release();
    }
  }
  return {
    ...session(pool),
    local,
    transaction(fn) {
      if (!local) return run(fn);
      const result = queue.then(() => run(fn));
      queue = result.catch(() => {});
      return result;
    },
    close: () => (local ? sqlite.close() : pool.end()),
  };
}
