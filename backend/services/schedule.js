// All API wall times use minute precision in India, independent of server TZ.
export const wall = ms => new Date(ms + 19800000).toISOString().slice(0,16);
export const epoch = value => Date.parse(value + ":00+05:30");
export function timing(data, distance, target, pickup=data.ready_at, departure) {
  const travel = data.travel_minutes ?? (distance ? Math.ceil(distance * 1.5) : null);
  if (!travel) return null;
  const buffer = data.buffer ?? 30;
  const loaded = epoch(pickup) + data.loading * 60000;
  const end = (departure ? epoch(departure) : loaded) + (travel + buffer)*60000;
  const latest = target ? wall(epoch(target) - (data.loading + travel + buffer)*60000) : null;
  return { travel, buffer, latest, eta:wall(end), late:!!target && end>epoch(target) };
}
export function kmBetween(a,b) {
  const rad = Math.PI/180;
  const h = Math.sin((a.lat-b.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(h)));
}
export function serviceable(d,day){
  return !d || (!d.maintenance && d.insurance_until>=day && d.fitness_until>=day);
}
export function shiftFits(shifts, start, end) {
  return !shifts.length || shifts.some(s=>s.begins<=start && s.ends>=end);
}
