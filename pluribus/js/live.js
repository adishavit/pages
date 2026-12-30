"use strict";
window.__appParts=(window.__appParts||0)+1;
// @route-model
// ---------- the live picture of a line: ONE producer ----------
// The snapshot Worker runs it for everyone; this page runs it itself only while the Worker can't answer.
// One step: positions + live ETAs (stage "buses", shown at once), then traffic for the current 5-min window, the
// profile and the predictions (stage "full"). Once per line, in the background: older positions, the stops of the
// other lines on the route (a bus standing there is dwelling, not in a jam) and the traced road; later steps use them.
let produceBg=null, historyOk=false, historyBusy=false, trafficRead=null;

async function produceStep(publish=()=>{},positions=null){   // positions: a read already started (the Worker starts it with the timetable)
  const g=DIR_GEN, now=Date.now();
  const roadReady=!road&&!roadFailed?loadRoad().catch(e=>log("road: "+e.message)):null;   // in parallel with the positions, never before them
  let signalReady;
  const firstUsable=new Promise(resolve=>{ signalReady=resolve; });
  const take=rows=>{ if(genStale(g)||!rows) return rows; merge(rows); publish("rows"); if(rows.length||liveEta.size) signalReady(); return rows; };   // each feed shown as soon as it answers
  const posP=(positions||fetchStride()).then(take), liveP=fetchLive().then(r=>r===null?null:take(r));
  const both=Promise.allSettled([posP,liveP]);
  await Promise.race([firstUsable,both]);
  if(genStale(g)) return false;   // direction changed: let the new one start at once
  await roadReady;
  if(genStale(g)) return false;
  try{ detectPasses(); }catch(e){ log("passes failed: "+e.message); }
  if(vehicles.size||liveEta.size) await publish("buses");
  const [sr,lr]=await both;
  if(genStale(g)) return false;
  if(sr.status==="rejected"&&(lr.status==="rejected"||lr.value===null)) throw sr.reason;
  if(sr.status==="rejected") log("Stride failed: "+sr.reason.message);
  if(!(vehicles.size||liveEta.size)) await publish("buses");
  if(genStale(g)) return false;
  if(!produceBg) produceBg=Promise.allSettled([zoneStops.length?null:loadStopZones(),loadTracedRoad()]);
  if(!historyOk&&!historyBusy){ historyBusy=true; const t0=Date.now();
    strideGet("stride-history",t0-HISTORY_MIN*60000,t0-FIRST_WINDOW_MIN*60000+60000)
      .then(r=>{ if(genStale(g)) return; historyOk=true; log(`history: ${r.length} rows, ${merge(r)} new`); render(); })
      .catch(e=>log("history fetch failed: "+e.message)).finally(()=>{ if(!genStale(g)) historyBusy=false; }); }
  // traffic: once per 5-min window, and again at the next step while some areas did not answer (the Worker gives up
  // waiting for slow areas after a few seconds; they arrive in the background for the next step)
  if(probeState!=="disabled"&&sections.length&&(!probeAt||probeWindow(now).from!==probeWindow(probeAt).from||trafficRead?.failed>0)){
    try{
      const obs=await readTraffic(sections,probeWindow(now));
      if(genStale(g)) return false;
      if(obs.ignoredBoxes){ probeState="disabled"; probeRows=[]; prof=null;
        probeInfo=`Stride ignored the map-box filter (${obs.ignoredBoxes} positions outside) — traffic features off`; log(probeInfo); }
      else if(prof&&obs.areas&&obs.failed>=obs.areas){ trafficRead=obs; log("traffic: no area answered, keeping the last picture"); }   // asked again at the next step
      else{ probeAt=now; probeRows=obs.rows; trafficRead=obs; }
    }catch(e){ log("traffic failed: "+e.message); }
  }
  if(probeAt&&probeState!=="disabled"){ try{
    const t0=Date.now(); buildProfile(); probeState=haveTraffic()?"ok":"no data"; saveProf();
    let drawn=0; if(prof) for(let k=0;k<prof.n;k++) if(cellLevel(k)!=null) drawn++;
    const cov=prof?Math.round(drawn*prof.C/100)/10:0;   // what the strip and map actually colour
    probeInfo=`${prof?prof.obs:0} running measurements from ${prof?prof.veh:0} buses (${prof?prof.dwellPairs:0} at-stop excluded, ${zoneAlong.length} stops on route) · ${cov} km of ${(routeLen()/1000).toFixed(1)} covered · ${probeRows.length} positions · ${trafficRead?trafficRead.areas:0} areas · ${trafficRead?trafficRead.failed:0} failed · model ${Date.now()-t0} ms`;
  }catch(e){ log("profile failed: "+e.message); } }
  try{ const m=buildModel(); recordPredictions(m); lastModel=m; }catch(e){ log("accuracy step failed: "+e.message); }
  await publish("full");
  return !genStale(g);
}
function saveProf(){   // the last congestion picture of this direction, shown at once next time (restoreSavedProf)
  if(prof&&haveTraffic()) store("prof220:"+REF,JSON.stringify({t:Date.now(),L:Math.round(routeLen()),road:trafficRoadKey(),p:trafficProfileData()}));
}
function trafficProfileData(){
  return prof&&{...prof,pace:[...prof.pace],conf:[...prof.conf],plan:[...prof.plan],prior:[...(prof.prior||prof.plan)],nv:[...(prof.nv||[])],mt:[...(prof.mt||[])],freeFlow:[...(prof.freeFlow||[])],mapFlow:[...(prof.mapFlow||[])]};
}
// The browser diagnostics and sampled server shadow consume identical evidence.
// Keep alternative matches at loops. A stale fix from a previous trip cannot
// explain a newer run by the same vehicle.
function trackingInput(b,at){
  const fixes=b.fx.filter(f=>f._sn&&tms(f)<=at&&at-tms(f)<=1800000&&
    (!b.start||!f.siri_ride__scheduled_start_time||Date.parse(f.siri_ride__scheduled_start_time)===b.start)&&
    (!b.start||tms(f)>=b.start-1800000)).map(f=>({
      t:tms(f),a:f._sn.along,off:f._sn.d,matches:snapCands(f.lat,f.lon).map(c=>c.along),
      origin:dist(f.lat,f.lon,stops[0].lat,stops[0].lon),lat:f.lat,lon:f.lon,
      o:f.distance_from_journey_start??f.distance_from_siri_ride_stop_meters??null,v:f.velocity??null,code:f.next_stop_code,order:f.stop_order,live:!!f.live
    }));
  return {ref:String(REF),start:b.start,at,fixes,legs:[...routeLegs(0,routeLen())],
    stops:stops.map(({along,code,name,off})=>({along,code,name,off}))};
}
// The shared picture as sent to every viewer (applySnapshot reads it).
function snapshotOf(stage){
  const asOf=Date.now(), model=buildModel(); lastModel=model;
  const arrivals=model.filter(b=>!b.stale).map(b=>[b.ref,stops.filter(s=>s.along>b.along)
    .map(s=>[s.code,rankedPrediction(b,s)]).filter(([,prediction])=>prediction)]);
  const history=[...vehicles.values()].flatMap(m=>[...m.values()]).filter(r=>tms(r)>=asOf-HISTORY_MIN*60000);
  return {schema:1,stage,line:String(LINE),ref:String(REF),id:VERSION+"/"+REF+"/"+asOf+(stage==="buses"?"b":stage==="route"?"r":""),asOf,
    newestObservation:history.reduce((t,r)=>Math.max(t,tms(r)),0)||null,
    road:routePts,roadPaces:roadPaceShape===routePts?roadPaces:null,profile:trafficProfileData(),
    probeState,probeInfo,rows:history.map(({_sn,...row})=>row),arrivals,
    live:[...liveEta].map(([bus,m])=>[bus,[...m]]),liveState,
    // the line's timetable too: a page draws the line from this at once, while it checks Stride itself
    setup:{ttDate,route,routeOpts,title,twins:TWINS,
      stops:stops.map(({seq,name,city,lat,lon,code,pu,dof,off})=>({seq,name,city,lat,lon,code,pu,dof,off})),
      rides:rides.map(({id,start_time,end_time,journey_ref})=>({id,start_time,end_time,journey_ref}))}};
}
// @end-route-model

