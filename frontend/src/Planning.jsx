import React, { useState } from "react";
import { Form, money, price, api, error, Badge } from "./ui";
const materials = ["GENERAL", "BUILDING", "LONG", "FRAGILE", "FOOD", "CHILLED"];
const dims = [
  ["length_cm", "Length (cm)", "number"],
  ["width_cm", "Width (cm)", "number"],
  ["height_cm", "Height (cm)", "number"],
];
export const cargoFields = [
  ["unit_type", "Unit (bag, carton, box…)","text",true],
  ["sku", "Shared SKU · same item and pack size"],
  ["material", "Material", materials.map((m) => [m, m])],
  ...dims.map(field=>[...field,true]),
  ["pack_days", "Packing days", "number", true, 0],
];
export function payload(data) {
  const {
    unit_type,
    sku,
    material,
    length_cm,
    width_cm,
    height_cm,
    pack_days,
    ...fields
  } = data;
  return {
    ...fields,
    spec: { unit_type, sku, material, length_cm, width_cm, height_cm, pack_days },
  };
}
export function Space({ d, act }) {
  const [selected, set] = useState(d.space?.materials.split(",") || []);
  return (
    <details open={!d.space}>
      <summary>Vehicle loading space · {d.capacity} kg payload</summary>
      <p>
        Enter usable internal dimensions to receive planned pickups. Select only
        materials you can carry.
      </p>
      <Form
        fields={dims}
        initial={d.space || {}}
        submit="Save load space"
        save={(data) => {
          if (!selected.length) throw Error("Select supported materials");
          return act(() =>
            api.patch("/drivers/space", { ...data, materials: selected }),
          );
        }}
      >
        <div className="actions">
          {materials.map((m) => (
            <label key={m} className="choice">
              <input
                type="checkbox"
                checked={selected.includes(m)}
                onChange={() =>
                  set(
                    selected.includes(m)
                      ? selected.filter((x) => x !== m)
                      : [...selected, m],
                  )
                }
              />
              {m}
            </label>
          ))}
        </div>
      </Form>
    </details>
  );
}
const num = (n) =>
  Number(n.toFixed(3)).toLocaleString("en-IN", { maximumFractionDigits: 3 });
