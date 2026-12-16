import { readdir, readFile } from "node:fs/promises";
export async function migrate(db) {
  const dir = new URL("./migrations/", import.meta.url);
  await db.query(
    "CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(100) PRIMARY KEY)",
  );
  for (const name of (await readdir(dir)).sort()) {
    if (await db.one("SELECT name FROM migrations WHERE name=?", [name]))
      continue;
    let sql = await readFile(new URL(name, dir), "utf8");
    sql = sql.replace(
      /PRIMARY KEY,/g,
      "PRIMARY KEY, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,",
    );
    if (db.local)
      sql = sql
        .replaceAll("INT AUTO_INCREMENT PRIMARY KEY", "INTEGER PRIMARY KEY")
        .replaceAll(" ON UPDATE CURRENT_TIMESTAMP", "")
        .replace(/,\s*INDEX \w+\([^)]+\)/g, "");
    for (const stmt of sql.split(";"))
      if (stmt.trim()) await db.query(stmt.trim());
    await db.insert("migrations", { name });
  }
}