// ---------- prediction accuracy (learned on this device) ----------
const METHODS={dep:"Departure time",bayes:"Bayesian",ETA:"Ministry ETA",traffic:"Bus-traffic model",est:"Position estimate",sched:"Timetable + delay",tt:"Timetable"};
const accKey=()=>"accPass2:"+REF;   // per direction (REF changes on an in-place direction switch)
let acc={}; function loadAcc(){ try{acc=JSON.parse(load(accKey()))||{};}catch(_){acc={};} } loadAcc();
const predLog=new Map(), passed=new Set();
// a phone may keep the page open all day: forget bookkeeping older than 3 hours (every 10 minutes)
setInterval(()=>{ const cutH=Math.round((Date.now()-3*3600e3)/1800000), cut=Date.now()-3*3600e3;
  for(const k of passed){ if(+k.split("|").pop()<cutH) passed.delete(k); }
  for(const [k,a] of predLog){ if(!a.length||a[a.length-1].at<cut) predLog.delete(k); }
  for(const m of [rideStart,vehTrip,identityTime]) for(const k of m.keys()) if(!vehicles.has(k)) m.delete(k);
  for(const [k,m] of liveEta){ for(const [c,e] of m) if(e.seen<cut) m.delete(c); if(!m.size) liveEta.delete(k); } },600000);   // live ETAs: by age (a bus may be known only from them)
