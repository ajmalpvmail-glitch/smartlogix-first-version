import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { Bell } from "lucide-react";
import { api, get, Form, Dialog, Badge, error, price, money, date } from "./ui";

export const isActive = (t) =>
  t && !["REJECTED", "CANCELLED"].includes(t.status);
const confirmed = (t) =>
  t && ["ACCEPTED", "STARTED", "COMPLETED"].includes(t.status);
export function Contact({ phone, title }) {
  if (!phone) return null;
  return phone.startsWith("000000") ? (
    <small>Demo number · {phone}</small>
  ) : (
    <a href={"tel:" + phone}>
      {title} · {phone}
    </a>
  );
}
function Booking({ order: r, close, load }) {
  const c = r.checkout;
  const [filters, set] = useState({}),
    [rows, show] = useState(null),
    [err, fail] = useState(""),
    [selected, select] = useState(null);
  const product =
    r.items.length === 1 ? r.items[0].name.split(" • ")[0] : "General goods";
  useEffect(() => {
    let current = true;
    show(null);
    fail("");
    get("/drivers", {
      pickup: c.pickup,
      destination: c.destination,
      weight: c.weight,
      product,
      ...filters,
    })
      .then((v) => {
        if (current) show(v);
      })
      .catch((e) => {
        if (current) fail(error(e));
      });
    return () => {
      current = false;
    };
  }, [filters]);
  return (
    <Dialog title={"Book transport · ORD-" + r.id} close={close}>
      <div className="quote">
        <h3>
          {c.pickup} → {c.destination}
        </h3>
        <p>
          {c.site_name} · {c.weight} kg
        </p>
        {r.items.map((i) => (
          <div key={i.id}>
            {i.quantity} × {i.name}
          </div>
        ))}
        <p>
          {c.address} {c.required_date && " · Due " + c.required_date}
        </p>
      </div>
      {!selected ? (
        <>
          <Form
            fields={[
              ["distance", "Estimated route distance (km)", "number", true],
              ["vehicle", "Vehicle type", "text", true],
              ["product", "Product for rate estimate", "text", true],
            ]}
            initial={{ product, ...filters }}
            submit="Update estimates"
            save={set}
          />
          <p>
            Rates are estimates. Agree on a fare directly with the driver before
            requesting pickup.
          </p>
          {err ? (
            <p role="alert">{err}</p>
          ) : !rows ? (
            "Finding suitable drivers…"
          ) : !rows.length ? (
            <p>
              No online driver matches the pickup, destination and weight. Check
              the vehicle filter or try later.
            </p>
          ) : (
            rows.map((d) => (
              <article key={d.id}>
                <header>
                  <h3>{d.name}</h3>
                  <Badge value="ONLINE" />
                </header>
                <p>
                  {d.vehicle} · {d.plate} · {d.capacity} kg
                </p>
                <p>
                  {d.rating ? d.rating.toFixed(1) + " ★" : "Unrated"} ·{" "}
                  {d.history.length} trips
                </p>
                {d.estimate != null ? (
                  <b>ESTIMATE · {money(d.estimate)}</b>
                ) : d.per_km ? (
                  <p>Estimated base rate {money(d.per_km)}/km</p>
                ) : null}
                <details>
                  <summary>View profile</summary>
                  <img className="avatar" alt={d.name} src={d.photo} />
                  <p>{d.bio}</p>
                  <p>
                    {d.location} · {d.destinations || "Open destinations"}
                  </p>
                  {d.rates.map((t) => (
                    <p key={t.product}>
                      {t.product} · {money(t.price)}/km estimate
                    </p>
                  ))}
                  {d.history.map((h, i) => (
                    <p key={i}>
                      {h.pickup} → {h.destination} {h.feedback}
                    </p>
                  ))}
                </details>
                <div className="actions">
                  <Contact phone={d.phone} title="Call driver" />
                  <button onClick={() => select(d)}>Request booking</button>
                </div>
              </article>
            ))
          )}
        </>
      ) : (
        <>
          <h3>
            {selected.name} · {selected.vehicle}
          </h3>
          <button className="link" onClick={() => select(null)}>
            Change driver
          </button>
          <Form
            fields={[
              ["pickup_date", "Pickup date", "date"],
              price("agreed", "Agreed transport charge (₹)"),
            ]}
            initial={{ pickup_date: c.required_date }}
            submit="Send booking request"
            save={async (data) => {
              const { data: result } = await api.post("/transport", {
                order_id: r.id,
                driver_id: selected.id,
                ...data,
              });
              close();
              await load(
                "TRP-" +
                  result.data.id +
                  " requested. Follow it in My bookings.",
              );
            }}
          />
        </>
      )}
    </Dialog>
  );
}
function Totals({ r }) {
  const base =
    r.items.reduce((n, i) => n + Math.round(i.price * 100) * i.quantity, 0) /
    100;
  const fee = r.plan
    ? r.plan.slots.filter(confirmed).reduce((s, t) => s + t.agreed, 0)
    : confirmed(r.booking)
      ? r.booking.agreed
      : 0;
  const waiting = r.checkout?.method === "TRANSPORT" && !fee;
  return (
    <div className="quote">
      {base !== r.total && (
        <>
          <header>
            Listed goods <span>{money(base)}</span>
          </header>
          <header>
            Negotiated adjustment <span>{money(r.total - base)}</span>
          </header>
        </>
      )}
      <header>
        Goods <b>{money(r.total)}</b>
      </header>
      {fee > 0 ? (
        <header>
          Transport ·{" "}
          {r.plan
            ? r.plan.slots
                .filter(confirmed)
                .map((s) => "TRP-" + s.id)
                .join(", ")
            : "TRP-" + r.booking.id}
          <b>{money(fee)}</b>
        </header>
      ) : waiting ? (
        <p>Transport pending · excluded from total</p>
      ) : null}
      <header>
        <strong>{waiting ? "Goods subtotal" : "Grand total"}</strong>
        <strong>
          {money((Math.round(r.total * 100) + Math.round(fee * 100)) / 100)}
        </strong>
      </header>
    </div>
  );
}
function Invoice({ r, close }) {
  const c = r.checkout;
  return createPortal(
    <div className="overlay invoice">
      <section role="dialog" aria-label="Invoice">
        <header>
          <h2>
            SmartLogix ·{" "}
            {r.status === "COMPLETED" ? "Invoice" : "Pro forma invoice"}
          </h2>
          <button className="plain" onClick={close}>
            Close
          </button>
        </header>
        <p>
          INV-{r.id} · ORD-{r.id} · Ordered {date(r.created_at)}
        </p>
        <h3>{c?.seller_name || r.warehouse}</h3>
        <p>
          {c?.site_name || r.warehouse} · {c?.pickup}
        </p>
        <b>Bill to {c?.buyer_name || r.customer}</b>
        <p>
          {c?.contact} {c?.phone}
        </p>
        {c && (
          <p>
            {c.address || "Self pickup"} {c.destination}
          </p>
        )}
        {r.items.map((i) => (
          <div className="cartLine" key={i.id}>
            <b>{i.name}</b>
            <header>
              {i.quantity} × {money(i.price)}
              <b>{money(i.quantity * i.price)}</b>
            </header>
          </div>
        ))}
        {r.plan
          ? r.plan.slots.filter(confirmed).map((s) => (
              <p key={s.id}>
                Transport by {s.driver} · {s.vehicle}
              </p>
            ))
          : confirmed(r.booking) && (
              <p>
                Transport by {r.booking.driver} · {r.booking.vehicle}
              </p>
            )}
        <Totals r={r} />
        <p>
          Amounts in INR. Payment is arranged directly with the supplier and
          driver. This document does not certify payment or include a tax
          calculation.
        </p>
        <button onClick={() => window.print()}>Print / Save PDF</button>
      </section>
    </div>,
    document.body,
  );
}
export function Fulfillment({ r, buyer, load, act }) {
  const [modal, set] = useState(""),
    close = () => set("");
  const c = r.checkout,
    t = r.booking,
    transport = c?.method === "TRANSPORT";
  const canBook =
    !r.plan &&
    buyer &&
    transport &&
    !isActive(t) &&
    ["ACCEPTED", "PROCESSING", "READY_FOR_PICKUP"].includes(r.status);
  return (
    <>
      {c && (
        <div className="shipment">
          <p>
            <b>{c.buyer_name}</b> · {c.contact} ·{" "}
            <Contact phone={c.phone} title="Call customer" />
          </p>
          <h3>
            {c.pickup} {transport ? "→ " + c.destination : "· Self pickup"}
          </h3>
          <p>
            {c.address} {c.weight && " · " + c.weight + " kg"}
            {!r.plan && c.required_date && " · Due " + c.required_date}
          </p>
        </div>
      )}
      {!r.plan && t && (
        <div className="shipment">
          <header>
            <b>
              TRP-{t.id} · {t.driver}
            </b>
            <Badge value={t.status} />
          </header>
          <p>
            {t.vehicle} · Pickup {t.pickup_date} · {money(t.agreed)}
          </p>
          {isActive(t) && (
            <Contact phone={t.driver_phone} title="Call driver" />
          )}
          {buyer && (
            <NavLink className="jump" to={"/trips?ref=TRP-" + t.id}>
              View booking{t.status === "COMPLETED" ? " & rating" : ""}
            </NavLink>
          )}
        </div>
      )}
      {[
        "ACCEPTED",
        "PROCESSING",
        "READY_FOR_PICKUP",
        "IN_TRANSIT",
        "COMPLETED",
      ].includes(r.status) && (
        <>
          {(!r.plan ||
            [
              "CONFIRMED",
              "PACKING",
              "READY",
              "VERIFIED",
              "LOADING",
              "IN_TRANSIT",
              "DELIVERED",
            ].includes(r.plan.phase)) && <Totals r={r} />}
          <div className="actions">
            {canBook && (
              <>
                <button onClick={() => set("book")}>Book transport</button>
                <button
                  className="secondary"
                  onClick={() => {
                    if (confirm("Switch this order to self pickup?"))
                      act(() =>
                        api.patch("/orders/" + r.id, { method: "SELF_PICKUP" }),
                      );
                  }}
                >
                  Self pickup
                </button>
              </>
            )}
            {(!r.plan || r.status === "COMPLETED") && (
              <button className="secondary" onClick={() => set("invoice")}>
                View invoice
              </button>
            )}
          </div>
        </>
      )}
      {!!r.events?.length && (
        <details>
          <summary>Track order · {r.events.at(-1).activity}</summary>
          <ol className="timeline">
            {r.events.map((e) => (
              <li key={e.id}>
                {e.activity} {e.trip_id ? "· TRP-" + e.trip_id : ""}{" "}
                <small>{date(e.created_at)}</small>
              </li>
            ))}
          </ol>
        </details>
      )}
      {modal === "book" && <Booking {...{ order: r, close, load }} />}
      {modal === "invoice" && <Invoice {...{ r, close }} />}
    </>
  );
}
export function Inbox({ user }) {
  const [rows, set] = useState([]),
    [open, toggle] = useState(false),
    [err, fail] = useState("");
  async function read() {
    try {
      set(await get("/notifications"));
      fail("");
    } catch (e) {
      fail(error(e));
    }
  }
  useEffect(() => {
    read();
    const timer = setInterval(() => {
      if (!document.hidden) read();
    }, 20000);
    return () => clearInterval(timer);
  }, []);
  const count = rows.filter((r) => !r.seen).length;
  return (
    <>
      <button
        aria-label={"Notifications (" + count + ")"}
        className="plain"
        onClick={() => {
          read();
          toggle(true);
        }}
      >
        <Bell size={18} />
        {count || ""}
      </button>
      {open && (
        <Dialog title="Notifications" close={() => toggle(false)}>
          {err && <p role="alert">{err}</p>}
          {!rows.length && !err && <p>No updates yet.</p>}
          {count > 0 && (
            <button
              className="link"
              onClick={async () => {
                try {
                  await api.patch("/notifications", {});
                  await read();
                } catch (e) {
                  fail(error(e));
                }
              }}
            >
              Mark all read
            </button>
          )}
          {rows.map((n) => {
            const trip =
              user.role === "driver" ||
              !n.order_id ||
              (user.role === "customer" && n.trip_id);
            return (
              <div className="cartLine" key={n.id}>
                <NavLink
                  onClick={() => toggle(false)}
                  to={
                    trip
                      ? "/trips?ref=TRP-" + n.trip_id
                      : "/orders?ref=ORD-" + n.order_id
                  }
                >
                  {!n.seen ? "● " : ""}
                  {n.activity}
                </NavLink>
                <p>
                  {n.order_id ? "ORD-" + n.order_id + " " : ""}
                  {n.trip_id ? "TRP-" + n.trip_id : ""} · {date(n.created_at)}
                </p>
              </div>
            );
          })}
        </Dialog>
      )}
    </>
  );
}