export function Summary({ s, transport=true }) {
  if (s.pending) return <p className="notice">{s.units} units · Warehouse measurements pending. Truck and freight estimates will follow.</p>;
  const best = s.options[0];
  return (
    <div className="cargoSummary">
      <header>
        <b>
          {s.types} product types · {s.units} units
        </b>
        <b>{num(s.gross)} kg</b>
      </header>
      <small>
        {s.packing>0 && <>{num(s.kg)} kg goods + {num(s.packing)} kg extra packaging · </>}{num(s.m3)} m³
        {s.margin != null && <> · {s.margin}% payload and space reserve</>}
      </small>
      {!transport ? null : best ? (
        <>
          <p>
            Recommended · {best.count} × {best.capacity / 1000} t{" "}
            {best.refrigerated ? "refrigerated " : ""}truck
          </p>
          <details>
            <summary>Compare vehicle sizes</summary>
            {s.options.map((v, i) => (
              <header key={v.capacity}>
                <span>
                  {v.capacity / 1000} t · {v.length_cm / 100} m bed
                </span>
                <b>
                  {v.count} {v.count === 1 ? "vehicle" : "vehicles"}{" "}
                  {i === 0 ? "★" : ""}
                </b>
              </header>
            ))}
            <small>
              Based on payload, declared orientation and volume. Warehouse to
              verify usable space and material compatibility.
            </small>
          </details>
        </>
      ) : (
        <p>
          Special vehicle required. Check dimensions and material compatibility.
        </p>
      )}
    </div>
  );
}
export function Compare({ cart, user, put, close, load }) {
  const [preview, show] = useState(null),
    [mode, choose] = useState("PARTIAL"),
    [method, setMethod] = useState("TRANSPORT"),
    [dest, setDest] = useState(""),
    [km, setKm] = useState({}),
    [busy, setBusy] = useState(false),
    [err, fail] = useState("");
  const [maps, setMaps] = useState(false);
  React.useEffect(() => {
    api
      .get("/live")
      .then((r) => setMaps(r.data.data.maps))
      .catch(() => {});
  }, []);
  async function routeDistance(s) {
    setBusy(true);
    fail("");
    try {
      const { data } = await api.post("/distance", {
        origin: s.pickup,
        destination: dest,
      });
      setKm((old) => ({ ...old, [s.warehouse_id]: data.data }));
    } catch (e) {
      fail(error(e));
    } finally {
      setBusy(false);
    }
  }
  const shipping = method === "TRANSPORT";
  const request = {
    items: cart.map((p) => ({ product_id: p.id, quantity: p.quantity })),
    autosource: true,
    destination: shipping ? dest : "Self pickup",
    distances: km,
  };
  async function compare() {
    setBusy(true);
    fail("");
    try {
      const result = (await api.post("/procurement/preview", request)).data
        .data;
      if (result.sites.length === 1) choose("PARTIAL");
      show(result);
    } catch (e) {
      fail(error(e));
    } finally {
      setBusy(false);
    }
  }
  const sites = preview?.sites || [];
  return (
    <section className="planner">
      <label>
        Fulfilment
        <select
          disabled={busy}
          value={method}
          onChange={(e) => {
            setMethod(e.target.value);
            show(null);
          }}
        >
          <option value="TRANSPORT">Find transport</option>
          <option value="SELF_PICKUP">Self pickup</option>
        </select>
      </label>
      {shipping && (
        <label>
          Destination city
          <input
            disabled={busy}
            value={dest}
            onChange={(e) => {
              setDest(e.target.value);
              setKm({});
              show(null);
            }}
          />
        </label>
      )}
      <p>
        Short stock can be sourced from warehouses listing the same SKU, weight,
        dimensions and material. Check each source and price before ordering.
      </p>
      <button disabled={busy || (shipping && !dest.trim())} onClick={compare}>
        {busy ? "Calculating…" : "Compare delivery options"}
      </button>
      {err && <p role="alert">{err}</p>}
      {preview && (
        <>
          {sites.map((s) => (
            <article key={s.warehouse_id}>
              <header>
                <b>
                  {s.warehouse} · {s.pickup}
                </b>
                <b>{money(s.total)}</b>
              </header>
              {s.items.map((i) => (
                <p key={i.product_id}>
                  {i.name} · {i.quantity} {i.unit_type} × {money(i.price)} ·{" "}
                  {i.unit_kg ? num(i.unit_kg * i.quantity)+" kg" : "Weight pending"}
                </p>
              ))}
              <Summary s={s.summary} transport={shipping} />
              {s.summary.days!=null && <p>Estimated packing · {s.summary.days} days</p>}
              {maps && shipping && (
                <button disabled={busy} onClick={() => routeDistance(s)}>
                  Get truck distance
                </button>
              )}
              {shipping && (
                <label>
                  Route distance (km) · optional
                  <input
                    type="number"
                    min="1"
                    value={km[s.warehouse_id] || ""}
                    onChange={(e) =>
                      setKm({
                        ...km,
                        [s.warehouse_id]: Number(e.target.value) || undefined,
                      })
                    }
                  />
                </label>
              )}
            </article>
          ))}
          {shipping && (
            <button className="secondary" onClick={compare} disabled={busy}>
              Recalculate freight
            </button>
          )}
          <h2>Goods total {money(preview.total)}</h2>
          {(sites.length > 1 ? ["PARTIAL", "COMBINED"] : ["PARTIAL"]).map(
            (key) => {
              const option = preview.choices[key];
              return (
                <label
                  className={"option " + (mode === key ? "selected" : "")}
                  key={key}
                >
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === key}
                    onChange={() => choose(key)}
                  />
                  {key === "PARTIAL"
                    ? "As each warehouse is ready"
                    : "Coordinated pickups after all are ready"}
                  {option.legs.map((l, i) => (
                    <p key={i}>
                      {l.warehouse} · Pickup {l.day || "pending"}
                      {shipping &&
                        " · " +
                          (l.arrival
                            ? "Delivery ~ " + l.arrival
                            : "Delivery date pending")}
                      {shipping &&
                        " · " +
                          (l.cost != null
                            ? money(l.cost)
                            : l.trucks
                              ? "Rate pending"
                              : "Driver pending")}
                    </p>
                  ))}
                  {shipping && (
                    <b>
                      Estimated freight ·{" "}
                      {option.cost != null
                        ? money(option.cost)
                        : "Awaiting quote"}
                    </b>
                  )}
                </label>
              );
            },
          )}
          {shipping && (
            <small>
              Planning estimates assume up to 300 km per travel day. Combined
              mode coordinates separate pickups, with no consolidation discount
              assumed. You approve final timing and freight before booking.
            </small>
          )}
          <Form
            initial={{ contact: user.name }}
            fields={[
              ["contact", "Contact name"],
              ["phone", "Mobile number", "tel"],

              ...(shipping
                ? [["address", "Full delivery address", "textarea"], ["required_at","Deliver by (IST)","datetime-local",true]]
                : []),
              ...(sites.length === 1
                ? [price("total", "Negotiated offer for goods (₹)", true)]
                : []),
              ["message", "Message", "textarea", true],
            ]}
            submit="Submit warehouse request"
            save={async ({ total, message, required_at, ...data }) => {
              if (
                shipping &&
                sites.some(
                  (s) => (s.distance ?? null) !== (km[s.warehouse_id] ?? null),
                )
              )
                throw Error("Recalculate freight after changing distance");
              const signature = sites.map((s) =>
                s.items.map((i) => [
                  i.product_id,
                  i.quantity,
                  i.price,
                  i.unit_kg,
                  i.length_cm,
                  i.width_cm,
                  i.height_cm,
                ]),
              );
              const result = (
                await api.post("/procurement", {
                  ...request,
                  mode,
                  signature,
                  required_at: shipping ? required_at : undefined,
                  total,
                  message,
                  checkout: {
                    ...data,
                    method,
                    destination: shipping ? dest : undefined,
                  },
                })
              ).data.data;
              put([]);
              close();
              await load(
                "SL-" +
                  result.batch_id +
                  " submitted · " +
                  result.orders.map((x) => "ORD-" + x).join(", "),
              );
            }}
          />
        </>
      )}
    </section>
  );
}
