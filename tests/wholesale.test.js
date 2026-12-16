import test from "node:test";
import assert from "node:assert/strict";
import { timing, kmBetween, shiftFits, serviceable } from "../backend/services/schedule.js";
import { recommend, distribute, usable, classes } from "../backend/services/cargo.js";

test("mixed packaged goods reserve weight and volume independently",()=>{
  const lines=[[100,25,60,40,20],[50,15,50,40,30],[30,10,50,40,20]].map(
    ([quantity,unit_kg,length_cm,width_cm,height_cm])=>({
      quantity,unit_kg,length_cm,width_cm,height_cm,material:"GENERAL",pack_days:0
    }));
  const result=recommend(lines);
  assert.equal(result.gross,3550);
  assert.equal(result.m3,9);
  assert.equal(result.options[0].capacity,4000);
  const truck=classes.find(x=>x.capacity===4000);
  assert.equal(usable(truck.capacity),3600);
  assert.equal(distribute(lines,[truck],3600)[0].weight,3600);
  assert.equal(distribute(lines,[truck],3601),null);
  const bulky=[{...lines[0],quantity:19,unit_kg:1,length_cm:100,width_cm:100,height_cm:100}];
  assert.equal(distribute(bulky,[truck],19),null);
  assert.equal(distribute(bulky,[truck,truck],19).length,2);
});
test("deadline includes loading, travel, buffer and explicit departure in IST",()=>{
  const data={ready_at:"2098-05-01T18:00",loading:30,buffer:30};
  const due="2098-05-02T10:00";
  const plan=timing(data,120,due);
  assert.equal(plan.latest,"2098-05-02T06:00");
  assert.equal(timing(data,120,due,plan.latest).eta,due);
  assert.equal(timing(data,120,due,plan.latest,"2098-05-02T06:31").late,true);
  assert.equal(timing(data,120,"2098-05-02T01:00").latest,"2098-05-01T21:00");
  assert.equal(timing(data,null,due),null);
});
test("driver must cover the full slot; radius is measured in km",()=>{
  const docs={maintenance:0,insurance_until:"2098-05-02",fitness_until:"2098-05-31"};
  assert.ok(serviceable(docs,"2098-05-02"));
  assert.equal(serviceable(docs,"2098-05-03"),false);
  assert.equal(serviceable({...docs,maintenance:1},"2098-05-02"),false);
  const windows=[{begins:"2098-05-02T06:00",ends:"2098-05-02T10:00"}];
  assert.ok(shiftFits(windows,windows[0].begins,windows[0].ends));
  assert.equal(shiftFits(windows,windows[0].begins,"2098-05-02T10:01"),false);
  assert.ok(kmBetween({lat:10,lon:76},{lat:10.01,lon:76})<2);
  assert.ok(kmBetween({lat:10,lon:76},{lat:10.3,lon:76})>20);
});
