"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- next service day (when today's buses are done) ----------
let tomorrow=null;   // {first: ms of first departure, rides:[ms...]} or {none:true}
async function loadTomorrow(){
  if(tomorrow||!REF) return; tomorrow={loading:true}; const g=DIR_GEN;
  try{
    // the next day with service: tomorrow, or up to 3 days ahead (Friday evening -> Saturday night / Sunday)
    for(let k=1;k<=3;k++){ const rt=await getPages("routes+"+k,routesUrl(dayIL(k)));
      const refs=lineRefs(), rr=rt.filter(x=>refs.includes(x.line_ref)); if(!rr.length) continue;
      const rs=[]; for(const r of rr) rs.push(...(await publishedRides("rides+"+k,r.id)).map(x=>Date.parse(x.start_time)).filter(Number.isFinite));
      rs.sort((a,b)=>a-b); if(genStale(g)) return;
      if(rs.length){ tomorrow={first:rs[0],rides:rs,k,day:new Date(Date.now()+k*86400000).toLocaleDateString("en-GB",{weekday:"short",timeZone:TZ})}; break; } }
    if(!genStale(g)&&tomorrow?.loading) tomorrow={none:true};
  }catch(e){ if(genStale(g)) return; log("tomorrow lookup failed: "+e.message); tomorrow=null; }
  if(genStale(g)) return; render();
}
function nextServiceText(){
  if(!tomorrow||tomorrow.loading) { loadTomorrow(); return ""; }
  if(tomorrow.none) return "";
  const s=myStop(), t=tomorrow.first+(s&&Number.isFinite(s.off)?s.off*1000:0);
  return `First bus ${tomorrow.k>1?"on "+tomorrow.day:"tomorrow"}${s?" at your stop":""}: <b>${hm(t)}</b>`;
}

// ---------- my stop ----------
function myStop(){return stops.find(s=>s.code===MY_STOP)||null;}
function toStop(){return stops.find(s=>s.code===TO_STOP)||null;}
const stopNote=s=>s&&s.pu===1&&s.dof!==1?"drop-off only":s&&s.dof===1&&s.pu!==1?"boarding only":"";
const stopCls=s=>s&&s.pu===1&&s.dof!==1?" dropoff":s&&s.dof===1&&s.pu!==1?" boardonly":"";
function setToStop(code){ { const s0=stops.find(x=>x.code===String(code)); if(code&&s0&&s0.dof===1){ toast(`${shortName(s0.name)}: boarding only, you can't get off here`); return; } } TO_STOP=code?String(code):""; store("tostop:"+LINE+":"+REF,TO_STOP||null); setUrl();
  const s=toStop(); toast(s?`Getting off: ${s.name}`:"Getting-off stop cleared"); drawStops(); render(); }
function clearMyStop(){ MY_STOP=""; store("mystop:"+LINE+":"+REF,null); setUrl(); toast("Boarding stop cleared"); drawStops(); render(); }
// A station tap sets From (boarding) or To (getting off), in the line's direction:
//  tapping From/To clears it; first tap or before From -> From; after To (or after From with no To) -> To;
//  between them: To if the selected bus has already passed From (you're on it); otherwise the nearer one on the
//  strip as drawn, and the middle 15% goes to To (the destination is what people refine).
function tapStation(code){
  code=String(code); let x=stops.findIndex(s=>s.code===code); if(x<0) return;
  { const s0=stops[x], only=stopNote(s0);   // a stop with one possible role needs no From/To guess
    if(only&&code!==MY_STOP&&code!==TO_STOP){
      const fi0=stops.findIndex(s=>s.code===MY_STOP), ti0=stops.findIndex(s=>s.code===TO_STOP);
      if(only==="drop-off only"){ if(fi0>=0&&x<=fi0){ toast(`${shortName(s0.name)}: drop-off only, it is before your boarding stop`); return; } return setToStop(code); }
      if(ti0>=0&&x>=ti0) TO_STOP="";
      return setMyStop(code); } }
  if(code===MY_STOP) return clearMyStop();
  if(code===TO_STOP) return setToStop("");
  const fi=stops.findIndex(s=>s.code===MY_STOP), ti=stops.findIndex(s=>s.code===TO_STOP);
  if(fi<0){ if(ti>=0&&x>=ti) TO_STOP=""; return setMyStop(code); }
  // out-and-back loops: From/To are places. A station before From whose facing twin comes after it means
  // "I'm going there": use the twin (same place, the pass this bus actually reaches it on)
  if(x<fi&&STRIP_TWIN[x]!=null&&STRIP_TWIN[x]>fi){ x=STRIP_TWIN[x]; code=stops[x].code; }
  if(x<fi) return setMyStop(code);
  if(ti<0||x>ti) return setToStop(code);
  const sb=SEL_BUS&&lastModel.find(b=>b.ref===SEL_BUS);
  if(sb&&!sb.stale&&passedStop(sb,stops[fi])) return setToStop(code);
  const UX=i=>LOOPK>=0&&stripU?stripU[i]:SX(i), r=(UX(x)-UX(fi))/((UX(ti)-UX(fi))||1);
  return r<0.425?setMyStop(code):setToStop(code);
}
function setMyStop(code){
  { const s0=stops.find(x=>x.code===String(code)); if(s0&&s0.pu===1){ toast(`${shortName(s0.name)}: drop-off only, you can't board here`); drawStops(); render(); return; } }
  MY_STOP=String(code); store("mystop:"+LINE+":"+REF,MY_STOP); setUrl();
  const s=myStop(); toast(s?`My stop: ${s.name}`:"My stop set"); log("my stop = "+MY_STOP);
  liveTurn=0; liveRetryAt=0;      // ask the feed about this stop next
  drawStops(); render();
}