// @route-model
function logPred(ref,code,m,t){
  if(!Number.isFinite(t)) return;
  const k=ref+"|"+code, now=Date.now(); if(!predLog.has(k)) predLog.set(k,[]);
  const a=predLog.get(k), last=a.filter(x=>x.m===m).pop(); if(last&&now-last.at<50000) return;
  a.push({m,at:now,t}); if(a.length>300) a.splice(0,a.length-300);
}
function methodPreds(b,s){ // every method's prediction for bus b at stop s (ms), or null
  const out={};
  const e=b.etas.find(u=>u.code===s.code); if(e) out.ETA=e.eta;
  if(haveTraffic()){const tt=travelTime(b.along,s.along); if(tt.probe) out.traffic=goT(b)+tt.t*1000;}   // only with real bus-speed data on the way
  const fallback=fallbackSeconds(b.along,s.along,b.sp,tms(b.r),b.start);
  if(fallback!=null) out.est=goT(b)+fallback*1000;
  if(b.start!=null&&Number.isFinite(s.off)){out.tt=b.start+s.off*1000; if(b.delay!=null) out.sched=out.tt+b.delay*60000;}
  // physical floor: a bus with a position can't reach the stop sooner than its remaining distance at 90 km/h
  // (stops a timetable- or delay-based time from saying "now" for a bus that is still 30 km away)
  if(!b.stale&&Number.isFinite(s.along)&&s.along>b.along){ const floor=goT(b)+(s.along-b.along)/25*1000;
    for(const k in out) if(k!=="ETA"&&out[k]<floor) out[k]=floor; }
  return out;
}
// @end-route-model
// OUR estimate: congestion model (speeds of all buses on the way), else the bus's own recent speed
function ourPred(b,s){ if(!b||b.stale) return null; const mp=methodPreds(b,s); const t=mp.traffic??mp.est; return t!=null?Math.max(Date.now(),t):null; }
// the alternative estimate shown beside a time (only when it differs by a minute or more)
function altTxt(b,s,x){ if(!b||x.src==="bayes") return "";
  if(x.src==="traffic"){ const e=methodPreds(b,s).ETA; return e!=null&&Math.abs(e-x.t)>=60000?` · <span title="the operator's (Ministry of Transport) estimate">MoT ~<b>${hm(e)}</b></span>`:""; }
  return x.src!=="est"?oursTxt(ourPred(b,s),x.t):""; }
function oursTxt(t,ref){ return t!=null&&(ref==null||Math.abs(t-ref)>=60000)?` · <span title="our congestion-model estimate">ours ~<b>${hm(t)}</b></span>`:""; }
// selected bus at stop s: {t} (our estimate, else best method), "passed", or null
// @route-model
// A quiet (stale) bus is no proof that it passed: keep it, labeled with when it was last seen. It is predicted by the
// bus-traffic model counted from its last report (goT: a bus that had not left is assumed to have left on time, never
// "now", which slid the time later with every silent minute); else the operator's ETA, the timetable shifted by its
// delay when last seen, the timetable. Replay of 488 trips (484, 480, 19; 22-27 Dec 2026), 10 min silent, MAE min:
// traffic from the last report 3.3-5.1, timetable + delay 11.2-12.0 (-11 bias), traffic from now 9.3-11.9
// (tools/replay/README.md, whatif).
function quietPrediction(b,s){
  const p=methodPreds(b,s), src=["traffic","ETA","sched","tt"].find(k=>Number.isFinite(p[k]));
  return src?{src,t:Math.max(Date.now(),p[src])}:null;
}
function rankedPrediction(b,s){
  if(b.planned) return typeof plannedPrediction==="function"?plannedPrediction(b.start,s):null;   // a selected timetable trip (no report)
  if(typeof tracking!=="undefined"){ const p=tracking.prediction(b,s); if(p) return p; }
  if(b.stale) return quietPrediction(b,s);
  if(snapshotBase){
    // The shared prediction and this bus's observations have independent clocks.
    const shared=sharedRoute?.ref===String(REF)&&Date.now()-sharedRoute.asOf<=180000?sharedRoute:null;
    if(liveEta.get(b.ref)?.get(s.code)?.stopFallback){
      const visit=b.etas.find(u=>u.code===s.code);
      if(visit) return {src:"ETA",t:Math.max(Date.now(),visit.eta)};
    }
    const newerFix=shared&&b.live&&tms(b.r)>(shared.newest??Infinity)+120000;
    if(!newerFix){
      const prediction=shared?.byBus.get(b.ref)?.get(s.code);
      if(prediction) return prediction;
      // A partial or expired snapshot need not mean the bus stopped reporting.
      // Only bridge with recent evidence for this vehicle.
      if(b.stale||Date.now()-tms(b.r)>180000||s.along<=b.along) return null;
      const p=methodPreds(b,s);
      for(const src of ["ETA","traffic","est"])
        if(Number.isFinite(p[src])&&p[src]>=Date.now()-60000) return {src,t:Math.max(Date.now(),p[src])};
      return null;
    }
  }
  const predictions=methodPreds(b,s);
  const src=methodRank(predictions)[0];
  return src?{src,t:Math.max(Date.now(),predictions[src])}:null;
}
// @end-route-model
function bestPred(b,s){ return rankedPrediction(b,s)?.t??null; }
const passedStop=(b,s)=>b.along>s.along+30;
function selAt(sb,s){ if(!sb||!s) return null;
  if(sb.planned) return plannedPrediction(sb.start,s);
  // Projection can glide past a stop while the bus sits in traffic. Only a
  // reported position beyond it can advance the selected trip to its destination.
  if(passedStop(sb,s)) return "passed";
  return rankedPrediction(sb,s); }
