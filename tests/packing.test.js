import { reminders } from "../backend/controllers/updates.js";
import test from "node:test";
import assert from "node:assert/strict";
import { setup, store, driver, password } from "./helpers.js";
import { india } from "../backend/services/sourcing.js";
import { database } from "../backend/db.js";
import { migrate } from "../backend/migration.js";
export async function scenario(t) {
  let external;
  if (
    process.env.RUN_MYSQL === "yes" &&
    process.env.DB_NAME === "logitrack_test"
  ) {
    process.env.DB_ENGINE = "mysql";
    external = database();
    t.after(() => external.close());
    await migrate(external);
    await migrate(external);
    assert.equal((await external.one("SELECT COUNT(*) AS n FROM users")).n, 0);
  }
  const ctx = await setup(t, external),
    { owner, pid } = await store(ctx),
    buyer = await ctx.add("customer"),
    d = await ctx.add("driver");
  await d
    .patch("/api/drivers/me")
    .send({ online: true, per_km: 20 })
    .expect(200);
  const size = { length_cm: 400, width_cm: 200, height_cm: 200 };
  await d
    .patch("/api/drivers/space")
    .send({ ...size, materials: ["BUILDING"] })
    .expect(200);
  const p = (await owner.get("/api/products")).body.data[0];
  await owner
    .patch("/api/products/" + pid)
    .send({
      ...p,
      unit_kg: 50,
      spec: {
        sku: "Test",
        material: "BUILDING",
        pack_days: 0,
        length_cm: 50,
        width_cm: 35,
        height_cm: 12,
      },
    })
    .expect(200);
  const body = {
    items: [{ product_id: pid, quantity: 10 }],
    destination: "Mumbai",
    distances: { [p.warehouse_id]: 100 },
    mode: "PARTIAL",
    checkout: {
      contact: "Test",
      phone: "0000000000",

      method: "TRANSPORT",
      destination: "Mumbai",
      address: "Market",
    },
  };
  const { sites } = (
    await buyer.post("/api/procurement/preview").send(body).expect(201)
  ).body.data;
  body.signature = sites.map((s) =>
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
  const oid = (await buyer.post("/api/procurement").send(body).expect(201)).body
    .data.orders[0];
  const path = "/api/orders/" + oid;
  const order = async () =>
    (await buyer.get("/api/orders").expect(200)).body.data[0];
  const action = async (client, action, extra = {}, expected = 200) => {
    const rev = (await order()).plan.revision;
    if (
      action === "BOOK" &&
      client === buyer &&
      !extra.vehicle &&
      expected === 200
    ) {
      const quote = (
        await client
          .patch(path + "/packing")
          .send({
            action: "VEHICLES",
            revision: rev,
            day: india().slice(0, 10),
            time: india().slice(11),
          })
          .expect(200)
      ).body.data;
      extra = {
        day: quote.day,
        time: quote.pickup.slice(11),
        vehicle: quote.offers[0].key,
      };
    }
    const r = await client
      .patch(path + "/packing")
      .send({ action, revision: rev, ...extra });
    assert.equal(r.status, expected, action + " " + JSON.stringify(r.body));
    return r.body.data;
  };
  await owner.patch(path).send({ status: "ACCEPTED" }).expect(200);
  const propose = () =>
    action(owner, "PROPOSE", {
      ready_at: india(),
      pack_days: 0,
      loading: 60,
      packing: 5,
      minimum_capacity: 0,
      quantities: [8],
    });
  return { ctx, owner, buyer, d, action, order, path, propose };
}
test("packing, customer approval, scheduled booking, loading, delivery and inventory", async (t) => {
  const { ctx, owner, buyer, d, action, order, path, propose } =
    await scenario(t);
  await owner.patch(path).send({ status: "PROCESSING" }).expect(409);
  await propose();
  assert.equal((await order()).plan.proposal.freight, 2000);
  await action(owner, "CONFIRM", {}, 403);
  await action(buyer, "CHANGES", { message: "Change the time" });
  await propose();
  await action(buyer, "CONFIRM");
  await action(buyer, "BOOK");
  assert.equal((await order()).total, 160);
  assert.equal(await ctx.db.transaction(reminders), 1);
  assert.equal(await ctx.db.transaction(reminders), 0);
  const trip = (await d.get("/api/trips")).body.data[0];
  assert.equal(trip.weight, 405);
  const step = (status) => d.patch("/api/trips/" + trip.id).send({ status });
  await step("ACCEPTED").expect(200);
  await action(owner, "START");
  await action(owner, "READY");
  await action(owner, "VERIFY", { actual_kg: 406 });
  await step("STARTED").expect(409);
  await action(owner, "LOAD");
  await step("STARTED").expect(200);
  const gps = "/api/trips/"+trip.id+"/gps";
  const point={lat:10.2,lon:76.1,measured:Date.now()};
  await buyer.patch(gps).send(point).expect(403);
  await d.patch(gps).send(point).expect(200);
  assert.equal((await buyer.get("/api/trips")).body.data[0].gps.lat,point.lat);
  const report = "/api/trips/" + trip.id + "/location";
  await buyer.post(report).send({ town: "Panvel" }).expect(403);
  await d.post(report).send({ town: "Panvel" }).expect(201);
  assert.equal(
    (await buyer.get("/api/trips")).body.data[0].location.town,
    "Panvel",
  );
  await step("COMPLETED").expect(200);
  await d.post(report).send({ town: "Panvel" }).expect(403);
  await d.patch(gps).send(point).expect(403);
  assert.equal((await buyer.get("/api/trips")).body.data[0].gps,undefined);
  assert.equal((await order()).plan.phase, "DELIVERED");
  const product = (await owner.get("/api/products")).body.data[0];
  assert.equal(product.available, 2);
  assert.equal(product.reserved, 0);
});
if (process.env.RUN_MYSQL !== "yes")
  test("delay releases slot, overweight stops dispatch, cancellation restores stock", async (t) => {
    const { owner, buyer, d, action, order, propose } = await scenario(t);
    await propose();
    await action(buyer, "CONFIRM");
    await action(buyer, "BOOK");
    await action(owner, "DELAY", { message: "Weather" });
    assert.equal((await d.get("/api/trips")).body.data[0].status, "CANCELLED");
    await propose();
    await action(buyer, "CONFIRM");
    await action(buyer, "BOOK");
    await action(owner, "START");
    await action(owner, "READY");
    await action(owner, "VERIFY", { actual_kg: 501 });
    assert.equal((await order()).plan.phase, "CHANGES");
    assert.equal((await order()).plan.slots.length, 0);
    await action(buyer, "CANCEL");
    assert.equal((await owner.get("/api/products")).body.data[0].available, 10);
  });

if (process.env.RUN_MYSQL !== "yes")
  test("Each truck keeps its route rate and stock waits for both deliveries", async (t) => {
    const { ctx, owner, buyer, d, action, order } = await scenario(t);
    await ctx.db.update("drivers", d.uid, {
      plate: "KA02",
      phone: "9876543211",
    });
    const other = await ctx.add("driver");
    await other
      .patch("/api/drivers/me")
      .send({ online: true, per_km: 10 })
      .expect(200);
    await other
      .patch("/api/drivers/space")
      .send({
        length_cm: 400,
        width_cm: 200,
        height_cm: 200,
        materials: ["BUILDING"],
      })
      .expect(200);
    await action(owner, "PROPOSE", {
      ready_at: india(),
      pack_days: 0,
      loading: 60,
      packing: 10,
      minimum_capacity: 0,
    });
    await action(buyer, "CONFIRM");
    await action(buyer, "BOOK");
    const steps = [];
    for (const driver of [d, other]) {
      const t = (await driver.get("/api/trips")).body.data[0];
      assert.equal(t.agreed, driver === d ? 2000 : 1000);
      const step = (status) =>
        driver
          .patch("/api/trips/" + t.id)
          .send({ status })
          .expect(200);
      await step("ACCEPTED");
      steps.push(step);
    }
    await action(owner, "START");
    await action(owner, "READY");
    await action(owner, "VERIFY", { actual_kg: 510 });
    await action(owner, "LOAD");
    for (const step of steps) await step("STARTED");
    await steps[0]("COMPLETED");
    assert.equal((await order()).plan.phase, "IN_TRANSIT");
    await steps[1]("COMPLETED");
    assert.equal((await order()).plan.phase, "DELIVERED");
    assert.equal((await owner.get("/api/products")).body.data[0].reserved, 0);
  });

if (process.env.RUN_MYSQL !== "yes")
  test("Customer chooses date and vehicle, stale prices blocked, rejection allows another driver", async (t) => {
    const { ctx, owner, buyer, d, action, order, propose } = await scenario(t);
    await ctx.db.update("drivers", d.uid, {
      plate: "KA02",
      phone: "9876543211",
    });
    const other = await ctx.add("driver");
    await other
      .patch("/api/drivers/me")
      .send({ online: true, per_km: 30 })
      .expect(200);
    await other
      .patch("/api/drivers/space")
      .send({
        length_cm: 400,
        width_cm: 200,
        height_cm: 200,
        materials: ["BUILDING"],
      })
      .expect(200);
    await propose();
    await action(buyer, "BOOK", {}, 403);
    await action(buyer, "CONFIRM");
    assert.equal((await d.get("/api/trips")).body.data.length, 0);
    assert.equal((await other.get("/api/trips")).body.data.length, 0);
    await action(owner, "VEHICLES", {}, 403);
    await action(buyer, "VEHICLES", { day: "2098-12-31" }, 400);
    await action(
      buyer,
      "VEHICLES",
      { day: "2098-12-31", time: "14:00", departure: "2098-12-31T14:30" },
      409,
    );
    await action(buyer, "VEHICLES", { time: "14:00", day: "2099-01-02" }, 200);
    await action(buyer, "VEHICLES", { time: "14:00", day: "2020-01-01" }, 409);
    const quote = await action(buyer, "VEHICLES", {
      day: "2099-01-01",
      time: "14:00",
    });
    assert.equal(quote.day, "2099-01-01");
    assert.equal(quote.offers.length, 2);
    const day = "2098-12-31";
    const pick = async () =>
      (
        await action(buyer, "VEHICLES", {
          day,
          time: "14:00",
          departure: day + "T15:30",
        })
      ).offers.find((o) => o.trucks[0].driver_id === other.uid).key;
    const vehicle = await pick();
    await other.patch("/api/drivers/me").send({ per_km: 31 }).expect(200);
    await action(
      buyer,
      "BOOK",
      { day, time: "14:00", departure: day + "T15:30", vehicle },
      409,
    );
    await action(buyer, "BOOK", {
      day,
      time: "14:00",
      departure: day + "T15:30",
      vehicle: await pick(),
    });
    assert.equal((await d.get("/api/trips")).body.data.length, 0);
    const trip = (await other.get("/api/trips")).body.data[0];
    assert.equal(trip.pickup_date, day);
    assert.equal(trip.start_at, day + "T14:00");
    assert.equal(trip.departure, day + "T15:30");
    assert.notEqual((await order()).plan.ready_at, trip.start_at);
    assert.equal(trip.agreed, 3100);
    await other
      .patch("/api/trips/" + trip.id)
      .send({ status: "REJECTED" })
      .expect(200);
    const alternatives = await action(buyer, "VEHICLES", {
      day,
      time: "14:00",
      departure: day + "T15:30",
    });
    assert.equal(alternatives.offers.length, 1);
    await action(buyer, "BOOK", {
      day,
      time: "14:00",
      departure: day + "T15:30",
      vehicle: alternatives.offers[0].key,
    });
    assert.equal((await d.get("/api/trips")).body.data[0].pickup_date, day);
    assert.equal((await order()).total, 160);
  });

if (process.env.RUN_MYSQL !== "yes")
  test("Warehouse readiness supersedes a previous checkout deadline", async (t) => {
    const { ctx, owner, buyer, action, order } = await scenario(t);
    const { id, checkout } = await order();
    assert.ok(!checkout.required_date);
    await ctx.db.query(
      "UPDATE checkouts SET required_date=? WHERE order_id=?",
      ["2098-01-01", id],
    );
    const plan = {
      ready_at: "2098-01-05T10:00",
      pack_days: 4,
      loading: 60,
      packing: 0,
      minimum_capacity: 0,
    };
    await action(
      owner,
      "PROPOSE",
      { ...plan, ready_at: "2000-01-01T10:00" },
      400,
    );
    await action(owner, "PROPOSE", plan);
    await action(buyer, "CONFIRM");
    await action(buyer, "VEHICLES", { day: "2098-01-05", time: "09:59" }, 409);
    const slot = { day: "2098-01-06", time: "15:00" };
    const { offers } = await action(buyer, "VEHICLES", slot);
    await action(buyer, "BOOK", { ...slot, vehicle: offers[0].key });
    assert.equal((await order()).plan.slots[0].start_at, "2098-01-06T15:00");
  });


if (process.env.RUN_MYSQL !== "yes")
  test("offline scheduled driver, missed cutoff and opt-in reassignment", async t=>{
    const {ctx,owner,buyer,d,action,order}=await scenario(t);
    await ctx.db.update("drivers",d.uid,{plate:"KA02",phone:"9876543211"});
    const other=await ctx.add("driver");
    await other.patch("/api/drivers/me").send({online:true,per_km:15}).expect(200);
    await other.patch("/api/drivers/space").send({length_cm:400,width_cm:200,height_cm:200,materials:["BUILDING"]}).expect(200);
    const shift={begins:"2098-01-01T06:00",ends:"2098-01-01T10:00"};
    await d.post("/api/drivers/shifts").send(shift).expect(201);
    await d.post("/api/drivers/shifts").send(shift).expect(409);
    await d.patch("/api/drivers/me").send({online:false}).expect(200);
    await action(buyer,"RETARGET",{required_at:shift.ends});
    await action(owner,"PROPOSE",{ready_at:shift.begins,pack_days:1,loading:30,packing:5,
      travel_minutes:180,minimum_capacity:0,quantities:[8]});
    await action(buyer,"CONFIRM");
    const when={day:"2098-01-01",time:"06:00"};
    await action(buyer,"VEHICLES",{...when,time:"06:01"},409);
    const result=await action(buyer,"VEHICLES",when);
    const offer=result.offers.find(x=>x.trucks[0].driver_id===d.uid);
    await action(buyer,"BOOK",{...when,autoReplace:true,vehicle:offer.key});
    const id=(await order()).plan.slots[0].id;
    await d.patch("/api/trips/"+id).send({status:"REJECTED"}).expect(200);
    const replacement=(await other.get("/api/trips")).body.data[0];
    assert.equal(replacement.status,"REQUESTED");
    assert.equal(replacement.agreed,1800);
    assert.equal((await order()).plan.slots.length,1);
  });

if (process.env.RUN_MYSQL !== "yes")
  test("approve packing before route distance, enforce deadline at booking", async t => {
    const {ctx,owner,buyer,action,order}=await scenario(t);
    const {id}=await order();
    await ctx.db.update("shipment_plans",id,{distance_km:null});
    await action(buyer,"RETARGET",{required_at:"2098-01-01T10:00"});
    await action(owner,"PROPOSE",{ready_at:"2098-01-01T06:00",loading:30,quantities:[8]});
    await action(buyer,"CONFIRM");
    const plan=(await order()).plan;
    assert.equal(plan.phase,"CONFIRMED");
    assert.equal(plan.slots.length,0);
    const pickup={day:"2098-01-01",time:"06:00"};
    await action(buyer,"VEHICLES",pickup,409);
    await action(buyer,"DISTANCE",{distance:120});
    await action(buyer,"VEHICLES",{...pickup,time:"06:01"},409);
    const options=await action(buyer,"VEHICLES",pickup);
    assert.equal(options.schedule.eta,"2098-01-01T10:00");
    assert.ok(options.offers.length);
  });
