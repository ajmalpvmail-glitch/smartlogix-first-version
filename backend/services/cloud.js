import jwt from "jsonwebtoken";
import { check } from "../validation.js";
const env = process.env;
export function signalConfig() {
  if (!env.SIGNALR_ENDPOINT || !env.SIGNALR_KEY) return null;
  const url = new URL("/client/?hub=smartlogix", env.SIGNALR_ENDPOINT).href;
  return {
    url,
    accessToken: jwt.sign({}, env.SIGNALR_KEY, {
      audience: url,
      expiresIn: "30m",
    }),
  };
}
export async function enqueue(db, event) {
  const channels = [];
  if (env.SIGNALR_ENDPOINT && env.SIGNALR_KEY) channels.push("refresh");
  if (
    env.SERVICE_BUS_CONNECTION &&
    env.SERVICE_BUS_QUEUE &&
    event.activity === "Order placed"
  )
    channels.push("warehouse");
  if (
    env.COMMUNICATION_CONNECTION &&
    env.EMAIL_SENDER &&
    env.ENABLE_NOTIFICATION_EMAIL === "true"
  )
    channels.push("email");
  if (
    env.BLOB_CONNECTION &&
    env.BLOB_CONTAINER &&
    event.order_id &&
    (/invoice available/i.test(event.activity) ||
      event.activity.startsWith("Final weight verified"))
  )
    channels.push("archive");
  for (const channel of channels)
    await db.insert("event_outbox", {
      channel,
      payload: JSON.stringify(event),
    });
}
async function publish(db, job) {
  const event = JSON.parse(job.payload);
  if (job.channel === "refresh") {
    const url = new URL("/api/v1/hubs/smartlogix", env.SIGNALR_ENDPOINT).href;
    const token = jwt.sign({}, env.SIGNALR_KEY, {
      audience: url,
      expiresIn: "2m",
    });
    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ target: "Refresh", arguments: [] }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error("Refresh failed");
  }
  if (job.channel === "warehouse") {
    const { ServiceBusClient } = await import("@azure/service-bus");
    const client = new ServiceBusClient(env.SERVICE_BUS_CONNECTION);
    try {
      await client
        .createSender(env.SERVICE_BUS_QUEUE)
        .sendMessages({ messageId: "sl-" + job.id, body: event });
    } finally {
      await client.close();
    }
  }
  if (job.channel === "email") {
    const { EmailClient } = await import("@azure/communication-email");
    const client = new EmailClient(env.COMMUNICATION_CONNECTION);
    for (const id of event.to) {
      const user = await db.one(
        "SELECT email FROM users WHERE id=? AND status='APPROVED'",
        [id],
      );
      if (!user || user.email.endsWith(".local")) continue;
      const poll = await client.beginSend({
        senderAddress: env.EMAIL_SENDER,
        recipients: { to: [{ address: user.email }] },
        content: {
          subject: "SmartLogix shipment update",
          plainText: [
            event.order_id ? "ORD-" + event.order_id : "",
            event.trip_id ? "TRP-" + event.trip_id : "",
            event.activity,
          ].join(" "),
        },
      });
      if ((await poll.pollUntilDone()).status !== "Succeeded")
        throw Error("Email not delivered");
    }
  }
  if (job.channel === "archive") {
    const { BlobServiceClient } = await import("@azure/storage-blob");
    const container = BlobServiceClient.fromConnectionString(
      env.BLOB_CONNECTION,
    ).getContainerClient(env.BLOB_CONTAINER);
    const oid = event.order_id;
    if (event.activity.startsWith("Final weight")) {
      const pic = await db.one(
        "SELECT photo FROM packing_evidence WHERE order_id=?",
        [oid],
      );
      if (pic) {
        const [prefix, data] = pic.photo.split(",");
        await container
          .getBlockBlobClient("packing/" + oid + "-" + job.id)
          .uploadData(Buffer.from(data, "base64"), {
            blobHTTPHeaders: { blobContentType: prefix.slice(5, -7) },
          });
      }
    } else {
      const order = await db.one(
        "SELECT o.id,o.total,o.created_at,c.buyer_name,c.seller_name FROM orders o JOIN checkouts c ON c.order_id=o.id WHERE o.id=? AND o.status='COMPLETED'",
        [oid],
      );
      if (!order) return;
      const items = await db.query(
        "SELECT name,price,quantity FROM order_items WHERE order_id=?",
        [oid],
      );
      const charges = await db.query(
        "SELECT t.id,t.agreed FROM trips t JOIN order_trips x ON x.trip_id=t.id WHERE x.order_id=? AND t.status='COMPLETED'",
        [oid],
      );
      const invoice = {
        invoice: "INV-" + oid,
        currency: "INR",
        order,
        items,
        charges,
        total:
          Math.round(
            charges.reduce((n, t) => n + t.agreed, order.total) * 100,
          ) / 100,
      };
      await container
        .getBlockBlobClient("invoices/INV-" + oid + ".json")
        .uploadData(Buffer.from(JSON.stringify(invoice)), {
          blobHTTPHeaders: { blobContentType: "application/json" },
        });
    }
  }
}
export async function flush(db, deliver = publish) {
  for (let i = 0; i < 20; i++) {
    const job = await db.transaction(async (tx) => {
      const row = await tx.one(
        "SELECT * FROM event_outbox WHERE next_at<=? AND attempts<8 ORDER BY id LIMIT 1 FOR UPDATE",
        [Date.now()],
      );
      if (row)
        await tx.update("event_outbox", row.id, {
          next_at: Date.now() + 300000,
          attempts: row.attempts + 1,
        });
      return row;
    });
    if (!job) return;
    try {
      await deliver(db, job);
      await db.query("DELETE FROM event_outbox WHERE id=?", [job.id]);
    } catch {
      console.error("Delivery retry scheduled", job.channel, job.id);
    }
  }
}
export async function truckDistance(origin, destination, send = fetch) {
  if (!env.AZURE_MAPS_KEY) return null;
  const headers = {
    "subscription-key": env.AZURE_MAPS_KEY,
    "Content-Type": "application/json",
  };
  const point = async (text, pointIndex) => {
    const url = new URL(
      "https://atlas.microsoft.com/geocode?api-version=2025-01-01&top=1",
    );
    url.searchParams.set("query", text);
    const res = await send(url, { headers, signal: AbortSignal.timeout(4500) });
    const coordinates = (await res.json()).features?.[0]?.geometry?.coordinates;
    check(coordinates, 422, "Location not found");
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates },
      properties: { pointType: "waypoint", pointIndex },
    };
  };
  const features = await Promise.all([point(origin, 0), point(destination, 1)]);
  const res = await send(
    "https://atlas.microsoft.com/route/directions?api-version=2025-01-01",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "FeatureCollection",
        features,
        travelMode: "truck",
        routeOutputOptions: ["routePath"],
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  const data = await res.json();
  const route = (
    data.features ??
    data.alternativeRoutes?.[0]?.features ??
    []
  ).find((f) => f.properties?.type === "RoutePath");
  check(
    route?.properties?.distanceInMeters > 0,
    422,
    "No truck route returned",
  );
  return Math.ceil(route.properties.distanceInMeters / 1000);
}
