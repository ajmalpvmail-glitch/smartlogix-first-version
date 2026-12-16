import { Compare } from "./Planning";
import React, { useState } from "react";
import { Form, price, money, api } from "./ui";
export function unitPrice(p, n) {
  return (p.tiers || []).reduce(
    (v, t) => (n >= t.units ? t.price : v),
    p.price,
  );
}
export const lineTotal = (p, n) =>
  (Math.round(unitPrice(p, n) * 100) * n) / 100;
export function Rates({ p, n }) {
  if (!p.tiers?.length) return p.unit_kg ? <p>{p.unit_kg} kg / unit</p> : null;
  const list = [{ units: p.minimum, price: p.price }, ...p.tiers];
  return (
    <div className="rateList">
      <header>
        <b>Units</b>
        <b>Price per unit</b>
      </header>
      {list.map((t, i) => {
        const end = list[i + 1]?.units;
        return (
          <header
            key={t.units}
            className={n >= t.units && (!end || n < end) ? "chosen" : ""}
          >
            <span>
              {t.units}
              {end ? " – " + (end - 1) : "+"}
            </span>
            <strong>{money(t.price)}</strong>
          </header>
        );
      })}
      {p.unit_kg && <small>{p.unit_kg} kg / unit</small>}
    </div>
  );
}
export function TierEditor({ tiers, set }) {
  return (
    <fieldset>
      <legend>Bulk pricing</legend>
      <p>Higher quantities can unlock lower unit prices.</p>
      {tiers.map((t, i) => (
        <div className="priceRow" key={i}>
          {["units", "price"].map((k) => (
            <label key={k}>
              {k === "units" ? "From units" : "Unit price (₹)"}
              <input
                required
                type="number"
                min={k === "units" ? 1 : 0.01}
                step={k === "units" ? 1 : 0.01}
                value={t[k]}
                onChange={(e) =>
                  set(
                    tiers.map((v, j) =>
                      i === j ? { ...v, [k]: e.target.value } : v,
                    ),
                  )
                }
              />
            </label>
          ))}
          <button
            className="link danger"
            type="button"
            onClick={() => set(tiers.filter((_, j) => i !== j))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        className="secondary"
        type="button"
        onClick={() => set([...tiers, { units: "", price: "" }])}
      >
        + Add price break
      </button>
    </fieldset>
  );
}
export function Quantity({ p, cart, put, close }) {
  const [units, set] = useState(p.quantity ?? p.minimum);
  const n = Number(units),
    total = lineTotal(p, n);
  return (
    <Form
      submit={p.quantity ? "Update quantity" : "Add to order"}
      save={() => {
        if (cart.length && !!cart[0].sku !== !!p.sku)
          throw Error("Submit legacy and measured products separately");
        if (!p.sku && cart.length && cart[0].warehouse_id !== p.warehouse_id)
          throw Error("Submit or clear the current warehouse order first");
        put([...cart.filter((x) => x.id !== p.id), { ...p, quantity: n }]);
        close();
      }}
    >
      <label>
        Units
        <input
          type="number"
          min={p.minimum}
          max={p.sku ? 1000000 : p.available}
          required
          value={units}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {p.sku && n > p.available && (
        <p>
          More than local stock. Final prices depend on the selected warehouses.
        </p>
      )}
      <Rates p={p} n={n} />
      {n >= p.minimum && (
        <div className="quote">
          <p>
            {n} × {money(unitPrice(p, n))}
            {p.unit_kg
              ? " · " + Number((n * p.unit_kg).toFixed(2)) + " kg"
              : ""}
          </p>
          <h2>{money(total)}</h2>
          {unitPrice(p, n) < p.price && (
            <b>Save {money(p.price * n - total)}</b>
          )}
        </div>
      )}
    </Form>
  );
}
export function Checkout({ cart, put, close, user, load, edit }) {
  const [method, set] = useState("SELF_PICKUP"),
    [negotiate, toggle] = useState(false);
  const transport = method === "TRANSPORT";
  const total =
    cart.reduce(
      (sum, p) => sum + Math.round(lineTotal(p, p.quantity) * 100),
      0,
    ) / 100;
  const weight = cart.every((p) => p.unit_kg)
    ? Math.ceil(
        cart.reduce((s, p) => s + Math.round(p.unit_kg * 100) * p.quantity, 0) /
          100,
      )
    : null;
  return (
    <>
      <p>
        {cart[0].warehouse} · {cart[0].location}
      </p>
      {cart.map((p) => (
        <div className="cartLine" key={p.id}>
          <header>
            <b>{p.name}</b>
            <b>{money(lineTotal(p, p.quantity))}</b>
          </header>
          <header>
            <span>
              {p.quantity} × {money(unitPrice(p, p.quantity))}
            </span>
            <button className="link" onClick={() => edit(p)}>
              Edit quantity
            </button>
            <button
              className="link danger"
              onClick={() => {
                put(cart.filter((x) => x !== p));
                if (cart.length === 1) close();
              }}
            >
              Remove
            </button>
          </header>
        </div>
      ))}
      <h3>Listed total {money(total)}</h3>
      {weight && <p>Shipping weight {weight} kg</p>}
      <p>{user.company}</p>
      {cart.every((p) => p.sku) ? (
        <Compare {...{ cart, user, put, close, load }} />
      ) : (
        <Form
          initial={{ contact: user.name }}
          fields={[
            ["contact", "Contact name"],
            ["phone", "Mobile number", "tel"],

            ...(transport
              ? [
                  ["destination", "Destination city"],
                  ["address", "Full delivery address", "textarea"],
                  ...(!weight
                    ? [["weight", "Total shipment weight (kg)", "number"]]
                    : []),
                ]
              : []),
            ...(negotiate
              ? [
                  price("total", "Offer for all goods (₹)"),
                  ["message", "Message", "textarea", true],
                ]
              : []),
          ]}
          submit={negotiate ? "Send price offer" : "Place order"}
          save={async ({ total: offer, message, ...details }) => {
            const { data } = await api.post("/orders", {
              items: cart.map((p) => ({
                product_id: p.id,
                quantity: p.quantity,
              })),
              listed_total: total,
              total: offer,
              message,
              checkout: { method, ...details },
            });
            put([]);
            close();
            await load(
              "ORD-" + data.data.id + " sent. Follow it in My orders.",
            );
          }}
        >
          <label>
            Fulfilment
            <select value={method} onChange={(e) => set(e.target.value)}>
              <option value="SELF_PICKUP">Self pickup</option>
              <option value="TRANSPORT">Find transport</option>
            </select>
          </label>
          {transport && (
            <small>
              Book a driver after the warehouse accepts. Transport is charged
              separately.
            </small>
          )}
          <label className="choice">
            <input
              type="checkbox"
              checked={negotiate}
              onChange={(e) => toggle(e.target.checked)}
            />{" "}
            Negotiate price
          </label>
        </Form>
      )}
    </>
  );
}
