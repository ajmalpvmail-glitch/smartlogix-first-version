import { app } from "@azure/functions";
app.timer("packingReminders", {
  schedule: "0 */5 * * * *",
  handler: async () => {
    const { SMARTLOGIX_API_ORIGIN, PACKING_TIMER_SECRET } = process.env;
    const url = new URL("/api/internal/reminders", SMARTLOGIX_API_ORIGIN);
    if (url.protocol !== "https:" || !(PACKING_TIMER_SECRET?.length >= 32))
      throw Error("Configure HTTPS and timer secret");
    const result = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer " + PACKING_TIMER_SECRET },
      signal: AbortSignal.timeout(25000),
    });
    if (!result.ok) throw Error("Reminder callback failed");
  },
});