// ---------- data state ----------
// @route-model
const vehicles=new Map();          // ref -> Map(fix id -> row)
const rideStart=new Map();         // ref -> scheduled ride start (ms)
const identityTime=new Map();
const vehTrip=new Map();           // ref -> journey number (no date)
const liveEta=new Map();           // ref -> Map(stop code -> {eta, seen})
let newestMs=null, strideNewestMs=null;
// @end-route-model
// Set the endpoint at deployment. Each immutable response covers one line direction.
const SNAP_URL=document.querySelector('meta[name="pluribus-snapshots"]').content;
// Shared snapshots when the Worker answers; on failure the page polls Stride itself (road, traffic, ETAs) and asks the
// Worker again after a minute (it keeps building the line meanwhile).
let snapshotBase="", snapRetryAt=0;   // snapshotBase: set while the page shows the Worker's snapshots
const SNAP_WAIT_MS=15000;   // a warm read takes <1 s; a line the Worker builds first answers in seconds (stage "buses")
let pendingSnapshot=null;
function readSharedSnapshot(label,ref){
  const url=SNAP_URL+"/"+encodeURIComponent(LINE)+"/"+ref, generation=DIR_GEN;
  if(pendingSnapshot?.url===url && pendingSnapshot.generation===generation) return pendingSnapshot.promise;
  const entry={url,generation}; pendingSnapshot=entry;
  entry.promise=getJSON(label,url,90000,false).finally(()=>{if(pendingSnapshot===entry) pendingSnapshot=null;});
  return entry.promise;
}
async function readPollSnapshot(ref){
  let timer;
  try{return await Promise.race([readSharedSnapshot("route snapshot",ref),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error("snapshot wait expired")),SNAP_WAIT_MS);
  })]);}finally{clearTimeout(timer);}
}
let sharedRoute=null;
function drawSnapshotRoad(data){
  if(!road && String(data.ref)===String(REF) && data.line===String(LINE) && Array.isArray(data.road)&&data.road.length>1){setTracedRoad(data.road,data.roadPaces);drawStops();}
}
function applySnapshot(data){
  if(data.schema!==1 || data.line!==String(LINE) || data.ref!==String(REF) ||
     !Number.isFinite(data.asOf) || Date.now()-data.asOf>180000 || data.asOf>Date.now()+60000 ||
     !Array.isArray(data.rows) || !Array.isArray(data.arrivals) || !Array.isArray(data.road) || data.road.length<2 || !Array.isArray(data.live))
    throw Error("Invalid or expired route snapshot");
  if(sharedRoute && sharedRoute.ref===data.ref && (sharedRoute.asOf>data.asOf || sharedRoute.id===data.id)) return;   // older, or already shown
  const same=stopsDrawnOn(data.road);   // the road and stations on screen: keep them as they are
  const keep=data.stage==="buses"&&!data.arrivals.length&&sharedRoute?.ref===data.ref;   // first stage after a rebuild (e.g. a deploy)
  const byBus=keep?sharedRoute.byBus:new Map(data.arrivals.map(([bus,entries])=>[bus,new Map(entries)]));
  const visits=new Map(data.live.map(([bus,entries])=>[bus,new Map(entries)]));
  for(const m of [vehicles,rideStart,vehTrip,identityTime,liveEta]) m.clear();
  newestMs=null; strideNewestMs=null;
  merge(data.rows);
  for(const [bus,entries] of visits) liveEta.set(bus,entries);
  sharedRoute={ref:data.ref,asOf:data.asOf,id:data.id,byBus,road:same?routePts:data.road,newest:data.newestObservation??null};
  const shown=prof, shownLen=routeLen();
  setTracedRoad(same?routePts:data.road,data.roadPaces);
  if(!same) drawStops();   // a different road rebuilds the traffic boxes, which clears the congestion
  if(data.stage!=="buses"||data.profile){
    prof=data.profile; probeAt=data.asOf; probeState=data.probeState; probeInfo=data.probeInfo; }
  else if(!prof&&shown&&Math.abs(shownLen-routeLen())<50) prof=shown;   // first stage, no traffic yet: keep what is shown (and the shimmer)
  liveState=data.liveState; snapshotBase=SNAP_URL;
  saveProf();
  const sig=tracedKey()+":"+trafficRoadKey()+":"+!!roadPaces;   // keep its road for an instant start (when it changed)
  if(applySnapshot.roadSig!==sig){ applySnapshot.roadSig=sig; store(tracedKey(),JSON.stringify({t:Date.now(),p:data.road,paces:roadPaces,cov:"shared"})); }
}
// @route-model
let liveState="untried", liveRetryAt=0, liveTurn=0, liveFails=0;
let refreshErr="", inFlight=false, timer=null, lastRun=0, nextAt=0, okCount=0, failCount=0;

