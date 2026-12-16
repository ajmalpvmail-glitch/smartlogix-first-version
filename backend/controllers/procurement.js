import { packing } from "../services/packing.js";
import { preview, procure } from "../services/sourcing.js";
export function procurement(route) {
  route(
    "patch",
    "/orders/:id/packing",
    "customer warehouse_owner warehouse_staff admin",
    packing,
  );
  route("post", "/procurement/preview", "customer", preview);
  route("post", "/procurement", "customer", procure);
}
