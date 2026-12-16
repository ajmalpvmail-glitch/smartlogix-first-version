import test from "node:test";
import assert from "node:assert/strict";
import { setup, store, driver } from "./helpers.js";

test("missing catalog fields are completed once, preview is read-only and only customers can book",async t=>{
  const ctx=await setup(t);
  const {owner}=await store(ctx);
  const buyer=await ctx.add("customer");
  const warehouse_id=(await owner.get("/api/products")).body.data[0].warehouse_id;
  const product_id=(await owner.post("/api/products").send({
    name:"Rice 25", warehouse_id, category_id:1, photo:driver.photo, available:10,
    minimum:1, price:40, spec:{sku:"B25",material:"FOOD",unit_type:"Bag",length_cm:60,width_cm:40}
  }).expect(201)).body.data.id;
  await ctx.db.update("products",product_id,{status:"APPROVED"});
  const body={items:[{product_id,quantity:8}],mode:"PARTIAL",destination:"Mumbai",
    checkout:{method:"TRANSPORT",destination:"Mumbai",address:"Market",contact:"Buyer",phone:"0000000000"}};
  const preview=(await buyer.post("/api/procurement/preview").send(body).expect(201)).body.data;
  assert.equal(preview.sites[0].summary.pending,true);
  body.signature=preview.sites.map(s=>s.items.map(i=>[i.product_id,i.quantity,i.price,i.unit_kg,i.length_cm,i.width_cm,i.height_cm]));
  const oid=(await buyer.post("/api/procurement").send(body).expect(201)).body.data.orders[0];
  const path="/api/orders/"+oid;
  await owner.patch(path).send({status:"ACCEPTED"}).expect(200);
  const packing=path+"/packing";
  const data={action:"PREVIEW",revision:0,ready_at:"2099-01-01T09:00",loading:30};
  await owner.patch(packing).send(data).expect(400);
  data.measurements={[product_id]:{unit_kg:25,length_cm:99,height_cm:20,pack_days:0}};
  const plan=(await owner.patch(packing).send(data).expect(200)).body.data;
  assert.equal(plan.gross,200);
  assert.equal(plan.summary.m3,0.384);
  assert.equal(plan.data.pack_days,0);
  assert.equal(await ctx.db.one("SELECT * FROM product_units WHERE product_id=?",[product_id]),undefined);
  await owner.patch(packing).send({...data,action:"PROPOSE",minimum_capacity:8000,fare:10000}).expect(200);
  const p=(await buyer.get("/api/orders")).body.data[0].plan;
  assert.equal(p.proposal.summary.options[0].capacity,750);
  assert.equal(p.proposal.data.minimum_capacity,0);
  assert.equal(p.proposal.data.fare,undefined);
  assert.equal(p.slots.length,0);
  assert.equal((await ctx.db.one("SELECT * FROM product_units WHERE product_id=?",[product_id])).unit_kg,25);
  await buyer.patch(packing).send({action:"CONFIRM",revision:p.revision}).expect(200);
  await owner.patch(packing).send({action:"BOOK",revision:p.revision+1}).expect(403);
});