// Minutes until t, counted as the phone's clock counts them: the minute that hm(t) shows minus the current minute. A
// countdown then always agrees with the clock time beside it and with the phone's own clock ("17:12 · in 2 min" all
// through 17:10). Every countdown on screen (headline, labels, strip, board) uses it.
function minsTo(t){ return Math.max(0,Math.floor(t/60000)-Math.floor(Date.now()/60000)); }
// waiting time until t: "now" / "N min" / "1 h 25 min" / the clock time once it's 2 h or more away
function waitTxt(t,short){ const m=minsTo(t);
  if(m===0) return "now"; if(m<60) return short?m+"′":m+" min";
  if(m<120) return short?`1h${String(m-60).padStart(2,"0")}`:(m===60?"1 h":`1 h ${m-60} min`); return hm(t); }
// the countdown under a clock time: "now" / "in 2 min" / "in 1 h 5 min" / "in 3 h"
function inTxt(t){ const m=minsTo(t); if(m===0) return "now"; if(m<60) return `in ${m} min`;
  const h=Math.floor(m/60), r=m%60; return `in ${h} h${r?` ${r} min`:""}`; }
// @route-model
function recordPredictions(model){
  for(const b of model){ if(b.stale) continue;
    for(const s of stops){ if(s.along<=b.along+30) continue; const mp=methodPreds(b,s); for(const m in mp) logPred(b.ref,s.code,m,mp[m]); } }
  for(const[vr]of liveEta){ if(model.some(b=>b.ref===vr)) continue; for(const u of upcomingEtas(vr)) logPred(vr,u.code,"ETA",u.eta); }
}
function detectPasses(){
  let n=0;
  for(const[ref,m]of vehicles){
    const fx=[...m.values()].sort((a,b)=>tms(a)-tms(b)); if(routePts.length>1) vehSnaps(fx);
    for(let k=1;k<fx.length;k++){
      const p=fx[k-1],q=fx[k],dt=tms(q)-tms(p); if(dt<=0||dt>8*60000) continue;
      const sp=p._sn||(p._sn=snap(p.lat,p.lon)), sq=q._sn||(q._sn=snap(q.lat,q.lon));
      if(sp.d>200||sq.d>200||sq.along<=sp.along||sq.along-sp.along>6000) continue;
      for(const s of stops){ if(!(s.along>sp.along&&s.along<=sq.along)) continue;
        const tp=tms(p)+(s.along-sp.along)/(sq.along-sp.along)*dt, key=`${ref}|${s.code}|${Math.round(tp/1800000)}`;
        if(passed.has(key)) continue; passed.add(key); n+=scorePass(ref,s,tp); }
    }
  }
  if(n){ store(accKey(),JSON.stringify(acc)); log(`accuracy: scored ${n} predictions`); }
}
function scorePass(ref,s,tp){
  const entries=predLog.get(ref+"|"+s.code)||[];
  let n=0;
  for(const [low,high,target,bucket] of [[1,5,3,"0-5"],[5,15,10,"5-15"],[15,45.001,30,"15-45"]]){
    let anchor=null, nearest=Infinity;
    for(const x of entries){
      const horizon=(tp-x.at)/60000, d=Math.abs(horizon-target);
      if(horizon>=low&&horizon<high&&d<nearest){ nearest=d; anchor=x.at; }
    }
    if(anchor===null) continue;
    const errors={};
    for(const x of entries) if(Math.abs(x.at-anchor)<1000) errors[x.m]=(x.t-tp)/60000;
    for(const [m,e] of Object.entries(errors)){
      const M=acc[m]||(acc[m]={}), B=M[bucket]||(M[bucket]={n:0,abs:0,sgn:0,pairs:{}});
      B.n++; B.abs+=Math.abs(e); B.sgn+=e; n++;
      for(const [other,f] of Object.entries(errors)){
        if(other===m) continue;
        const pair=B.pairs[other]||(B.pairs[other]={n:0,delta:0});
        pair.n++; pair.delta+=Math.abs(e)-Math.abs(f);
      }
    }
  }
  return n;
}
function methodRank(predictions){
  const order=["ETA","traffic","sched","est","tt"];
  if(!predictions) return order;
  const available=order.filter(k=>Number.isFinite(predictions[k]));
  if(!available.length) return [];
  let winner=available[0];
  const h=(predictions[winner]-Date.now())/60000;
  const bucket=h<5?"0-5":h<15?"5-15":h<=45?"15-45":null;
  for(const m of available.slice(1)){
    const pair=acc[m]?.[bucket]?.pairs?.[winner];
    if(pair?.n>=10&&pair.delta<0) winner=m;
  }
  return [winner,...available.filter(k=>k!==winner)];
}
// @end-route-model
function renderAccuracy(){
  const el=$("accTable"); if(!el) return;
  const bks=["0-5","5-15","15-45"], rank=methodRank();
  let h=`<table><tr><th>Method</th>${bks.map(b=>`<th>${b} min ahead</th>`).join("")}</tr>`;
  for(const m of rank){ const M=acc[m]||{};
    h+=`<tr><td>${METHODS[m]}</td>${bks.map(b=>{const B=M[b];return `<td>${B&&B.n?`<b>±${(B.abs/B.n).toFixed(1)}</b> <span class="mut">(${B.n}) ${B.sgn/B.n>=0?"+":""}${(B.sgn/B.n).toFixed(1)}</span>`:`<span class="mut">–</span>`}</td>`;}).join("")}</tr>`; }
  el.innerHTML=h+`</table><div class="mut" style="font-size:11px;margin-top:4px">Average error in minutes (samples) and bias (+ = predicted too late). The countdown compares methods on at least 10 shared stop passages in the same horizon band. Learned on this device only.</div>`;
}
function renderTraffic(){
  const el=$("traffic"); if(!el) return;
  if(probeState==="disabled"||!probeAt){el.innerHTML="";return;}   // details in ⚙︎ Diagnostics
  const hot=trafficHotspots();
  const cov=prof?Math.round(prof.conf.filter((_,k)=>shownTraffic(prof,k)).length*prof.C/100)/10:0;
  if(!hot.length){ el.innerHTML=cov?`<div class="mut" style="font-size:13px;padding:4px 2px">No sustained slowdown detected · ${cov} km with speed data out of ${(routeLen()/1000).toFixed(1)} km</div>`:""; return; }
  let h=`<div class="card"><h4>Traffic</h4>`;
  for(const r of hot){
    const d=r.delay, badge=trafficDelayLabel(d), speed=Math.round(3.6*d.distance/d.current);
    h+=`<div>${r.lv===2?"🔴 Heavy":"🟠 Slow"} · <span class="rtl">${esc(runName(r))}</span>${badge?` · <b>${badge}</b>`:""} <span class="mut">· ${speed} km/h · vs ${delayBaseline(d)}</span></div>`;
  }
  el.innerHTML=h+"</div>";
}

