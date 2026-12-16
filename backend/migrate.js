import { database } from "./db.js";
import { migrate } from "./migration.js";
const db = database();
try {
  await migrate(db);
} finally {
  await db.close();
}
