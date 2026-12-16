import { payload, cargoFields } from "./Planning";
import { Packing } from "./Packing";
import { Fulfillment } from "./Fulfillment";
import { Checkout, Quantity, Rates, TierEditor } from "./Checkout";
import React, { useState } from "react";
import {
  Form,
  Badge,
  Dialog,
  Pager,
  Table,
  Records,
  photo,
  price,
  money,
  date,
  api,
  get,
} from "./ui";
import { MapPin, ShoppingCart } from "lucide-react";
export function Market({
  user,
  page,
  rows,
  load,
  act,
  params,
  setParams,
  extra,
}) {
  const products = page === "products",
    owner = user.role === "warehouse_owner",
    buyer = user.role === "customer";
  const [modal, open] = useState(null),
    [cart, put] = useState([]);
  const categories = extra.categories?.map((c) => [c.id, c.name]) || [];
  const path = "/" + page;
  const [tiers, setTiers] = useState([]);
  const edit = (r) => {
    setTiers(r?.tiers || []);
    open({
      title: (r ? "Edit " : "Add ") + (products ? "product" : "warehouse"),
      r: r || {},
      mode: "edit",
    });
  };
  const warehouses = extra.warehouses || [];
  const needsWarehouse = owner && products && !warehouses.length;
  const fields =
    products && modal?.mode !== "firstWarehouse"
      ? [
          ...(!modal?.r?.id
            ? [
                [
                  "warehouse_id",
                  "Warehouse",
                  warehouses.map((w) => [
                    w.id,
                    w.name + " (" + w.location + ")",
                  ]),
                ],
              ]
            : []),
          ["name", "Product name"],
          ["category_id", "Category", categories],
          price("price", "Unit price (₹)"),
          price("unit_kg", "Weight per packed unit (kg)", true),
          ...cargoFields,
          ["minimum", "Minimum units", "number"],
          ...(!modal?.r?.id
            ? [["available", "Opening stock", "number", false, 0]]
            : []),
          photo,
        ]
      : [
          ["name", "Warehouse name"],
          ["location", "City / address"],
          ["details", "Details", "textarea", true],
          photo,
        ];
  const close = () => open(null);
  const save = async (fn) => {
    await fn();
    close();
    load();
  };

  return (
    <>
      <div className="actions">
        {needsWarehouse ? (
          <article>
            <h2>Add your first warehouse</h2>
            <p>
              Each product needs a warehouse for its stock. You can add products
              while approval is pending. Customers will see them once the
              warehouse is approved.
            </p>
            <button
              onClick={() =>
                open({ title: "Add warehouse", mode: "firstWarehouse" })
              }
            >
              + Add warehouse
            </button>
          </article>
        ) : owner && products && !categories.length ? (
          <p>No active categories. Ask an admin to add a product category.</p>
        ) : (
          owner && (
            <button onClick={() => edit()}>
              + Add {products ? "product" : "warehouse"}
            </button>
          )
        )}
        {buyer && products && (
          <button
            disabled={!cart.length}
            onClick={() => open({ title: "Bulk request", mode: "cart" })}
          >
            <ShoppingCart size={16} />
            Review order ({cart.length})
          </button>
        )}
      </div>
      <div className="filter">
        <Form
          fields={[
            ["q", "Search by name or city", "text", true],
            ...(products
              ? [
                  ["category", "Category", categories, true],
                  [
                    "sort",
                    "Sort by",
                    [
                      ["price", "Lowest price"],
                      ["recent", "Newest"],
                    ],
                    true,
                  ],
                ]
              : []),
          ]}
          submit="Search"
          initial={params}
          save={setParams}
        />
      </div>
      <div className="grid">
        {rows.map((r) => (
          <article key={r.id} className="listing">
            <img src={r.photo} alt={r.name} />
            <div>
              <small>
                <MapPin size={14} /> {r.warehouse} {r.location}
              </small>
              <h2>{r.name}</h2>
              {!buyer && <Badge value={r.status} />}
              {products ? (
                <>
                  <p>
                    {r.category} · Minimum {r.minimum} units
                  </p>
                  <h3>{money(r.price)} / unit</h3>
                  <Rates p={r} />
                  {r.sku && (
                    <p>
                      {r.sku} · {r.unit_type || "Unit"} · {r.length_cm && r.width_cm && r.height_cm
                        ? (r.length_cm*r.width_cm*r.height_cm/1e6).toFixed(4)+" m³ · "+r.length_cm+" × "+r.width_cm+" × "+r.height_cm+" cm"
                        : "Dimensions pending"} · {r.pack_days == null ? "Packing time pending" : r.pack_days+" packing days"}
                    </p>
                  )}
                  <p className={r.available <= r.minimum ? "low" : ""}>
                    {r.available} available{" "}
                    {!buyer && " · " + r.reserved + " reserved"}{" "}
                    {r.available <= r.minimum && " · Low stock"}
                  </p>
                  {buyer ? (
                    <button
                      disabled={
                        (!r.sku && r.available < r.minimum) ||
                        cart.some((i) => i.id === r.id)
                      }
                      onClick={() => open({ mode: "add", title: r.name, r })}
                    >
                      {cart.some((i) => i.id === r.id)
                        ? "In order"
                        : "Add to order"}
                    </button>
                  ) : (
                    <button
                      className="secondary"
                      onClick={() =>
                        act(
                          async () =>
                            open({
                              mode: "stock",
                              r,
                              title: "Inventory · " + r.name,
                              history: await get("/inventory/" + r.id),
                            }),
                          false,
                        )
                      }
                    >
                      Manage stock
                    </button>
                  )}
                </>
              ) : (
                <p>{r.details}</p>
              )}
              {owner && r.status !== "REMOVED" && (
                <div className="actions">
                  <button className="link" onClick={() => edit(r)}>
                    Edit
                  </button>
                  <button
                    className="link danger"
                    onClick={() => {
                      if (confirm("Remove this listing?"))
                        act(() => api.delete(path + "/" + r.id));
                    }}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {!rows.length && <article className="empty">No listings found</article>}
      <Pager
        page={(params.page || 1) - 1}
        more={rows.length === 24}
        go={(p) => setParams({ ...params, page: p + 1 })}
      />
      {modal && (
        <Dialog title={modal.title} close={close}>
          {modal.mode === "firstWarehouse" && (
            <Form
              key="firstWarehouse"
              fields={fields}
              submit="Save warehouse"
              save={async (data) => {
                const response = await api.post("/warehouses", data);
                const warehouse_id = response.data.data.id;
                close();
                await load("Warehouse saved. Approval pending.");
                setTiers([]);
                if (categories.length)
                  open({
                    mode: "edit",
                    title: "Add product",
                    r: { warehouse_id },
                  });
              }}
            />
          )}
          {modal.mode === "edit" && (
            <Form
              initial={
                products && !modal.r.id && warehouses.length === 1
                  ? { warehouse_id: warehouses[0].id }
                  : modal.r
              }
              fields={fields}
              save={(data) =>
                save(() => {
                  const input = products
                    ? {
                        ...payload(data),
                        unit_kg: data.unit_kg ?? null,
                        tiers: tiers.map((t) => ({
                          units: Number(t.units),
                          price: Number(t.price),
                        })),
                      }
                    : data;
                  return modal.r.id
                    ? api.patch(path + "/" + modal.r.id, input)
                    : api.post(path, input);
                })
              }
            >
              {products && <TierEditor tiers={tiers} set={setTiers} />}
            </Form>
          )}
          {modal.mode === "stock" && (
            <>
              <Form
                fields={[
                  [
                    "delta",
                    "Units to add or subtract",
                    "number",
                    false,
                    -1000000,
                  ],
                ]}
                submit="Adjust stock"
                save={(data) =>
                  save(() => api.post("/inventory/" + modal.r.id, data))
                }
              />
              <h3>Stock movements</h3>
              <Table
                rows={modal.history.map((h) => ({
                  ...h,
                  when: date(h.created_at),
                }))}
                columns={[
                  "when",
                  "reason",
                  "available_delta",
                  "reserved_delta",
                ]}
              />
            </>
          )}
          {modal.mode === "add" && (
            <Quantity p={modal.r} {...{ cart, put, close }} />
          )}
          {modal.mode === "cart" && (
            <Checkout
              {...{ cart, put, close, user, load }}
              edit={(r) => open({ mode: "add", title: r.name, r })}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
export function Orders({ rows, user, act, load, focus }) {
  const buyer = user.role === "customer",
    admin = user.role === "admin",
    owner = user.role === "warehouse_owner";
  return (
    <Records
      focus={focus}
      rows={rows.map((r) => ({ ...r, reference: "ORD-" + r.id }))}
      render={(list) => (
        <div className="stack">
          {list.map((r) => {
            const open = ["PENDING", "NEGOTIATING"].includes(r.status),
              turn =
                open &&
                (buyer || owner) &&
                buyer !== (r.proposer === r.customer_id);
            const next = {
              ACCEPTED: "PROCESSING",
              PROCESSING: "READY_FOR_PICKUP",
              READY_FOR_PICKUP: "COMPLETED",
            }[r.status];
            const patch = (data) => api.patch("/orders/" + r.id, data);
            const step = (status, title) => (
              <button onClick={() => act(() => patch({ status }))}>
                {title || status.replaceAll("_", " ")}
              </button>
            );
            return (
              <article key={r.id}>
                <header>
                  <h2>
                    ORD-{r.id} · {r.warehouse}
                  </h2>
                  <Badge value={r.status} />
                </header>
                <p>
                  {r.customer} · {date(r.created_at)}
                </p>
                {r.items.map((i) => (
                  <p key={i.id}>
                    {i.name} · {i.quantity} × {money(i.price)}
                  </p>
                ))}
                {open && <h3>Current offer {money(r.total)}</h3>}
                {r.plan && <Packing {...{ r, user, load, act }} />}
                <Fulfillment {...{ r, buyer, load, act }} />
                <details>
                  <summary>Offer history ({r.offers.length})</summary>
                  {r.offers.map((o) => (
                    <p key={o.id}>
                      {o.actor === r.customer_id ? "Customer" : "Warehouse"} ·{" "}
                      {money(o.total)} · {o.message} · {date(o.created_at)}
                    </p>
                  ))}
                </details>
                <div className="actions">
                  {turn && step("ACCEPTED", "Accept offer")}
                  {!r.plan &&
                    !admin &&
                    !buyer &&
                    next &&
                    !(
                      next === "COMPLETED" && r.checkout?.method === "TRANSPORT"
                    ) &&
                    step(
                      next,
                      next === "COMPLETED" ? "Confirm pickup" : undefined,
                    )}
                  {((buyer && open) ||
                    ((owner || admin) && (open || (!r.plan && next)))) &&
                    step(
                      "CANCELLED",
                      owner && open ? "Reject" : "Cancel order",
                    )}
                </div>
                {turn && (
                  <Form
                    fields={[
                      price("total", "Counteroffer (₹)"),
                      ["message", "Message", "textarea", true],
                    ]}
                    submit="Send counteroffer"
                    save={(data) => act(() => patch(data))}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    />
  );
}