// ---------- derived model ----------
// @route-model
function startOf(ref){
  if(rideStart.has(ref)) return rideStart.get(ref);
  const j=vehTrip.get(ref); if(j){const r=rides.find(x=>jnum(x.journey_ref)===j); if(r) return Date.parse(r.start_time);}
  return null;
}
function offAtAlong(a){ // scheduled seconds from ride start at a distance along the route
  if(stops.length<2||!stops.every(s=>Number.isFinite(s.off))) return null;
  if(a<=stops[0].along) return stops[0].off;
  for(let i=1;i<stops.length;i++){const A=stops[i-1],B=stops[i];
    if(a<=B.along){const f=B.along>A.along?(a-A.along)/(B.along-A.along):0;return A.off+f*(B.off-A.off);}}
  return stops[stops.length-1].off;
}
function alongAtOff(sec){ // inverse of offAtAlong: where the timetable puts a bus sec seconds after its ride start
  if(stops.length<2||!stops.every(s=>Number.isFinite(s.off))) return null;
  if(sec<=stops[0].off) return stops[0].along;
  for(let i=1;i<stops.length;i++){const A=stops[i-1],B=stops[i];
    if(sec<=B.off) return B.off>A.off?A.along+(sec-A.off)/(B.off-A.off)*(B.along-A.along):B.along;}
  return stops[stops.length-1].along;
}
function upcomingEtas(ref){
  const m=liveEta.get(ref); if(!m) return [];
  const now=Date.now(),out=[];
  for(const[c,e]of m){ if(e.eta<now-60000||now-e.seen>15*60000) continue; const s=stops.find(x=>x.code===c); if(s) out.push({code:c,eta:e.eta,s}); }
  return out.sort((a,b)=>a.eta-b.eta);
}
function tripDone(along,fixT){ const L=routeLen(); if(along>=L-300) return true;
  if(along<L-7000||!prof) return false; return Date.now()>fixT+travelTime(along,L).t*1000+120000; }