function q(from,to,ref=REF){return `${API}/siri_vehicle_locations/list?siri_routes__line_ref=${ref}&recorded_at_time_from=${encodeURIComponent(new Date(from).toISOString())}&recorded_at_time_to=${encodeURIComponent(new Date(to).toISOString())}&limit=${LIMIT}`;}
// Stride filters by one route id: a line made of several routes (TWINS) needs one query each
async function strideGet(label,from,to){ const refs=lineRefs(); if(refs.length===1) return getPages(label,q(from,to));
  const pages=await Promise.all(refs.map((x,i)=>getPages(label+(i?"/"+x:""),q(from,to,x))));
  return pages.flat(); }
async function fetchStride(){
  const now=Date.now(),to=now+5*60000;
  if(strideNewestMs) return strideGet("stride+",Math.max(strideNewestMs-60000,now-FIRST_WINDOW_MIN*60000),to);
  try{return await strideGet("stride-30m",now-FIRST_WINDOW_MIN*60000,to);}
  catch(e){if(!/timed out/.test(e.message))throw e;return strideGet("stride-20m",now-20*60000,to);}
}
// Live: ONE stop per refresh (curlbus rate-limits); my stop every other turn, then terminus and stops spread along the route.
// The live feed only reports buses APPROACHING the stop asked about. So: every other turn my stop; the other turns
// the stop just ahead of each bus on the road, in rotation (fixed spread of stops until any bus is known).
// the stop just ahead of each bus on the road, the selected bus (the one I watch or ride) first
function liveAhead(){
  // ahead of where it is drawn: a bus behind its drawn place still approaches that stop (the feed lists the upcoming buses)
  const next=b=>{ const a=busNowAlong(b), s=stops.find(x=>x.along>a+150)??(b.along<stops[stops.length-1].along-150?stops[stops.length-1]:null); return s?s.code:null; };
  const bs=lastModel.filter(b=>!b.stale&&b.off<300).sort((a,b)=>(b.ref===SEL_BUS)-(a.ref===SEL_BUS));
  return [...new Set(bs.map(next).filter(Boolean))];
}
// with no bus known yet: three stops spread along the line (the feed lists the buses approaching each)
function liveSpread(){ const n=stops.length; return n?[n-1,Math.round(n*0.65),Math.round(n*0.35)].map(i=>stops[Math.min(n-1,Math.max(0,i))].code):[]; }
function liveStopCode(){
  if(!stops.length) return null;
  const ahead=liveAhead(), others=ahead.length?ahead:liveSpread(), turn=liveTurn++;
  if(MY_STOP&&turn%2===0) return MY_STOP;
  return others[Math.floor(turn/2)%others.length];
}
async function fetchLive(code, arrivals=liveEta){
  const generation=DIR_GEN;
  if(Date.now()<liveRetryAt) return null;
  code??=liveStopCode(); if(!code) return null;
  let d;
  try{ d=await getJSON(`live-${code}`,`${LIVE_BASE}/${code}`,25000,false,{Accept:"application/json"}); }
  catch(e){
    if(genStale(generation)) return null;
    const lim=/HTTP 429/.test(e.message), blocked=/CORS|network/.test(e.message); liveFails++;
    if(lim||blocked||liveFails>=3){   // one-off server errors (e.g. curlbus 500 for one stop) just skip a turn
      liveState=lim?"rate-limited":blocked?"blocked":"error"; liveRetryAt=Date.now()+(lim?5:2)*60000;
      log(`live ${liveState} (${liveFails} failures); retry in ${lim?5:2} min`);
    } else { if(liveState==="ok") liveState="ok-warn"; log(`live stop ${code} failed (${e.message}); keeping last data`); }
    return null;
  }
  if(genStale(generation)) return null;
  const respMs=parseTs(d&&d.timestamp), best=new Map(); let total=0,noLoc=0;
  for(const sc in (d&&d.visits)||{}) for(const v of d.visits[sc]||[]){
    total++;
    if(!lineRefs().some(x=>String(x)===String(v.line_id))) continue;
    const vr=String(v.vehicle_ref??("trip:"+v.trip_id)), eta=parseTs(v.eta);
    if(v.trip_id) updateIdentity(vr,parseTs(v.timestamp),NaN,jnum(v.trip_id));
    if(Number.isFinite(eta)){ if(!arrivals.has(vr)) arrivals.set(vr,new Map()); arrivals.get(vr).set(String(sc),{eta,seen:Date.now()}); }
    if(!v.location){noLoc++;continue;}
    const ms=parseTs(v.timestamp);
    if(!Number.isFinite(ms)||ms>Math.min(Date.now(),Number.isFinite(respMs)?respMs:Infinity)+60000){noLoc++;continue;}
    const row={id:`L:${vr}:${ms}`,live:true,recorded_at_time:new Date(ms).toISOString(),lat:+v.location.lat,lon:+v.location.lon,velocity:null,bearing:null,siri_ride__vehicle_ref:vr};
    if(!best.has(vr)||ms>tms(best.get(vr))) best.set(vr,row);
  }
  liveState="ok"; liveFails=0;
  log(`live ${code}: ${total} visits; this line: ${best.size} with position, ${noLoc} without`);
  return [...best.values()];
}
function updateIdentity(ref,observed,start,journey){
  if(!Number.isFinite(observed)||observed<(identityTime.get(ref)??-Infinity)) return;
  if(!journey&&!Number.isFinite(start)) return;
  if(journey&&vehTrip.has(ref)&&journey!==vehTrip.get(ref)) rideStart.delete(ref);
  if(Number.isFinite(start)&&rideStart.has(ref)&&start!==rideStart.get(ref)) vehTrip.delete(ref);
  if(journey) vehTrip.set(ref,journey);
  if(Number.isFinite(start)) rideStart.set(ref,start);
  identityTime.set(ref,observed);
}
function merge(rows){
  let added=0;
  for(const r of rows){
    if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||!Number.isFinite(tms(r))||(r.lat===0&&r.lon===0)) continue;
    const ref=String(r.siri_ride__vehicle_ref??r.siri_ride__id??"?");
    if(!vehicles.has(ref)) vehicles.set(ref,new Map());
    const m=vehicles.get(ref); if(!m.has(r.id)) added++; m.set(r.id,r);
    if(newestMs===null||tms(r)>newestMs) newestMs=tms(r);
    if(!r.live){
      if(strideNewestMs===null||tms(r)>strideNewestMs) strideNewestMs=tms(r);
      const st=Date.parse(r.siri_ride__scheduled_start_time); 
      updateIdentity(ref,tms(r),st,jnum(r.siri_ride__journey_ref));
    }
  }
  if(newestMs!==null){const cut=newestMs-HISTORY_MIN*60000;
    for(const[ref,m]of vehicles){for(const[id,f]of m)if(tms(f)<cut)m.delete(id);if(!m.size)vehicles.delete(ref);}}
  const now=Date.now();
  for(const[vr,m]of liveEta){for(const[c,e]of m)if(now-e.seen>30*60000||e.eta<now-10*60000)m.delete(c);if(!m.size)liveEta.delete(vr);}
  return added;
}
// @end-route-model

