import { app } from "./app.js";
import { database } from "./db.js";
import { startWorker } from "./controllers/updates.js";
if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
  const { default: insights } = await import("applicationinsights");
  insights.setup().start();
}
const db = database();
const timer = startWorker(db);
const server = app(db).listen(Number(process.env.PORT || 3000));
process.on("SIGTERM", () => {
  clearInterval(timer);
  server.close(() => db.close());
});
