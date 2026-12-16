import { z } from "zod";
import { id, check } from "../validation.js";
import { india } from "../services/sourcing.js";
import { record } from "../services/fulfillment.js";

const clock = z.iso.datetime({local:true,precision:-1});
const position = z.object({
  lat:z.number().min(-90).max(90), lon:z.number().min(-180).max(180),
  measured:z.number().int().positive(),
});
async function replaceFix(db,table,key,value,body) {
  if(body.stop===true){
    await db.query("DELETE FROM "+table+" WHERE "+key+"=?",[value]);
    return true;
  }
  const fix=position.parse(body);
  check(Math.abs(Date.now()-fix.measured)<=60000,400,"Refresh GPS and check device time");
  fix.measured=Math.min(Date.now(),fix.measured);
  const prior=await db.one("SELECT measured FROM "+table+" WHERE "+key+"=?",[value]);
  if(prior && prior.measured>fix.measured)return true;
  await db.query("DELETE FROM "+table+" WHERE "+key+"=?",[value]);
  await db.insert(table,{[key]:value,...fix});
  return true;
}
export function tracking(route) {
  route("get","/drivers/shifts","driver",({db,user})=>
    db.query("SELECT * FROM driver_shifts WHERE driver_id=? ORDER BY begins",[user.id]));
  route("post","/drivers/shifts","driver",async({db,user,body})=>{
    const begins=clock.parse(body.begins),ends=clock.parse(body.ends);
    check(ends>begins && ends>india(),400,"Choose a valid shift in IST");
    await db.one("SELECT id FROM drivers WHERE id=? FOR UPDATE",[user.id]);
    check(!await db.one("SELECT id FROM driver_shifts WHERE driver_id=? AND begins<? AND ends>?",[user.id,ends,begins]),409,"Overlapping shift");
    return {id:await db.insert("driver_shifts",{driver_id:user.id,begins,ends})};
  });
  route("delete","/drivers/shifts/:id","driver",async({db,user,params})=>{
    await db.one("SELECT id FROM drivers WHERE id=? FOR UPDATE",[user.id]);
    await db.query("DELETE FROM driver_shifts WHERE id=? AND driver_id=?",[id.parse(params.id),user.id]);
    return true;
  });
  route("patch","/drivers/gps","driver",async({db,user,body})=>{
    const d=await db.one("SELECT online FROM drivers WHERE id=? FOR UPDATE",[user.id]);
    check(d?.online || body.stop===true,409,"Go online before sharing pickup location");
    return replaceFix(db,"pickup_fixes","driver_id",user.id,body);
  });
  route("patch","/trips/:id/gps","driver",async({db,user,body,params})=>{
    const tid=id.parse(params.id);
    check(await db.one("SELECT id FROM trips WHERE id=? AND driver_id=? AND status='STARTED' FOR UPDATE",[tid,user.id]));
    return replaceFix(db,"trip_fixes","trip_id",tid,body);
  });
  route("post","/trips/:id/reconfirm","driver",async({db,user,params})=>{
    const tid=id.parse(params.id);
    const trip=await db.one("SELECT x.order_id FROM trips t JOIN order_trips x ON t.id=x.trip_id WHERE t.id=? AND t.driver_id=? AND t.status='ACCEPTED' FOR UPDATE",[tid,user.id]);
    check(trip);
    const result=await db.query("UPDATE dispatch_alerts SET confirmed=1 WHERE trip_id=? AND confirmed=0",[tid]);
    if(result.affectedRows)await record(db,user.id,trip.order_id,tid,"Driver reconfirmed");
    return true;
  });
  route("get","/trips/:id/map","customer driver admin",async({db,user,params})=>{
    const fix=await db.one("SELECT t.customer_id,t.driver_id,g.lat,g.lon FROM trips t JOIN trip_fixes g ON g.trip_id=t.id WHERE t.id=? AND t.status='STARTED' AND g.measured>=?",[id.parse(params.id),Date.now()-300000]);
    check(fix && (user.role==="admin" || user.id===fix.customer_id || user.id===fix.driver_id));
    check(process.env.AZURE_MAPS_KEY,409,"Azure Maps is not configured");
    const query=new URLSearchParams({"api-version":"2024-04-01",tilesetId:"microsoft.base.road",zoom:13,
      center:fix.lon+","+fix.lat,pins:"default||'Truck'"+fix.lon+" "+fix.lat,width:640,height:320});
    const result=await fetch("https://atlas.microsoft.com/map/static?"+query,{
      headers:{"subscription-key":process.env.AZURE_MAPS_KEY},signal:AbortSignal.timeout(5000)});
    check(result.ok,502,"Map unavailable");
    return "data:image/png;base64,"+Buffer.from(await result.arrayBuffer()).toString("base64");
  });
}