const OFF_ROUTE_M=600;
// Fixes are ordered by observation time. null means insufficient evidence, zero means stationary.
function recentTripSpeed(fixes,start){
  const last=fixes[fixes.length-1];
  if(!last?._sn) return null;
  const end=tms(last), cutoff=Math.max(end-600000,Number.isFinite(start)?start:-Infinity);
  const first=fixes.find(f=>tms(f)>=cutoff && f._sn);
  if(!first) return null;
  const seconds=(end-tms(first))/1000;
  if(seconds<90) return null;
  return Math.max(0,Math.min(25,(last._sn.along-first._sn.along)/seconds));
}
function fallbackSeconds(along,target,speed,fixTime,start){
  if(speed>2) return (target-along)/speed;
  if(speed!==null || !Number.isFinite(start) || fixTime-start>=600000) return null;
  const from=offAtAlong(along), to=offAtAlong(target);
  return from!=null && to!=null && to>from ? to-from : null;
}
function buildModel(){
  const now=Date.now(), out=[];
  for(const[ref,m]of vehicles){
    const all=[...m.values()].sort((a,b)=>tms(a)-tms(b)), r=all[all.length-1];
    if(newestMs!=null&&newestMs-tms(r)>KEEP_MIN*60000) continue;   // older history is only for "passed my stop"
    if(routePts.length>1) vehSnaps(all);
    const fx=all.filter(f=>tms(r)-tms(f)<=KEEP_MIN*60000);
    const behind=((r.live?newestMs:(strideNewestMs??newestMs))-tms(r))/60000;
    const silentMin=(now-tms(r))/60000, snEnd=routePts.length>1?r._sn.along:0;
    const start=startOf(ref), nd=notDeparted(fx,r,start);
    if(!nd&&silentMin>3&&routePts.length>1&&tripDone(snEnd,tms(r))) continue;   // reached the terminus: trip finished
    const stale=behind>STALE_MIN||silentMin>15;
    const sn=routePts.length<2?{along:0,d:0}:nd&&!nd.at?{along:stops[0].along,d:nd.d}:r._sn;   // driving in: counted from the first stop
    if(!nd&&routePts.length>1&&sn.d>OFF_ROUTE_M&&ref!==SEL_BUS) continue;   // not on this route (depot run, other variant, parked off the road): no tag, no ETA
    const sp=recentTripSpeed(fx,start);
    // heading: from movement, else reported bearing
    let brg=null; const prev=[...fx].reverse().find(f=>f!==r&&dist(f.lat,f.lon,r.lat,r.lon)>30);
    if(prev) brg=brgOf(prev,r);
    else if(Number.isFinite(r.bearing)&&r.bearing>0) brg=r.bearing;
    const ageS=Math.max(0,(now-tms(r))/1000), moveS=Math.max(0,(now-goT({nd,along:sn.along,r,start,stale}))/1000);
    const estAlong=stale?sn.along:projectedAlong(sn.along,sp,moveS);   // traffic model if we have bus speeds
    const etas=upcomingEtas(ref).filter(u=>!Number.isFinite(u.s.along)||u.s.along>=sn.along-150);   // drop stops already passed
    let delay=null, delaySrc="";
    if(start!=null){
      const e=etas[0], so=e&&Number.isFinite(e.s.off)?e.s.off:null;
      if(e&&so!=null){delay=(e.eta-(start+so*1000))/60000;delaySrc="ETA";}
      else{const o=offAtAlong(sn.along); if(o!=null&&sn.d<500){delay=(tms(r)-(start+o*1000))/60000;delaySrc="position";}}
      if(nd&&delaySrc==="position"&&delay<0) delay=0;   // waiting at (or driving to) the first station before its departure: not early
    }
    out.push({ref,fx,r,stale,behind,live:!!r.live,along:sn.along,off:sn.d,sp,brg,ageS,estAlong,start,etas,delay,delaySrc,nd});
  }
  // a grey (stale) bus that a later-departing, up-to-date bus has already overtaken is gone (finished, or stopped
  // reporting): drop it. Recomputed every time, so if it reports again it comes back.
  for(let k=out.length-1;k>=0;k--){ const b=out[k]; if(!b.stale||b.start==null||b.ref===SEL_BUS) continue;
    if(out.some(c=>!c.stale&&c.start!=null&&((c.start>b.start&&c.along>b.along+50)||Math.abs(c.start-b.start)<90000))) out.splice(k,1); }   // or a live bus runs its trip now: live overrides
  return out.sort((a,b)=>b.along-a.along);
}
// @end-route-model
function delayHtml(b){
  if(b.delay==null) return "";
  const d=Math.round(b.delay);
  if(Math.abs(d)<2) return `<span class="d-ok">on time</span>`;
  return d>0?`<span class="d-late">+${d} min late</span>`:`<span class="d-early">${-d} min early</span>`;
}
const depLabel=b=>b.start!=null?hm(b.start):"";
// bus tag text (the line number is the whole screen, so it's left out): big = minutes until the bus reaches the stop
// the countdown is about (busTarget: my boarding stop, or my getting-off stop while I ride it), small = that clock time.
// The same numbers as the headline. No such stop (passed it, or none picked): its departure time, no countdown.
// Before it leaves the first station: big = departure time, small "dep".
function busTag(b){
  const now=Date.now(), a=busNowAlong(b);
  if(b.start!=null&&now<b.start&&a<300) return {big:hm(b.start),small:"dep"};
  const dep=depLabel(b);
  const s=busTarget(b), t=s&&selAt(b,s), ok=t&&t!=="passed";
  if(b.stale) return ok?{big:"~"+waitTxt(t.t,true).replace(/^now$/,"<1′"),small:minsTo(t.t)<120?hm(t.t):""}:{big:dep||"?",small:"no data"};
  return ok?{big:waitTxt(t.t,true).replace(/^now$/,"<1′"),small:minsTo(t.t)<120?hm(t.t):""}:{big:dep||"?",small:""};
}
const busTagHtml=(b,est)=>{ const g=busTag(b); return `${esc(g.big)}<small>${est?"est.":esc(g.small)}</small>`; };
const busName=b=>`${esc(title.num)}${b.start!=null?` <span class="mut" style="font-weight:400">· ${hm(b.start)} dep.</span>`:""}`;
// map tooltip of a bus: time to the stop its label counts down to (else its next stop, with no time)
function busTipHtml(b){
  const q=b.stale?`<br><span class="nodata">No live data since ${hm(tms(b.r))}</span> · position estimated`:"";
  return busTipCore(b)+q;
}
function busTipCore(b){
  const now=Date.now(), a=busNowAlong(b);
  if(b.start!=null&&now<b.start&&a<300) return `Departs ${hm(b.start)}`;
  const s=busTarget(b)||nextStopAfter(b.along);
  if(!s) return "At the end of the line";
  const name=`<span class="rtl">${esc(s.name)}</span>`;
  if(s!==busTarget(b)) return name;
  const t=selAt(b,s);
  if(!t||t==="passed") return name;
  return `<b>${hm(t.t)}</b> · ${inTxt(t.t)}<br>${name}`;
}
function stopAtAlong(a){let s=stops[0];for(const x of stops) if(x.along<=a+30) s=x; return s;}
function nextStopAfter(a){return stops.find(x=>x.along>a+30)||null;}

