import {
  latest,
  lockOrder,
  record,
  prepareOrderChange,
} from "./fulfillment.js";
import { quote, saveCheckout } from "./pricing.js";
import { z } from "zod";
import { check, qty, id, money } from "../validation.js";
import { product, move } from "./inventory.js";
const offer = z.object({
  total: money,
  message: z.string().max(500).optional(),
});
export async function place({ db, user, body, plannedCheckout=false }) {
  const lines = z
    .array(z.object({ product_id: id, quantity: qty }))
    .min(1)
    .max(50)
    .parse(body.items);
  check(
    new Set(lines.map((i) => i.product_id)).size === lines.length,
    400,
    "Combine duplicate items",
  );
  let warehouse_id,
    cents = 0,
    weight = 0;
  for (const line of lines.sort((a, b) => a.product_id - b.product_id)) {
    const p = await product(db, line.product_id);
    warehouse_id ??= p.warehouse_id;
    check(
      [p.status, p.warehouse_status, p.company_status, p.category_status].every(
        (s) => s === "APPROVED",
      ),
      409,
      "Listing unavailable",
    );
    check(
      p.warehouse_id === warehouse_id && line.quantity >= p.minimum,
      400,
      "Use one warehouse and meet minimum quantities",
    );
    await move(db, p, user.id, "RESERVE", -line.quantity, line.quantity);
    line.name = p.name;
    const q = await quote(db, p, line.quantity);
    line.price = q.price;
    weight =
      weight == null || q.hundredths == null ? null : weight + q.hundredths;
    cents += Math.round(line.price * 100) * line.quantity;
  }
  check(
    body.listed_total === undefined ||
      Math.round(money.parse(body.listed_total) * 100) === cents,
    409,
    "Price changed. Refresh and review your order.",
  );
  const proposal = offer.parse({ ...body, total: body.total ?? cents / 100 });
  const order_id = await db.insert("orders", {
    customer_id: user.id,
    warehouse_id,
    total: proposal.total,
    proposer: user.id,
  });
  if (body.checkout !== undefined)
    await saveCheckout(db, user, body.checkout, order_id, warehouse_id, weight, plannedCheckout);
  for (const line of lines)
    await db.insert("order_items", { order_id, ...line });
  await db.insert("offers", { order_id, actor: user.id, ...proposal });
  await record(db, user.id, order_id, null, "Order placed");
  return { id: order_id };
}
export async function change({ db, user, params, body }) {
  const order_id = id.parse(params.id);
  const o = await lockOrder(db, order_id);
  const buyer = o.customer_id === user.id,
    seller = user.company_id === o.company_id,
    owner = seller && user.role === "warehouse_owner",
    admin = user.role === "admin";
  check(buyer || seller || admin);
  const planned = await db.one(
    "SELECT phase FROM shipment_plans WHERE id=? FOR UPDATE",
    [order_id],
  );
  if (planned)
    check(
      ["PENDING", "NEGOTIATING"].includes(o.status) &&
        body.method === undefined,
      409,
      "Use the shipment plan to change this order",
    );
  const open = ["PENDING", "NEGOTIATING"].includes(o.status);
  if (body.method === "SELF_PICKUP") {
    check(buyer);
    const trip = await latest(db, order_id, true);
    check(
      ["ACCEPTED", "PROCESSING", "READY_FOR_PICKUP"].includes(o.status) &&
        (!trip || ["CANCELLED", "REJECTED"].includes(trip.status)),
      409,
      "Cannot switch an active booking",
    );
    const result = await db.query(
      "UPDATE checkouts SET method='SELF_PICKUP',destination=NULL,address=NULL WHERE order_id=? AND method='TRANSPORT'",
      [order_id],
    );
    check(result.affectedRows, 409, "No transport checkout");
    await record(db, user.id, order_id, null, "Self pickup selected");
    return true;
  }
  if (body.total !== undefined) {
    check(
      open && (buyer || owner) && buyer !== (o.proposer === o.customer_id),
      409,
      "Wait for the other party",
    );
    const input = offer.parse(body);
    await db.insert("offers", { order_id, actor: user.id, ...input });
    await record(db, user.id, order_id, null, "New price offer");
    return db.update("orders", order_id, {
      status: "NEGOTIATING",
      proposer: user.id,
      total: input.total,
    });
  }
  const status = body.status;
  const next = {
    ACCEPTED: "PROCESSING",
    PROCESSING: "READY_FOR_PICKUP",
    READY_FOR_PICKUP: "COMPLETED",
  };
  const cancelling =
    status === "CANCELLED" &&
    (open || !!next[o.status]) &&
    (admin || owner || (buyer && open));
  const accepting =
    open &&
    status === "ACCEPTED" &&
    (owner || buyer) &&
    buyer !== (o.proposer === o.customer_id);
  check(
    cancelling ||
      accepting ||
      (seller && next[o.status] && status === next[o.status]),
    409,
    "Invalid order transition",
  );
  if (planned && status === "CANCELLED")
    await db.update("shipment_plans", o.id, { phase: "CANCELLED" });
  await prepareOrderChange(db, o, user, status);
  return db.update("orders", order_id, { status });
}
