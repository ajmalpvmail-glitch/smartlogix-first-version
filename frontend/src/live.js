import { useEffect } from "react";
import { get } from "./ui";
export function useLive(uid) {
  useEffect(() => {
    if (!uid) return;
    let stopped = false,
      conn;
    async function start() {
      const { signal } = await get("/live");
      if (!signal || stopped) return;
      const { HubConnectionBuilder } = await import("@microsoft/signalr");
      if (stopped) return;
      conn = new HubConnectionBuilder()
        .withUrl(signal.url, {
          accessTokenFactory: async () =>
            (await get("/live")).signal.accessToken,
        })
        .withAutomaticReconnect()
        .build();
      conn.on("Refresh", () =>
        window.dispatchEvent(new Event("smartlogix:update")),
      );
      await conn.start();
    }
    start().catch(() => {});
    return () => {
      stopped = true;
      conn?.stop();
    };
  }, [uid]);
}
