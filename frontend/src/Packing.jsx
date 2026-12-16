import { VehiclePicker } from "./VehiclePicker";
import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import { Badge, Form, price, money, api, get, Dialog } from "./ui";
import { Summary } from "./Planning";
const stages = [
  "WAREHOUSE_REVIEW",
  "PROPOSED",
  "CONFIRMED",
  "PACKING",
  "READY",
  "VERIFIED",
  "LOADING",
  "IN_TRANSIT",
  "DELIVERED",
];
export function Packing({ r, user, load, act }) {
  const p = r.plan,
    q = p.proposal;
  const buyer = user.role === "customer",
    seller = ["warehouse_staff", "warehouse_owner"].includes(user.role);
  const [photo, setPhoto] = useState("");
  const phase = p.phase;
  const transport = r.checkout.method === "TRANSPORT";
  const update = (action, data = {}) =>
    api.patch("/orders/" + r.id + "/packing", {
      action,
      revision: p.revision,
      ...data,
    });
  const run = (action) => act(() => update(action));
  const send = (action) => async (data) => {
    await update(action, data);
    await load("Shipment updated.");
  };
  const showPlan =
    seller &&
    r.status === "ACCEPTED" &&
    ["WAREHOUSE_REVIEW", "PROPOSED", "CHANGES"].includes(phase);
  const slots = p.slots;
  const needsDriver =
    transport &&
    !slots.length &&
    ["CONFIRMED", "PACKING", "READY", "VERIFIED"].includes(phase);
  return (
    <div className="packing">
      <header>
        <b>
          SL-{p.batch_id} ·{" "}
          {p.delivery_mode === "COMBINED" ? "Coordinated" : "Independent"}{" "}
          pickup
        </b>
        <Badge value={phase} />
      </header>
      <div className="steps">
        {stages.map((s, i) => (
          <span key={s} className={i <= stages.indexOf(phase) ? "done" : ""}>
            {s.toLowerCase().replaceAll("_", " ")}
          </span>
        ))}
      </div>
      <Summary s={phase === "PROPOSED" ? q.summary : p.summary} />
      {transport && p.required_at && <p><b>Deliver by {p.required_at.replace("T"," ")} IST</b></p>}
      {transport && q && p.ready_at && (q.schedule ? <div className="notice">
        <p>{q.schedule.travel} min travel + {q.schedule.buffer} min buffer · Estimated arrival {q.schedule.eta.replace("T"," ")} IST</p>
        {q.schedule.latest && <p>Latest pickup {q.schedule.latest.replace("T"," ")} IST</p>}
        {q.schedule.late && <strong role="alert">Packing finishes too late. Request an earlier plan or change delivery time.</strong>}
      </div> : p.required_at && <p role="alert">Enter route distance or travel minutes to check delivery time.</p>)}
      {buyer && transport && !slots.length && !["CANCELLED","DELIVERED","LOADING","IN_TRANSIT"].includes(phase) &&
        <details><summary>Change delivery deadline</summary>
          <Form key={p.revision} fields={[["required_at","Deliver by (IST)","datetime-local"]]}
            initial={{required_at:q?.schedule?.late?q.schedule.eta:p.required_at}}
            submit="Update deadline" save={send("RETARGET")}/>
        </details>}
      {p.note && <p className="notice">{p.note}</p>}
      {p.actual_kg && <b>Measured shipment · {p.actual_kg} kg</b>}
      {p.has_photo && (
        <button
          className="link"
          onClick={() =>
            act(
              async () => setPhoto(await get("/orders/" + r.id + "/photo")),
              false,
            )
          }
        >
          View packing photo
        </button>
      )}
      {photo && (
        <Dialog title="Packing photo" close={() => setPhoto("")}>
          <img style={{ width: "100%" }} src={photo} alt="Packed goods" />
        </Dialog>
      )}
      {q && p.ready_at && phase !== "CANCELLED" && (
        <div className="shipment">
          <h3>
            {transport ? "Packing ready" : "Pickup"}{" "}
            {(q.earliest || p.ready_at).replace("T", " ")} IST
          </h3>
          <p>
            {slots.length > 0 && (
              <>
                Driver arrival {slots[0].start_at.replace("T", " ")} IST{" "}
                {q.departure &&
                  " · Depart " + q.departure.replace("T", " ") + " IST"}
                <br />
              </>
            )}
            {q.data.pack_days} packing days · {q.data.loading} min loading ·{" "}
            {q.gross} kg planned
          </p>
          {phase === "PROPOSED" &&
            q.items.map((i) => (
              <p key={i.product_id}>
                {i.name} · {i.quantity} × {money(i.price)}
              </p>
            ))}
          {phase !== "PROPOSED" &&
            q.trucks.map((t) => (
              <p key={t.driver_id}>
                {t.name} · {t.vehicle} ({t.capacity} kg) · Load {t.weight} kg ·{" "}
                {money(t.charge)}
              </p>
            ))}
          <header>
            <b>Goods {money(q.total)}</b>
            {!needsDriver && !(transport && phase === "PROPOSED") && (
              <b>
                {q.estimated ? "Estimated freight" : "Freight offer"}{" "}
                {money(q.freight)}
              </b>
            )}
          </header>
          {!needsDriver && phase !== "PROPOSED" && (
            <strong>Combined {money(q.freight + q.total)}</strong>
          )}
          {phase === "PROPOSED" && buyer && transport && (
            <p>
              Accepting this plan only approves packing. Book a driver
              separately when you are ready.
            </p>
          )}
        </div>
      )}
      {slots.map((s) => (
        <div className="cartLine" key={s.id}>
          <header>
            <b>
              TRP-{s.id} · {s.driver}
            </b>
            <Badge value={s.status} />
          </header>
          <p>
            {s.vehicle} · {s.weight} kg · {money(s.agreed)}
          </p>
          {!s.driver_phone.startsWith("000000") && (
            <a href={"tel:" + s.driver_phone}>Call {s.driver_phone}</a>
          )}
          {buyer && (
            <NavLink className="jump" to={"/trips?ref=TRP-" + s.id}>
              View booking
            </NavLink>
          )}
        </div>
      ))}
      {showPlan && (
        <details open={phase !== "PROPOSED"}>
          <summary>Confirm packing details</summary>
          <p>
            The customer chooses the pickup date and vehicle. Adjust reserved
            quantities if needed. Any revision needs customer approval. Set the
            date and time when packing will be complete.
          </p>
          <Form
            key={p.revision}
            fields={[
              ...p.manifest.map((i) => [
                "units" + i.product_id,
                i.name + " · max " + i.quantity,
                "number",
                false,
                i.minimum,
              ]),
              ["pack_days", "Packing days", "number", false, 0],
              ["ready_at", "Packing completion (IST)", "datetime-local"],
              ["packing", "Packing weight (kg)", "number", false, 0],
              ["loading", "Loading duration (minutes)", "number"],
              ...(transport
                ? [
                    [
                      "minimum_capacity",
                      "Minimum vehicle payload (kg) · 0 for automatic",
                      "number",
                      false,
                      0,
                    ],
                    ["travel_minutes","Travel minutes · defaults to 40 km/h","number",true],
                    ["buffer","Traffic buffer (minutes)","number",false,0],
                    ["pin","Warehouse latitude, longitude for nearby dispatch","text",true],
                    price("distance", "Route distance (km)", true),
                    price("fare", "Agreed total transport charge (₹)", true),
                  ]
                : []),
              ["message", "Message to customer", "textarea", true],
            ]}
            initial={{
              pack_days: p.summary.days,
              loading: 30,
              buffer: 30,
              pin: q?.data.point ? q.data.point.lat+", "+q.data.point.lon : "",
              packing: 0,
              minimum_capacity: 0,
              distance: p.distance_km,
              ...q?.data,
              ready_at: p.ready_at || "",
              ...Object.fromEntries(
                p.manifest.map((i) => ["units" + i.product_id, i.quantity]),
              ),
            }}
            submit="Send packing plan"
            save={({pin,...data}) => {
              const parts=pin?.split(",").map(x=>x.trim());
              if(pin && (parts.length!==2 || parts.some(x=>!x || !Number.isFinite(Number(x)))))throw Error("Enter latitude, longitude");
              return send("PROPOSE")({
                point:pin?{lat:Number(parts[0]),lon:Number(parts[1])}:undefined,
                minimum_capacity: 0,
                ...data,
                quantities: p.manifest.map((i) => data["units" + i.product_id]),
              });
            }}
          />
        </details>
      )}
      {buyer && phase === "PROPOSED" && (
        <>
          {transport ? (
            <button onClick={() => run("CONFIRM")}>Accept packing plan</button>
          ) : (
            <button onClick={() => run("CONFIRM")}>Confirm pickup plan</button>
          )}
          <details>
            <summary>Request changes</summary>
            <Form
              fields={[["message", "Changes needed", "textarea"]]}
              save={send("CHANGES")}
              submit="Send request"
            />
          </details>
        </>
      )}
      {needsDriver &&
        (buyer ? (
          <details open>
            <summary>Schedule driver separately</summary>
            <VehiclePicker key={p.revision} {...{ r, update, load }} />
          </details>
        ) : (
          <p>Waiting for the customer to schedule a driver.</p>
        ))}
      {seller && (
        <div className="actions">
          {phase === "CONFIRMED" && (
            <button onClick={() => run("START")}>Start packing</button>
          )}
          {phase === "PACKING" && (
            <button onClick={() => run("READY")}>Mark packed</button>
          )}
          {phase === "READY" && (
            <Form
              fields={[
                price("actual_kg", "Measured gross weight (kg)"),
                ["photo", "Packed goods photo", "file", true],
              ]}
              submit="Verify final weight"
              save={send("VERIFY")}
            />
          )}
          {!needsDriver && phase === "VERIFIED" && (
            <button onClick={() => run("LOAD")}>Start loading</button>
          )}
          {phase === "LOADING" && !transport && (
            <button onClick={() => run("COLLECT")}>Confirm collection</button>
          )}
        </div>
      )}
      {seller &&
        ["PROPOSED", "CONFIRMED", "PACKING", "READY", "VERIFIED"].includes(
          phase,
        ) && (
          <details>
            <summary>Report delay & reschedule</summary>
            <p>
              This releases existing pickup slots and notifies drivers. Submit a
              revised plan for approval.
            </p>
            <Form
              fields={[["message", "Reason for delay", "textarea"]]}
              save={send("DELAY")}
              submit="Release slots & notify"
            />
          </details>
        )}
      {["ACCEPTED", "PROCESSING", "READY_FOR_PICKUP"].includes(r.status) &&
        user.role !== "warehouse_staff" && (
          <button
            className="link danger"
            onClick={() => {
              if (
                confirm("Cancel this order and release all its reservations?")
              )
                run("CANCEL");
            }}
          >
            Cancel shipment
          </button>
        )}
    </div>
  );
}
