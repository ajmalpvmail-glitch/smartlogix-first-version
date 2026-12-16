import React, { useState, useEffect } from "react";
import { money, error } from "./ui";

export function VehiclePicker({ r, update, load }) {
  const q = r.plan.proposal;
  const earliest = q.earliest || q.data.ready_at;

  const [day, setDay] = useState(""),
    [time, setTime] = useState(""),
    [departure, setDeparture] = useState(""),
    [result, setResult] = useState(null),
    [selected, select] = useState(""),
    [err, fail] = useState(""),
    [reload, refresh] = useState(0),
    [saving, save] = useState(false);
  useEffect(() => {
    let active = true;
    setResult(null);
    select("");
    fail("");
    if (!day || !time) return;
    update("VEHICLES", { day, time, departure })
      .then(({ data }) => {
        if (active) setResult(data.data);
      })
      .catch((e) => {
        if (active) fail(error(e));
      });
    return () => {
      active = false;
    };
  }, [day, time, departure, reload]);
  const offers = result?.offers || [];
  const chosen = selected ? offers.find((o) => o.key === selected) : offers[0];
  const cheapest = Math.min(...offers.map((o) => o.freight));
  const highest = Math.max(
    ...Object.values(result?.drivers || {}).map((d) => d.rating || 0),
  );
  async function book() {
    save(true);
    fail("");
    try {
      await update("BOOK", { day, time, departure, vehicle: chosen.key });
      await load("Pickup requested for " + day + " " + time + " IST");
    } catch (e) {
      fail(error(e));
      setResult(null);
    } finally {
      save(false);
    }
  }
  return (
    <section className="vehiclePicker">
      <h3>Book driver</h3>
      <p>Ready from {earliest.replace("T", " ")} IST</p>
      <label>
        Pickup date
        <input
          type="date"
          min={earliest.slice(0, 10)}

          value={day}
          disabled={saving}
          onChange={(e) => {
            setResult(null);
            setDay(e.target.value);
            setDeparture("");
          }}
        />
      </label>
      <label>
        Driver arrival time (IST)
        <input
          type="time"
          value={time}
          disabled={saving}
          onChange={(e) => {
            setResult(null);
            setTime(e.target.value);
          }}
        />
      </label>
      <label>
        Departure from warehouse (IST) · Optional
        <input
          type="datetime-local"
          disabled={!day || !time || saving}
          value={departure}
          onChange={(e) => {
            setResult(null);
            setDeparture(e.target.value);
          }}
        />
      </label>
      <p>
        Allow {q.data.loading} minutes for loading. Leave departure blank to
        leave when loaded.
      </p>
      {result?.arrival ? (
        <small>
          Estimated arrival {result.arrival} · Based on 300 km per day
        </small>
      ) : (
        <small>
          Travel time unknown. Confirm the route with the warehouse.
        </small>
      )}
      {err && <p role="alert">{err}</p>}
      <button
        className="link"
        disabled={saving || !day || !time}
        onClick={() => refresh((n) => n + 1)}
      >
        Refresh vehicles
      </button>
      {result && !offers.length && (
        <p>
          No priced vehicle available. Try another day or request a revised plan
          with a distance or freight quote.
        </p>
      )}
      {chosen && (
        <>
          <label className="choice">
            <input
              type="radio"
              name={"vehicle-" + r.id}
              checked={!selected}
              onChange={() => select("")}
              disabled={saving}
            />
            Auto select · Best match
          </label>
          {offers.map((o, i) => (
            <article
              className={
                chosen === o ? "vehicleOption picked" : "vehicleOption"
              }
              key={o.key}
            >
              <header>
                <label className="choice">
                  <input
                    type="radio"
                    name={"vehicle-" + r.id}
                    checked={selected === o.key}
                    onChange={() => select(o.key)}
                    disabled={saving}
                  />
                  {o.trucks.length === 1
                    ? "Select vehicle"
                    : "Select " + o.trucks.length + " vehicles"}
                </label>
                <strong>{money(o.freight)}</strong>
              </header>
              <small>
                {i === 0 && "Best match · "}
                {o.freight === cheapest && "Lowest price · "}
                {q.estimated ? "Driver rates" : "Warehouse offer"}
              </small>
              {o.trucks.map((t) => {
                const d = result.drivers[t.driver_id];
                return (
                  <div key={t.driver_id}>
                    <div className="vehicleInfo">
                      <img alt={t.name} src={d.photo} />
                      <div>
                        <b>
                          {t.name} · {t.vehicle}
                        </b>
                        <br />
                        {t.plate} · {t.weight} / {t.capacity} kg ·{" "}
                        {money(t.charge)}
                      </div>
                    </div>
                    <small>
                      {d.rating
                        ? "★ " +
                          d.rating.toFixed(1) +
                          (d.rating === highest ? " · Highest rated" : "")
                        : "Unrated"}{" "}
                      · {d.completed} completed trips
                    </small>
                    {d.reviews.length > 0 && (
                      <details>
                        <summary>Recent reviews</summary>
                        {d.reviews.map((review, k) => (
                          <p key={k}>
                            {review.stars} ★ {review.feedback}
                          </p>
                        ))}
                      </details>
                    )}
                  </div>
                );
              })}
            </article>
          ))}
          <p>
            Goods {money(q.total)} + freight {money(chosen.freight)}
          </p>
          <h3>Total {money(q.total + chosen.freight)}</h3>
          <p>
            Send an advance request now for {day} at {time} IST. Each selected
            driver must accept.
          </p>
          <button disabled={saving} onClick={book}>
            Approve freight & request pickup
          </button>
        </>
      )}
    </section>
  );
}
