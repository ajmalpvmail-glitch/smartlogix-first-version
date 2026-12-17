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
const measurements = [
  ["unit_kg","Weight per packed unit (kg)",0.01],
  ["length_cm","Length (cm)",1],
  ["width_cm","Width (cm)",1],
  ["height_cm","Height (cm)",1],
  ["pack_days","Packing days",0],
];
function Proposal({p,transport,update,send}) {
  const [preview,setPreview]=useState(null);
  const previous=p.proposal?.data;
  const [nearby,setNearby]=useState(Boolean(previous?.point));
  const missing=p.manifest.flatMap(item=>measurements
    .filter(([key,,min])=>item[key]==null || item[key]<min)
    .map(([key,label,min])=>({id:item.product_id,key,label:item.name+" · "+label,min})));
  return <section>
    <h3>Confirm packing</h3>
    {p.manifest.map(i=><p key={i.product_id}>
      <b>{i.name}</b> · {i.quantity} {i.unit_type || "units"}
      {i.unit_kg>0 && <> × {i.unit_kg} kg = {Number((i.quantity*i.unit_kg).toFixed(2))} kg</>}
      {i.pack_days!=null && i.pack_days>=0 && <> · {i.pack_days} packing days</>}
    </p>)}
    {missing.length>0 && <p>Complete missing product details below. They will be saved when you send the plan.</p>}
    <div onChange={()=>setPreview(null)}>
      <Form
        fields={[
          ...missing.map(f=>[f.key+"_"+f.id,f.label,"number",false,f.min]),
          ["ready_at","Packing complete by (IST)","datetime-local"],
          ["message","Note to customer","textarea",true]
        ]}
        initial={{ready_at:p.ready_at || "",message:previous?.message}}
        submit={transport?"Preview truck suggestion":"Preview pickup plan"}
        save={async data=>{
          const values={};
          for(const f of missing){
            values[f.id] ??= {};
            values[f.id][f.key]=data[f.key+"_"+f.id];
          }
          const input={
            measurements:values, ready_at:data.ready_at, message:data.message,
            loading:data.loading,
            quantities:p.manifest.map(i=>data["units"+i.product_id])
          };
          if (transport && nearby) {
            const {warehouseLatitude:lat, warehouseLongitude:lon}=data;
            if (!Number.isFinite(lat) || Math.abs(lat)>90 ||
                !Number.isFinite(lon) || Math.abs(lon)>180)
              throw Error("Check both warehouse coordinates or turn off nearby pickup.");
            input.point={lat,lon};
          }
          const response=await update("PREVIEW",input);
          setPreview({input,result:response.data.data});
        }}>
        <details>
          <summary>Adjust quantities or loading time</summary>
          {p.manifest.map((i,index)=><label key={i.product_id}>{i.name} · reserved {i.quantity}
            <input name={"units"+i.product_id} type="number" required min={i.minimum} max={i.quantity}
              defaultValue={previous?.quantities?.[index] ?? i.quantity}/>
          </label>)}
          <label>Loading minutes<input name="loading" type="number" min="1" max="1440" required defaultValue={previous?.loading ?? 30}/></label>
        </details>
        {transport && <>
          <label className="choice">
            <input type="checkbox" checked={nearby} onChange={e=>setNearby(e.target.checked)}/>
            Enable nearby pickup (optional)
          </label>
          {nearby ? <fieldset>
            <legend>Warehouse GPS coordinates</legend>
            <label>Latitude
              <input name="warehouseLatitude" type="number" step="any" min="-90" max="90"
                required autoComplete="off" placeholder="9.9312" defaultValue={previous?.point?.lat}/>
            </label>
            <label>Longitude
              <input name="warehouseLongitude" type="number" step="any" min="-180" max="180"
                required autoComplete="off" placeholder="76.2673" defaultValue={previous?.point?.lon}/>
            </label>
            <small>Use the warehouse location. Turn off nearby pickup to skip GPS.</small>
          </fieldset> : <small>Scheduled pickup works without GPS.</small>}
        </>}
      </Form>
    </div>
    {preview && <article className="shipment">
      <h3>{transport?"Truck suggestion for customer":"Pickup summary"}</h3>
      <Summary s={preview.result.summary} transport={transport}/>
      {preview.result.schedule?.late && <p role="alert">This plan misses the delivery deadline. The customer will need to revise the time.</p>}
      {transport && <p>The customer selects the vehicle and approves the freight. Sending this suggestion does not reserve a driver.</p>}
      <Form submit={transport?"Send suggestion to customer":"Send pickup plan"} save={()=>send("PROPOSE")(preview.input)}/>
    </article>}
  </section>;
}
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
  const routePending = transport && p.required_at && !q?.schedule;
  const late = transport && p.required_at && q?.schedule?.late;
  const deadlineForm = (
    <details open={Boolean(late)}>
      <summary>Change delivery deadline</summary>
      <Form key={p.revision} fields={[["required_at","Deliver by (IST)","datetime-local"]]}
        initial={{required_at:late?q.schedule.eta:p.required_at}}
        submit="Update deadline" save={send("RETARGET")}/>
    </details>
  );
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
      {!showPlan && <Summary s={phase === "PROPOSED" ? q.summary : p.summary} transport={transport}/>}
      {buyer && transport && !p.distance_km && !slots.length && !["CANCELLED","DELIVERED","LOADING","IN_TRANSIT"].includes(phase) &&
        <Form fields={[price("distance","Route distance (km)")]} submit="Save route for freight estimate" save={send("DISTANCE")}/>}

      {transport && p.required_at && <p><b>Deliver by {p.required_at.replace("T"," ")} IST</b></p>}
      {transport && q && p.ready_at && (q.schedule ? <div className="notice">
        <p>{q.schedule.travel} min travel + {q.schedule.buffer} min buffer · Estimated arrival {q.schedule.eta.replace("T"," ")} IST</p>
        {q.schedule.latest && <p>Latest pickup {q.schedule.latest.replace("T"," ")} IST</p>}
        {q.schedule.late && <strong role="alert">Packing finishes too late. Request an earlier plan or change delivery time.</strong>}
      </div> : p.required_at && <p>Delivery time is pending. Route distance is needed before choosing a truck.</p>)}
      {buyer && transport && !slots.length && !["PROPOSED","CANCELLED","DELIVERED","LOADING","IN_TRANSIT"].includes(phase) && deadlineForm}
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
              Review the suggested truck above. Accept the packing plan to choose an available vehicle, pickup time and freight.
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
      {showPlan && <Proposal key={p.revision} {...{p,transport,update,send}}/>}
      {buyer && phase === "PROPOSED" && (
        <>
          {transport && deadlineForm}
          {routePending && <p>You can accept packing now and enter the route distance before booking.</p>}
          {!late && <Form key={p.revision} submit={transport?"Accept packing plan":"Confirm pickup plan"}
            save={async ()=>{
              await update("CONFIRM");
              await load("Packing confirmed.");
            }}/>}
          {late && <p role="alert">Update the deadline above or request earlier packing to continue.</p>}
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
          <section>
            <p role="status">Packing approved. No driver has been booked yet.</p>
            {routePending ? <p>Save the route distance above to see vehicles.</p>
              : late ? <p>Update the deadline above to see vehicles.</p>
              : <VehiclePicker key={p.revision} {...{ r, update, load }} />}
          </section>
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
              initial={{actual_kg:q.gross}}
              fields={[
                price("actual_kg", "Packed total (kg) · change only if measured weight differs"),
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
