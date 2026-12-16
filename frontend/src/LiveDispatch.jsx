import React,{useEffect,useState} from "react";
import {api,get,Form,error,date} from "./ui";

export function ShareGPS({path}){
  const [on,toggle]=useState(false),[message,show]=useState("");
  useEffect(()=>{
    if(!on)return;
    let active=true, last=0, busy=false;
    const stop=e=>{if(active){show(error(e));toggle(false)}};
    if(!navigator.geolocation){stop(Error("GPS needs HTTPS or localhost and location permission."));return}
    const report=async p=>{
      if(!active || busy || Date.now()-last<10000)return;
      busy=true;
      last=Date.now();
      try{
        await api.patch(path,{lat:p.coords.latitude,lon:p.coords.longitude,measured:Math.round(p.timestamp)});
        if(active)show("Shared "+date(p.timestamp));
      }catch(e){stop(e)}
      finally{busy=false}
    };
    const opts={enableHighAccuracy:true,maximumAge:5000,timeout:20000};
    const id=navigator.geolocation.watchPosition(report,stop,opts);
    const interval=setInterval(()=>navigator.geolocation.getCurrentPosition(report,stop,opts),30000);
    return ()=>{
      active=false;
      navigator.geolocation.clearWatch(id);
      clearInterval(interval);
      api.patch(path,{stop:true}).catch(()=>{});
    };
  },[on,path]);
  return <div>
    <button type="button" onClick={()=>{show("");toggle(!on)}}>{on?"Stop sharing GPS":"Share live GPS"}</button>
    <small>{message || "Keep this page open while sharing."}</small>
  </div>;
}
export function Calendar({online}){
  const [rows,set]=useState([]),[err,fail]=useState("");
  const refresh=()=>get("/drivers/shifts").then(set).catch(e=>fail(error(e)));
  useEffect(()=>{refresh()},[]);
  return <section>
    {online&&<><p>Share availability with nearby warehouses. Customers see distance only.</p>
      <ShareGPS path="/drivers/gps"/></>}
    <details><summary>Advance availability · IST</summary>
      <p>Adding shifts limits planned offers to those windows, even while offline. Without shifts, online availability applies. Existing bookings stay reserved.</p>
      {rows.map(s=><p key={s.id}>{s.begins.replace("T"," ")} – {s.ends.replace("T"," ")}
        <button type="button" className="link" onClick={()=>api.delete("/drivers/shifts/"+s.id).then(refresh).catch(e=>fail(error(e)))}>Remove</button>
      </p>)}
      {err&&<p role="alert">{err}</p>}
      <Form fields={[["begins","Shift starts","datetime-local"],["ends","Shift ends","datetime-local"]]}
        submit="Add shift" save={async f=>{await api.post("/drivers/shifts",f);fail("");await refresh()}}/>
    </details>
  </section>;
}
export function TripPosition({r,driver}){
  const [image,set]=useState(null),[err,fail]=useState("");
  const path="/trips/"+r.id;
  return <section>
    {driver&&<><p>Share with the customer and administrator during delivery.</p><ShareGPS path={path+"/gps"}/></>}
    {r.gps&&<>
      <p>GPS · {r.gps.lat.toFixed(5)}, {r.gps.lon.toFixed(5)} · {date(r.gps.measured)}</p>
      {r.maps&&<button className="link" onClick={async()=>{
        try{const src=await get(path+"/map");set({src,time:Date.now()});fail("")}catch(e){fail(error(e))}
      }}>{image?"Refresh snapshot":"View Azure map"}</button>}
      {err&&<p role="alert">{err}</p>}
      {image&&<figure><img style={{width:"100%",height:"auto"}} src={image.src} alt="Reported vehicle location"/><figcaption>Map snapshot {date(image.time)}</figcaption></figure>}
    </>}
  </section>;
}
