import { Calendar,TripPosition } from "./LiveDispatch";
import { Space } from "./Planning";
import { NavLink } from "react-router-dom";
import { Contact } from "./Fulfillment";
import React, { useState } from "react";
import { Form, Dialog, Badge, Records, price, money, date, api } from "./ui";
import { Phone, Star } from "lucide-react";
const duration = (ms) =>
  Math.floor(ms / 3600000) +
  "h " +
  Math.floor((ms / 60000) % 60) +
  "m " +
  Math.floor((ms / 1000) % 60) +
  "s";
export function Availability({ online, act }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="actions">
      <Badge value={online ? "ONLINE" : "OFFLINE"} />
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await act(() => api.patch("/drivers/me", { online: !online }));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Updating…" : online ? "Go offline" : "Go online"}
      </button>
    </div>
  );
}
function Profile({ driver: d, act }) {
  const [rates, set] = useState(d.rates.map((r, i) => ({ ...r, key: i })));
  return (
    <article>
      <header>
        <h2>Availability & rates</h2>
        <Availability online={!!d.online} act={act} />
      </header>
      <Calendar online={!!d.online}/>
      <details><summary>Vehicle documents & maintenance</summary>
        <p>Use the vehicle’s actual expiry dates. Existing confirmed loads are checked again before loading.</p>
        <Form key={JSON.stringify(d.clearance)} fields={[
          ["insurance_until","Insurance valid through","date"],
          ["fitness_until","Fitness valid through","date"],
          ["maintenance","Vehicle status",[["ready","Available"],["service","Maintenance"]]]
        ]} initial={{...d.clearance,maintenance:d.clearance?.maintenance?"service":"ready"}}
          submit="Update vehicle" save={f=>act(()=>api.patch("/drivers/clearance",{...f,maintenance:f.maintenance==="service"}))}/>
      </details>
      <Space d={d} act={act} />
      <p>
        Optional estimates only. Agree on a final charge directly with each
        customer.
      </p>
      <Form
        initial={d}
        fields={[
          ["bio", "About me", "textarea", true],
          [
            "destinations",
            "Preferred destinations, comma separated",
            "textarea",
            true,
          ],
          price("per_km", "₹ per km", true),
          price("minimum", "Minimum trip charge (₹)", true),
          price("per_kg", "₹ per kg", true),
        ]}
        save={(data) =>
          act(() =>
            api.patch("/drivers/me", {
              minimum: null,
              per_kg: null,
              per_km: null,
              ...data,
              rates: rates.map((r) => ({
                product: r.product,
                price: Number(r.price),
              })),
            }),
          )
        }
      >
        {rates.map((r, i) => (
          <div className="actions" key={r.key}>
            {["product", "price"].map((k) => (
              <label key={k}>
                {k === "product" ? "Product" : "₹ per km"}
                <input
                  required
                  type={k === "price" ? "number" : "text"}
                  min=".01"
                  step=".01"
                  value={r[k]}
                  onChange={(e) =>
                    set(
                      rates.map((a) =>
                        a === r ? { ...a, [k]: e.target.value } : a,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <button
              type="button"
              className="link"
              onClick={() => set(rates.filter((a) => a !== r))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          onClick={() =>
            set([...rates, { key: Date.now(), product: "", price: "" }])
          }
        >
          + Product rate
        </button>
      </Form>
    </article>
  );
}
export function Drivers({ user, rows, act, params, setParams, load }) {
  const customer = user.role === "customer";
  const [driver, choose] = useState(null);
  return (
    <>
      {customer && (
        <div className="filter">
          <Form
            fields={[
              "pickup",
              "destination",
              "weight",
              "vehicle",
              "product",
              "distance",
            ].map((k, i) => [
              k,
              [
                "Pickup city",
                "Destination",
                "Weight (kg)",
                "Vehicle type",
                "Product",
                "Distance (km)",
              ][i],
              [2, 5].includes(i) ? "number" : "text",
              true,
            ])}
            initial={params}
            save={setParams}
            submit="Find drivers"
          />
        </div>
      )}
      {user.role === "driver" && rows[0] && (
        <Profile driver={rows[0]} act={act} />
      )}
      <div className="grid">
        {rows.map((d) => (
          <article key={d.id}>
            <header>
              <img className="avatar" src={d.photo} alt={d.name} />
              <div>
                <h2>{d.name}</h2>
                <small>{d.location}</small>
              </div>
              <Badge value={d.online ? "ONLINE" : "OFFLINE"} />
            </header>
            {d.status && <Badge value={d.status} />}
            <p>{d.bio}</p>
            <h3>
              {d.vehicle} · {d.capacity} kg
            </h3>
            <small>{d.plate}</small>
            {d.destinations && <p>To {d.destinations}</p>}
            <p>
              <Star size={15} color="#eaa01a" />{" "}
              {d.rating?.toFixed(1) ?? "Unrated"} ({d.reviews} reviews) ·{" "}
              {d.history.length} completed trips
            </p>
            <details>
              <summary>Routes & reviews</summary>
              {!d.history.length && <p>No completed deliveries</p>}
              {d.history.map((h, i) => (
                <p key={i}>
                  {h.pickup} → {h.destination} · {date(h.completed)} ·{" "}
                  {duration(h.duration)} · {h.vehicle}{" "}
                  {h.stars && "★ " + h.stars} {h.feedback}
                </p>
              ))}
            </details>
            {(d.per_km || d.minimum || d.per_kg || d.rates.length) > 0 && (
              <details>
                <summary>ESTIMATE · Rate card</summary>
                {d.per_km && <p>{money(d.per_km)}/km</p>}
                {d.per_kg && <p>{money(d.per_kg)}/kg</p>}
                {d.minimum && <p>Minimum {money(d.minimum)}</p>}
                {d.rates.map((r) => (
                  <p key={r.product}>
                    {r.product} · {money(r.price)}/km
                  </p>
                ))}
              </details>
            )}
            {d.estimate != null && <h3>ESTIMATE · {money(d.estimate)}</h3>}
            <p>{d.phone}</p>
            {customer && (
              <>
                <a className="button" href={"tel:" + d.phone}>
                  <Phone size={16} />
                  Contact driver
                </a>
                <button className="secondary" onClick={() => choose(d)}>
                  Request delivery
                </button>
              </>
            )}
          </article>
        ))}
      </div>
      {!rows.length && <article className="empty">No matching drivers</article>}
      {driver && (
        <Dialog
          title={"Delivery with " + driver.name}
          close={() => choose(null)}
        >
          <p>
            Contact the driver first. Enter the final amount you both agreed on.
          </p>
          <Form
            initial={{ ...params, cargo: params.product }}
            fields={[
              ["pickup", "Pickup city"],
              ["destination", "Destination"],
              ["cargo", "Cargo details"],
              ["weight", "Weight (kg)", "number"],
              price("agreed", "Agreed charge (₹)"),
            ]}
            submit="Send request"
            save={async (data) => {
              await api.post("/transport", { ...data, driver_id: driver.id });
              choose(null);
              load("Request sent. View it in My bookings.");
            }}
          />
        </Dialog>
      )}
    </>
  );
}
export function Trips({ rows, user, act, focus }) {
  return (
    <Records
      focus={focus}
      rows={rows.map((r) => ({
        ...r,
        reference: "TRP-" + r.id,
        order_ref: r.order_id ? "ORD-" + r.order_id : "",
      }))}
      render={(list) => (
        <div className="grid">
          {list.map((r) => {
            const next =
              user.role === "customer" && r.status === "REQUESTED"
                ? ["CANCELLED"]
                : user.role === "driver"
                  ? {
                      REQUESTED: ["ACCEPTED", "REJECTED"],
                      ACCEPTED: ["STARTED"],
                      STARTED: ["COMPLETED"],
                    }[r.status]
                  : user.role === "admin" &&
                      ["REQUESTED", "ACCEPTED"].includes(r.status)
                    ? ["CANCELLED"]
                    : null;
            return (
              <article key={r.id}>
                <Badge value={r.status} />
                <h2>
                  TRP-{r.id} · {r.pickup} → {r.destination}
                </h2>
                <p>
                  {r.customer} · Driver {r.driver}
                </p>
                {r.order_id && (
                  <>
                    <p>
                      <b>
                        ORD-{r.order_id} · {r.site_name}
                      </b>{" "}
                      · {r.order_status}
                    </p>
                    <p>
                      Pickup {r.start_at?.replace("T", " ") || r.pickup_date}{" "}
                      {r.load_minutes &&
                        "IST · " + r.load_minutes + " min loading"}{" "}
                      {r.departure && (
                        <>· Depart {r.departure.replace("T", " ")} IST </>
                      )}
                      {!r.phase &&
                        r.required_date &&
                        " · Deliver by " + r.required_date}
                    </p>
                    <p>
                      {r.buyer_name} · {r.contact} · {r.address}
                    </p>
                    {r.items?.map((i, k) => (
                      <p key={k}>
                        {i.quantity} × {i.name}
                      </p>
                    ))}
                    {user.role === "driver" && (
                      <Contact phone={r.customer_phone} title="Call customer" />
                    )}
                    {["customer", "admin"].includes(user.role) && (
                      <>
                        <NavLink
                          className="jump"
                          to={"/orders?ref=ORD-" + r.order_id}
                        >
                          View order & invoice
                        </NavLink>
                        {!r.phase &&
                          ["ACCEPTED", "STARTED", "COMPLETED"].includes(
                            r.status,
                          ) && (
                            <h3>
                              Grand total {money(r.goods_total + r.agreed)}
                            </h3>
                          )}
                      </>
                    )}
                  </>
                )}
                {user.role === "customer" && (
                  <Contact phone={r.driver_phone} title="Call driver" />
                )}
                <p>{r.vehicle}</p>
                <p>
                  {r.phase && <Badge value={r.phase} />} {r.cargo} · {r.weight}{" "}
                  kg · {money(r.agreed)} agreed
                </p>
                {r.required_at && <p>Deliver by {r.required_at.replace("T"," ")} IST</p>}
                {r.expires && r.status==="REQUESTED" && <p>Respond by {date(r.expires)}</p>}
                {r.status==="ACCEPTED" && r.phase && <>
                  {!!r.confirmed && <p>Driver reconfirmed</p>}
                  {user.role==="driver" && !["LOADING","IN_TRANSIT"].includes(r.phase) && <>
                    {!r.confirmed && <button onClick={()=>act(()=>api.post("/trips/"+r.id+"/reconfirm"))}>Reconfirm</button>}
                    <button onClick={()=>act(()=>api.patch("/trips/"+r.id,{status:"REJECTED"}))}>Withdraw from pickup</button>
                  </>}
                </>}
                {r.completed && (
                  <p>
                    {date(r.completed)} · {duration(r.completed - r.started)}
                  </p>
                )}
                <div className="actions">
                  {next?.map((status) => (
                    <button
                      disabled={
                        status === "STARTED" &&
                        !!r.order_id &&
                        (r.phase
                          ? !["LOADING", "IN_TRANSIT"].includes(r.phase)
                          : r.order_status !== "READY_FOR_PICKUP")
                      }
                      key={status}
                      onClick={() =>
                        act(() => api.patch("/trips/" + r.id, { status }))
                      }
                    >
                      {
                        {
                          ACCEPTED: "Accept",
                          REJECTED: "Reject",
                          STARTED: "Start trip",
                          COMPLETED: "Complete trip",
                          CANCELLED: "Cancel",
                        }[status]
                      }
                    </button>
                  ))}
                </div>
                {r.order_id &&
                  r.status === "ACCEPTED" &&
                  (r.phase
                    ? !["LOADING", "IN_TRANSIT"].includes(r.phase)
                    : r.order_status !== "READY_FOR_PICKUP") && (
                    <p>Waiting for the warehouse to release the goods.</p>
                  )}
                {r.status === "STARTED" && (
                  <>
                    <TripPosition key={r.id} r={r} driver={user.role==="driver"}/>
                    {r.location && (
                      <p>
                        Last reported near {r.location.town} ·{" "}
                        {date(r.location.reported_at)}{" "}
                        {r.location.remaining_km &&
                          " · ~" + r.location.remaining_km + " km remaining"}
                      </p>
                    )}
                    {user.role === "driver" && (
                      <Form
                        fields={[["town", "Current town"]]}
                        submit="Share location"
                        save={(data) =>
                          act(() =>
                            api.post("/trips/" + r.id + "/location", data),
                          )
                        }
                      />
                    )}
                  </>
                )}
                {r.review_id ? (
                  <p>
                    {"★".repeat(r.stars)} {r.feedback}
                  </p>
                ) : (
                  r.completed &&
                  user.role === "customer" && (
                    <Form
                      fields={[
                        [
                          "stars",
                          "Rating",
                          [5, 4, 3, 2, 1].map((n) => [n, "★".repeat(n)]),
                        ],
                        ["feedback", "Feedback", "textarea", true],
                      ]}
                      submit="Rate driver"
                      save={(data) =>
                        act(() =>
                          api.post("/reviews", {
                            ...data,
                            stars: Number(data.stars),
                            trip_id: r.id,
                          }),
                        )
                      }
                    />
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    />
  );
}