// "my stop" predictions: Ministry ETA > speed estimate > timetable
function myStopPredictions(model){
  const s=myStop(); if(!s) return [];
  const now=Date.now(), preds=[], seen=new Set();
  const pos=new Map(model.map(b=>[b.ref,b]));
  for(const b of model){                                      // buses with a position: congestion model, else best-ranked method
    if(!b.stale&&b.nd&&s===stops[0]){ preds.push({t:goT(b),src:"dep",ref:b.ref}); seen.add(b.ref); continue; }   // not left the first stop yet
    if(b.along>s.along-30) continue;                          // at or past my stop as of its last fix (atMyStop / passedMyStop)
    if(b.stale){ const x=quietPrediction(b,s); if(x){ preds.push({...x,ref:b.ref,stale:true}); seen.add(b.ref); } continue; }
    const prediction=rankedPrediction(b,s); if(!prediction) continue;
    preds.push({...prediction,ref:b.ref}); seen.add(b.ref);
  }
  for(const[ref,m]of liveEta){const e=m.get(s.code), b=pos.get(ref);  // buses without a position (not moving yet)
    if(seen.has(ref)||(b&&!b.stale&&b.along>s.along+150)) continue;
    if((!snapshotBase || (sharedRoute && now-sharedRoute.asOf<=180000)) && e&&e.eta>=now-60000&&now-e.seen<15*60000){preds.push({t:e.eta,src:"ETA",ref});seen.add(ref);}}
  for(const st of tripClaims(model).free){   // timetable trips with no bus (a bus is a bus: never a second row for its trip)
    const x=plannedPrediction(st,s); if(x&&x.t>=now-60000) preds.push({...x,start:st,plan:planKey(st)});}
  return preds.filter(p=>p.t>=now-60000).sort((a,b)=>a.t-b.t);
}


