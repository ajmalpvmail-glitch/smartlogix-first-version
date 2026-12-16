import { timing, epoch, wall } from "./schedule.js";
import { z } from "zod";
import { check, id } from "../validation.js";
import { fleet, india, dateAfter } from "./sourcing.js";
import { enrich } from "./drivers.js";

export function quoteTrucks(option, fare) {
  if (fare == null)
    return option.trucks.map((t) => ({ ...t, charge: t.estimate }));
  let cents = Math.round(fare * 100) - option.trucks.length;
  let remaining = option.trucks.reduce((a, t) => a + t.weight, 0);
  return option.trucks.map((t) => {
    const share = Math.floor((cents * t.weight) / remaining);
    cents -= share;
    remaining -= t.weight;
    return { ...t, charge: (share + 1) / 100 };
  });
}
export async function choices(db, p, c, body, lock = false) {
  const q = p.proposal;
  const earliest = q.earliest ?? q.data.ready_at;
  const distance = q.data.distance ?? p.distance_km;
  const travel = distance ? Math.ceil(distance / 300) - 1 : 0;

  const day = z.iso.date().parse(body.day);
  const time = z.iso.time({ precision: -1 }).parse(body.time);
  const pickup = day + "T" + time;
  const depart = body.departure
    ? z.iso.datetime({ local: true, precision: -1 }).parse(body.departure)
    : null;
  if (depart)
    check(
      Date.parse(depart + ":00+05:30") >=
        Date.parse(pickup + ":00+05:30") + q.data.loading * 60000,
      409,
      "Allow the full loading duration before departure.",
    );
  check(
    pickup >= earliest &&
      pickup >= india() &&
      Date.parse(pickup + ":00+05:30") + q.data.loading * 60000 > Date.now() &&
      day >= india().slice(0, 10),
    409,
    "Choose a pickup at or after warehouse readiness and no earlier than now (IST).",
  );
  const schedule = timing(q.data, distance, p.required_at, pickup, depart);
  check(!p.required_at || (schedule && !schedule.late),409,"Delivery deadline cannot be met. Request a later time or earlier pickup.");
  const point = body.instant === true ? q.data.point : null;
  if (body.instant) check(point && Math.abs(epoch(pickup)-Date.now())<=15*60000,409,"Nearby dispatch requires a warehouse pin and pickup within 15 minutes.");
  const rejected = await db.query(
    "SELECT t.driver_id FROM trips t JOIN order_trips x ON x.trip_id=t.id WHERE x.order_id=? AND x.pickup_date=? AND t.status='REJECTED'",
    [p.id, day],
  );
  const options = await fleet(db, {
    ...c,
    items: q.items,
    gross: p.actual_kg ?? q.gross,
    day,
    distance,
    minCapacity: q.data.minimum_capacity,
    all: true,
    start: pickup,
    end: schedule?.eta ?? wall(epoch(depart || pickup)+(depart ? 0 : q.data.loading)*60000),
    point,
    lock,
    exclude: rejected.map((r) => r.driver_id),
  });
  const seen = new Set(),
    offers = [],
    drivers = {};
  for (const option of options) {
    const fare = q.data.fare ?? option.cost;
    if (!fare || Math.round(fare * 100) < option.trucks.length) continue;
    const trucks = quoteTrucks(option, q.data.fare);
    const key = JSON.stringify([
      pickup,
      depart,
      trucks.map((t) => [t.driver_id, t.plate, t.charge, t.weight]),
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    offers.push({ key, trucks, freight: fare });
  }
  if (lock) {
    const selected = offers.find((x) => x.key === body.vehicle);
    check(
      selected,
      409,
      "Availability or price changed. Refresh vehicles and choose again.",
    );
    return {
      ...q,
      earliest,
      pickup,
      schedule,
      instant: !!point,
      autoReplace: body.autoReplace === true,
      departure: depart,
      trucks: selected.trucks,
      freight: selected.freight,
    };
  }
  for (const option of offers)
    for (const t of option.trucks) {
      delete t.items;
      if (drivers[t.driver_id]) continue;
      const d = await db.one("SELECT id,photo FROM drivers WHERE id=?", [
        t.driver_id,
      ]);
      await enrich(db, d, {});
      drivers[d.id] = {
        photo: d.photo,
        rating: d.rating,
        completed: d.history.length,
        reviews: d.history
          .filter((r) => r.stars)
          .slice(0, 5)
          .map(({ stars, feedback }) => ({ stars, feedback })),
      };
    }
  return {
    day,
    pickup,

    earliest,
    schedule,
    arrival: distance ? dateAfter(depart?.slice(0, 10) ?? day, travel) : null,
    offers,
    drivers,
  };
}