// ---------- timetable trips with no bus seen ----------
// Key "tt:<start ms>": a timetable trip that no bus is known to run: not on the road yet (Stride lists a trip ~5 min
// before it leaves), or a departure no bus has reported for (cancelled, or the feed is down). It can be selected like a
// bus; once a bus reports for that trip the selection moves to that bus (render).
// PLAN_TRAFFIC: such a trip is predicted as leaving on time: scheduled departure + the bus-traffic model's running time
// from the first station (the same model as a bus waiting there); off: the per-station timetable. The timetable has the
// same run time all day and is 17-25 min early at 45+ min ahead (replay, before departure, MAE min: 484 6.9 vs 11.0,
// 480 8.4 vs 11.6, 19 5.2 vs 10.9). Without traffic data on the way: the timetable.
const PLAN_TRAFFIC=true;
const planKey=st=>"tt:"+st, isPlanKey=k=>typeof k==="string"&&k.startsWith("tt:"), planStart=k=>+String(k).slice(3);
function plannedPrediction(start,s){
  if(!s||!Number.isFinite(start)) return null;
  const now=Date.now(), off=Number.isFinite(s.off)?s.off:0, s0=stops[0], dep=start+(Number.isFinite(s0?.off)?s0.off:0)*1000;
  if(PLAN_TRAFFIC&&s!==s0&&haveTraffic()){ const r=travelTime(s0.along,s.along); if(r.probe) return {src:"traffic",t:Math.max(now,dep+r.t*1000)}; }
  return {src:"tt",t:start+off*1000};
}
// where a trip with no bus is now if it left on time: the bus-traffic model from the first station, else the timetable
function plannedAlong(start){
  const now=Date.now(), s0=stops[0]; if(!s0) return null;
  const dep=start+(Number.isFinite(s0.off)?s0.off:0)*1000; if(now<=dep) return s0.along;
  return PLAN_TRAFFIC&&haveTraffic()?advance(s0.along,(now-dep)/1000):alongAtOff((now-start)/1000);
}
// ride starts some bus is known to run, on screen or not (a finished or dropped bus is no ghost)
function seenStarts(){
  const out=new Set();
  for(const [ref,m] of vehicles){ const st=startOf(ref); if(st!=null) out.add(st);
    for(const f of m.values()){ const t=Date.parse(f.siri_ride__scheduled_start_time); if(Number.isFinite(t)) out.add(t); } }
  for(const ref of liveEta.keys()){ const st=startOf(ref); if(st!=null) out.add(st); }
  return [...out];
}
// A bus is a bus: every reported bus stands for exactly one timetable trip, and a trip with a bus never shows a second
// time (no ghost, "dep" tag or timetable row beside it). First, every trip whose start some bus reports (within 90 s).
// Then each bus on screen (or known only from operator ETAs) whose reported start matches no trip of the day (unknown,
// or off by more) claims one unclaimed trip that fits it: a trip that by the timetable should already have reached
// where the bus is (10 min slack: buses run late far more often than early, and one may wait to leave). Of those, the
// start nearest its reported one (within 30 min); with no start, going from the bus furthest behind, the latest.
// A bus that fits no trip claims none (it cannot be a trip that by the timetable has not reached its place yet).
// Returns {free: starts of not-ended trips with no bus, by: Map start -> the bus ref that claimed it}.
function tripClaims(model){
  const now=Date.now(), near=(a,b)=>Math.abs(a-b)<90000, all=rides.map(r=>Date.parse(r.start_time)).filter(Number.isFinite);
  const open=new Set(rides.filter(r=>{ const st=Date.parse(r.start_time), en=Date.parse(r.end_time);
    return Number.isFinite(st)&&(Number.isFinite(en)?en>now:now-st<3*3600e3); }).map(r=>Date.parse(r.start_time)));
  const seen=seenStarts().concat(model.map(b=>b.start).filter(x=>x!=null)), by=new Map();
  for(const st of [...open]) if(seen.some(h=>near(h,st))){ open.delete(st); }
  const cands=[];
  for(const b of model) if(b.start==null||!all.some(st=>near(st,b.start))) cands.push({ref:b.ref,start:b.start,a:b.along,at:now});
  for(const ref of liveEta.keys()){ if(model.some(b=>b.ref===ref)) continue; const st=startOf(ref);
    if(st!=null&&all.some(x=>near(x,st))) continue; const u=upcomingEtas(ref)[0]; if(u&&Number.isFinite(u.s.along)) cands.push({ref,start:st,a:u.s.along,at:u.eta}); }
  cands.sort((x,y)=>(x.start!=null?-1:0)-(y.start!=null?-1:0)||x.a-y.a);
  for(const c of cands){
    const o=offAtAlong(c.a)??0, fit=[...open].filter(st=>st+o*1000<=c.at+600000); if(!fit.length) continue;
    let pick;
    if(c.start!=null){ pick=fit.reduce((m,st)=>Math.abs(st-c.start)<Math.abs(m-c.start)?st:m,fit[0]); if(Math.abs(pick-c.start)>1800000) pick=null; }
    else pick=fit.reduce((m,st)=>st>m?st:m,fit[0]);
    if(pick!=null){ open.delete(pick); by.set(pick,c.ref); } }
  return {free:[...open].sort((a,b)=>a-b),by};
}
// timetable trips running by the timetable now (left at least a minute ago, not yet at the end) with no bus:
// drawn as dashed ghosts where the timetable puts them
function ghostTrips(){
  const now=Date.now(), out=[];
  for(const st of tripClaims(lastModel).free){ if(st>now-60000) continue;
    const a=plannedAlong(st); if(a==null) continue;
    out.push({key:planKey(st),start:st,along:a}); }
  return out;
}
// the selected timetable trip as a bus-like object (no position report): at the first station until it leaves, then
// where the timetable puts it. null once it has ended or a bus runs it.
function plannedBus(key){
  if(!isPlanKey(key)) return null;
  const st=planStart(key); if(!tripClaims(lastModel).free.includes(st)) return null;   // ended, or a bus runs it
  const now=Date.now();
  const a=plannedAlong(st)??0;
  return {ref:key,start:st,along:a,planned:true,stale:false,live:false,etas:[],delay:null,fx:[]};
}
// the selected bus: a bus in the model, else a selected timetable trip
function selBusOf(model){ if(!SEL_BUS) return null; return model.find(b=>b.ref===SEL_BUS)||plannedBus(SEL_BUS); }
