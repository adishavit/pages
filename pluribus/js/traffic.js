"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- traffic from bus probes: continuous speed profile along the route ----------
// Method (best practice from the literature):
//  - each probe = two consecutive reports of one bus (any line) on our road, same direction;
//  - its travel time is split over the 100 m cells it crossed in proportion to the timetable's planned time there
//    (better than an even split: stops and junctions get their share);
//  - cells are filled with the adaptive smoothing method (Treiber & Helbing 2002): two space-time kernels, one moving
//    downstream (free flow, +60 km/h) and one upstream (congestion, -15 km/h), blended by how congested it looks;
//  - everything is aggregated as time per distance (pace), and blended with the timetable where data is sparse;
//  - running and stopping are separated: a bus standing at a stop (its own line's, from Stride's distance-to-stop, or one of ours)
//    is dwell, not traffic; it is left out of the speed profile, and our bus gets DWELL seconds per station instead.
// @route-model
let sections=[], sectionSig="", probeState="off", probeInfo="", probeAt=0, probeBusy=false, probeDirect=false;
let probeRows=[];      // raw positions from the last probe run (all lines, our road boxes)
let prof=null;         // {C, n, pace[], conf[], plan[], tRef, obs, veh}
const SEC_CITY=1500, SEC_HWY=4000, PROBE_MS=300000;   // fetch boxes; every 5 min
// tuned on synthetic jams with realistic bus density; smoothing width adapts: ~25 s of planned travel (150 m city .. 600 m highway)
const DWELL=20;   // expected seconds stopped at each intermediate station (incl. stops with no one waiting)
// Where a cell's pace is measured, stopping is already in the measured pace (probe pairs include braking, the stop and
// pulling away), so only this share of DWELL is added there. Replay of 23-26 Nov 2026 (484, 480, 19): 0 was best.
const DWELL_MEASURED=0;
const ASM={C:100, sigmaSec:25, sigmaMin:150, sigmaMax:600, tau:300, cFree:60/3.6, cCong:-15/3.6, prior:75, minConf:0.35, iter:2};
function routeBearing(a){const p=pointAt(a),q=pointAt(Math.min(routeLen(),a+40));return brgOf({lat:p[0],lon:p[1]},{lat:q[0],lon:q[1]});}
const angDiff=(a,b)=>{const d=Math.abs(a-b)%360;return d>180?360-d:d;};
// @end-route-model
function restoreSavedProf(){   // the last congestion picture of this direction (saved by the last probe run), while fresh data is on its way
  try{ const c=JSON.parse(load("prof220:"+REF)||"null");
    if(!prof&&c&&(!c.road||c.road===trafficRoadKey())&&Date.now()-c.p.tRef<CARRY_MS&&Math.abs(c.L-routeLen())<50){ prof=c.p; for(let k=0;k<prof.n;k++) if(Date.now()-prof.mt[k]>=CARRY_MS){prof.conf[k]=0;prof.pace[k]=(prof.prior||prof.plan)[k];prof.nv[k]=0;} log(`traffic: showing saved picture from ${hm(c.t)}`); return true; } }catch(_){}
  return false; }
function staggerStrip(){   // loading: each piece of the loop track pulses a little later than the one before -> a wave along the line
  if(!document.body.classList.contains("tload")) return;
  document.querySelectorAll("#stripIn svg polyline").forEach((e,i)=>{ e.style.animationDelay=(-1+i*.06)%1+"s"; }); }
function updateLoading(){   // waiting for the first congestion picture: sweeping stripes on the strip and along the route
  const on=probeState!=="disabled"&&!haveTraffic()&&(probeBusy||(!probeAt&&sections.length>0));
  document.body.classList.toggle("tload",on); if(on) staggerStrip();
  try{ glowLines.forEach(g=>g.remove()); glowLines=[];
    if(on&&routeLine&&routePts.length>1&&stopLayer) [[12,"rglow w"],[6,"rglow"]].forEach(([w,c])=>{
      const g=roadStroke(0,routeLen(),{color:"#fff",weight:w,opacity:c==="rglow"?.6:.45,interactive:false,className:c}).addTo(stopLayer);
      const el=g.getElement&&g.getElement(); if(el) el.setAttribute("pathLength","100"); glowLines.push(g); }); }catch(_){}
}
let glowLines=[];
// @route-model
// Cell indices are valid only on the same ordered road geometry. Reuse the hash on redraws.
let trafficRoad=null, trafficRoadHash="";
function trafficRoadKey(){
  if(trafficRoad!==routePts){
    trafficRoad=routePts;
    let hash=2166136261;
    for(const point of routePts) for(const coord of point) hash=Math.imul(hash^Math.round(coord*1e5),16777619);
    trafficRoadHash=(hash>>>0).toString(36);
  }
  return REF+":"+trafficRoadHash;
}
function buildSections(){   // map boxes used only to FETCH positions
  const L=routeLen(), sig=trafficRoadKey();
  if(sig===sectionSig) return; sectionSig=sig; sections=[]; prof=null; computeZones();
  for(const[,m]of vehicles) for(const[,f]of m) delete f._sn;
  if(L<500||routePts.length<2) return;
  let a=0;
  while(a<L-50){
    const o0=offAtAlong(a), o1=offAtAlong(Math.min(L,a+500));
    const planHere=(o0!=null&&o1!=null&&o1>o0)?(Math.min(L,a+500)-a)/(o1-o0):null;
    const len=(planHere!=null&&planHere<35/3.6)?SEC_CITY:SEC_HWY;
    let b=Math.min(L,a+len); if(L-b<len*0.4) b=L;
    const pts=slice(a,b); let la0=90,la1=-90,lo0=180,lo1=-180;
    for(const[y,x]of pts){la0=Math.min(la0,y);la1=Math.max(la1,y);lo0=Math.min(lo0,x);lo1=Math.max(lo1,x);}
    const pad=0.0012; sections.push({i:sections.length,a,b,box:[la0-pad,la1+pad,lo0-pad,lo1+pad]}); a=b;
  }
  log(`traffic: ${sections.length} fetch boxes`);
  // the route shape changed (e.g. the traced road replaced the first one) after positions were already fetched: rebuild the picture from them
  // at once and fetch fresh boxes soon, instead of showing no congestion until the next 5-minute run
  if(probeAt&&probeState!=="disabled"){ if(probeRows.length){ try{ buildProfile(); }catch(e){ log("profile rebuild failed: "+e.message); } } if(!prof) restoreSavedProf(); probeAt=Math.min(probeAt,Date.now()-PROBE_MS-1); }
  else if(!prof) restoreSavedProf();
}
function planPace(a,withStops=false){ // timetable RUNNING pace (s/m) around a: the gap's planned time minus the expected stop at its end (withStops: the whole planned time)
  let i=0; while(i<stops.length-2&&stops[i+1].along<a) i++;
  const A=stops[i],B=stops[i+1]; if(!A||!B) return 1/10;
  const dt=B.off-A.off, da=B.along-A.along; if(!(dt>0&&da>0)) return 1/10;
  const dw=(!withStops&&i+1<stops.length-1)?DWELL:0;
  return Math.max(0.5*dt,dt-dw)/da;
}
const intermediateStops=()=>stops.slice(1,-1);
// Stop times come from one reference trip (a mid-day one, line.js / tools/timetable/build.py). Trips at other hours are
// planned longer or shorter (rush hour, night), and every ride lists its own start and end, so a trip's stop times are
// the reference's scaled by its planned duration over the reference's. Matched by time of day: the replay runs a
// recorded day against today's timetable.
const TRIP_SCALE=[0.6,1.8], DAY_MS=86400000;
function rideDuration(x){ const d=(Date.parse(x.end_time)-Date.parse(x.start_time))/1000; return d>0?d:null; }
function rideGap(x,t){ const g=((Date.parse(x.start_time)-t)%DAY_MS+DAY_MS)%DAY_MS; return Math.min(g,DAY_MS-g); }
function scaleOf(seconds){ const ref=refRideSeconds||(stops.length>1?stops[stops.length-1].off:null);
  return ref>0&&seconds>0?Math.min(TRIP_SCALE[1],Math.max(TRIP_SCALE[0],seconds/ref)):1; }
function tripScale(start){ // the trip that starts at `start` (ms)
  if(!Number.isFinite(start)||!rides.length) return 1;
  let best=null, gap=Infinity;
  for(const x of rides){ const g=rideGap(x,start), d=rideDuration(x); if(d&&g<gap){gap=g;best=d;} }
  return gap<=5*60000?scaleOf(best):1;
}
function planScaleAt(t){ // the trips on the road at time t: started in the last reference trip's length
  const ref=stops.length>1?stops[stops.length-1].off:0;
  if(!Number.isFinite(t)||!rides.length||!(ref>0)) return 1;
  let sum=0, count=0, best=null, gap=Infinity;
  for(const x of rides){ const d=rideDuration(x); if(!d) continue;
    const g=((t-Date.parse(x.start_time))%DAY_MS+DAY_MS)%DAY_MS;   // how long ago (time of day) it started
    if(g<=ref*1000){ sum+=d; count++; }
    const near=Math.min(g,DAY_MS-g); if(near<gap){gap=near;best=d;} }
  return count?scaleOf(sum/count):gap<=90*60000?scaleOf(best):1;
}
// Bus stops of ALL lines that lie on our route (from the route's cities); a bus standing at one is dwelling, not in traffic.
let zoneStops=[], zoneAlong=[];
async function loadStopZones(){
  const cities=[...new Set(stops.map(s=>s.city).filter(Boolean))]; if(!cities.length) return;
  const d=ttDate||todayIL(), all=[], g=DIR_GEN, key="zones:"+d+":"+cities.join("|");
  try{ const c=JSON.parse(load(key)||"null"); if(c&&c.length){ zoneStops=c; computeZones(); log(`stop zones: ${zoneAlong.length} stops on the route (cache)`); if(probeAt&&probeState!=="disabled"){ buildProfile(); render(); } return; } }catch(_){}
  for(const c of cities){ try{ all.push(...await getJSON("stops-"+c,`${API}/gtfs_stops/list?date_from=${d}&date_to=${d}&city=${encodeURIComponent(c)}&limit=5000`,30000)); }catch(e){ log("stop zones: "+e.message); } }
  if(genStale(g)) return;
  zoneStops=all.filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)).map(s=>({lat:+s.lat.toFixed(5),lon:+s.lon.toFixed(5)}));
  if(zoneStops.length) store(key,JSON.stringify(zoneStops));
  computeZones(); log(`stop zones: ${zoneAlong.length} stops on the route (from ${all.length} in ${cities.length} cities)`);
  if(probeAt&&probeState!=="disabled"){ buildProfile(); render(); }
}
function computeZones(){
  const z=[]; for(const s of zoneStops) for(const sn of (routePts.length>1?snapCands(s.lat,s.lon):[])) if(sn.d<=40) z.push(sn.along);   // a stop on a street used both ways counts on both passes
  for(const s of stops) z.push(s.along);
  zoneAlong=[...new Set(z.map(a=>Math.round(a)))].sort((a,b)=>a-b);
}
function nearZone(a){ let lo=0,hi=zoneAlong.length-1; while(lo<=hi){const m=(lo+hi)>>1; if(zoneAlong[m]<a) lo=m+1; else hi=m-1;}
  return (lo<zoneAlong.length&&zoneAlong[lo]-a<=40)||(lo>0&&a-zoneAlong[lo-1]<=40); }
function atStopPoint(p){ return (Number.isFinite(p.ds)&&p.ds<=30)||(zoneAlong.length?nearZone(p.a):stops.some(s=>Math.abs(p.a-s.along)<=40)); }
// probe pairs from raw positions: same filters as before (on our road, our direction, no terminals, plausible)
function probePairs(rows){
  const byV=new Map(), seen=new Set(), L=routeLen();
  for(const r of rows){const t=tms(r);if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||!Number.isFinite(t))continue;
    const v=String(r.siri_ride__vehicle_ref??r.siri_ride__id??"");if(!v)continue;const key=v+"|"+Math.round(t/1000);if(seen.has(key))continue;seen.add(key);
    if(!byV.has(v))byV.set(v,[]);byV.get(v).push({t,lat:r.lat,lon:r.lon,brg:r.bearing,ds:r.distance_from_siri_ride_stop_meters});}
  const out=[], stationary=[]; let dwellPairs=0;
  for(let[vid,arr]of byV){
    arr.sort((x,y)=>x.t-y.t);
    // heading from its own movement (else reported bearing); a fix with no pass of our road in that direction is dropped
    for(let k=0;k<arr.length;k++){ const p=arr[k], nx=arr[k+1], pv=arr[k-1];
      const brg=nx&&dist(p.lat,p.lon,nx.lat,nx.lon)>15?brgOf(p,nx):pv&&dist(pv.lat,pv.lon,p.lat,p.lon)>15?brgOf(pv,p):(Number.isFinite(p.brg)&&p.brg>0?p.brg:null);
      const sn=snapHint(p.lat,p.lon,pv?pv.a:null,brg,true); p.a=sn.along; p.d=sn.d; }
    for(let k=1;k<arr.length;k++){
      const p=arr[k-1],q=arr[k],dt=(q.t-p.t)/1000;
      if(dt<20||dt>300||p.d>50||q.d>50) continue;
      if(p.a<150||q.a>L-150) continue;                    // terminals: buses wait there
      const da=q.a-p.a; if(da<-30||da>dt*35) continue;    // other direction / impossible
      const moved=dist(p.lat,p.lon,q.lat,q.lon);
      if(moved<30&&Number.isFinite(q.brg)&&q.brg>0&&angDiff(q.brg,routeBearing(q.a))>60) continue;
      if(moved<25&&(atStopPoint(p)||atStopPoint(q))){dwellPairs++;continue;}   // standing at a stop: dwell, not traffic
      const pair={a0:p.a,a1:Math.max(p.a,q.a),t0:p.t,t1:q.t,v:vid};
      if(moved<25) stationary.push(pair); else out.push(pair);
    }

  }
  // Require independent vehicles stopped nearby at approximately the same time.
  const buckets=new Map();
  for(const p of stationary){
    const cell=Math.floor(p.a0/200);
    if(!buckets.has(cell)) buckets.set(cell,[]);
    buckets.get(cell).push(p);
  }
  for(const p of stationary){
    const cell=Math.floor(p.a0/200), supporters=new Set();
    for(let k=cell-1;k<=cell+1&&supporters.size<MIN_JAM_BUSES;k++){
      for(const other of buckets.get(k)||[]){
        if(Math.abs(other.a0-p.a0)<=200&&Math.abs(other.t1-p.t1)<=120000) supporters.add(other.v);
        if(supporters.size>=MIN_JAM_BUSES) break;
      }
    }
    if(supporters.size>=MIN_JAM_BUSES) out.push({...p,queued:true});
  }
  return {pairs:out,veh:new Set(out.map(p=>p.v)).size,dwellPairs};
}
const CARRY_MS=12*60000, MAX_LAG_MS=20*60000;   // Stride's positions lag the clock by 5-14 min (2026-11-30); a feed silent for longer fades   // a cell with no fresh data keeps its last picture this long (buses move on, boxes fail: the colours must not blink)
function buildProfile(now=Date.now()){
  const L=routeLen(); if(L<500||!stops.length){prof=null;return;}
  const old=prof;
  const own=[]; for(const [ref,m] of vehicles) for(const f of m.values()) own.push({...f,siri_ride__vehicle_ref:ref});
  // Evidence is aged against the newest traffic data, not the clock (as the phone app did up to v219): Stride runs
  // minutes behind (5-8 min on 2026-11-30) and clock ageing faded the whole picture to nothing within one 5-min read.
  // Up to MAX_LAG_MS behind the clock: if positions stop arriving altogether the picture still fades.
  // The 10th-newest position, not the newest: a bus whose clock runs fast (seen: 3.6 min) must not age everyone else out.
  const ts=[]; for(const f of probeRows){ const t=tms(f); if(t<=now) ts.push(t); }
  ts.sort((a,b)=>b-a);
  const ref=Math.max(ts.length?ts[Math.min(9,ts.length-1)]:now,now-MAX_LAG_MS);
  const fresh=probeRows.concat(own).filter(f=>{const t=tms(f);return t<=now&&ref-t<CARRY_MS;});
  const input=probePairs(fresh);
  let prior=null;
  for(let it=0;it<ASM.iter;it++) prior=profilePass(prior,input,ref);
  prof=prior;
  prof.freeFlow=freeFlowPaces(prof,now);
  prof.mapFlow=mapReferencePaces(prof.n,prof.C);
  // per cell: when it was last measured (>= minConf and >= MIN_JAM_BUSES buses); cells that lost their data keep the previous picture for CARRY_MS
  const mt=prof.mt;
  const good=(P,k)=>P.conf[k]>=ASM.minConf&&(!P.nv||P.nv[k]>=MIN_JAM_BUSES);
  for(let k=0;k<prof.n;k++){
    if(!good(prof,k)&&old&&old.mt&&old.n===prof.n&&good(old,k)&&ref-old.mt[k]<CARRY_MS){ prof.pace[k]=old.pace[k]; prof.conf[k]=old.conf[k]; if(prof.nv) prof.nv[k]=old.nv?old.nv[k]:MIN_JAM_BUSES; mt[k]=old.mt[k]; } }
  prof.mt=mt;
}
function profilePass(prev,input,now){
  const L=routeLen();
  const C=ASM.C, n=Math.ceil(L/C), plan=new Float64Array(n), planned=new Float64Array(n), hourScale=planScaleAt(now);
  for(let k=0;k<n;k++){ plan[k]=planPace((k+.5)*C)*hourScale; planned[k]=planPace((k+.5)*C,true)*hourScale; }   // this hour's timetable (planScaleAt)
  const split=prev?prev.pace:plan;        // how to split a pair's time over its cells
  const {pairs,veh,dwellPairs}=input;
  // 1) split each pair's time over cells, proportional to planned time
  const obs=[]; let tRef=0;
  for(const o of pairs){
    const dt=(o.t1-o.t0)/1000; tRef=Math.max(tRef,o.t1);
    if(o.queued||o.a1-o.a0<1){ const k=Math.min(n-1,Math.floor(o.a0/C)); obs.push({x:(k+.5)*C,t:(o.t0+o.t1)/2,dist:0,time:dt,queued:o.queued}); continue; }   // standing still
    const k0=Math.floor(o.a0/C), k1=Math.min(n-1,Math.floor(o.a1/C)), parts=[]; let planned=0;
    for(let k=k0;k<=k1;k++){const ov=Math.min(o.a1,(k+1)*C)-Math.max(o.a0,k*C); if(ov>0){const pt=ov*split[k];planned+=pt;parts.push([k,ov,pt]);}}
    let cum=0;
    for(const[k,ov,pt]of parts){const sh=planned>0?pt/planned:ov/(o.a1-o.a0); obs.push({x:(k+.5)*C,t:o.t0+(cum+sh/2)*(o.t1-o.t0),dist:ov,time:dt*sh}); cum+=sh;}
  }
  obs.sort((a,b)=>a.x-b.x);
  // 2) adaptive smoothing at the time of the newest data (no extrapolation: jams at bottlenecks stay put)
  const pace=new Float64Array(n), conf=new Float64Array(n), mt=new Float64Array(n);
  const sums=Array.from({length:n},()=>[0,0,0,0,0]);   // Tf, Df, Tc, Dc, queue support per cell
  let lo=0;
  for(let k=0;k<n;k++){
    const x=(k+.5)*C, sigma=Math.min(ASM.sigmaMax,Math.max(ASM.sigmaMin,ASM.sigmaSec/plan[k])), reach=4*sigma, q=sums[k];
    // The search window can widen at a highway entrance. Reinclude those observations.
    while(lo>0&&obs[lo-1].x>=x-reach) lo--;
    while(lo<obs.length&&obs[lo].x<x-reach) lo++;
    for(let i=lo;i<obs.length&&obs[i].x<=x+reach;i++){const ob=obs[i],dx=ob.x-x,dt=(ob.t-now)/1000;
      const sx=Math.abs(dx)/sigma;
      const wf=Math.exp(-sx-Math.abs(dt-dx/ASM.cFree)/ASM.tau), wc=Math.exp(-sx-Math.abs(dt-dx/ASM.cCong)/ASM.tau);
      if(ob.queued&&Math.abs(dx)<=200) q[4]+=Math.max(wf,wc)*Math.min(C,ob.time/plan[k]);
      q[0]+=wf*ob.time;q[1]+=wf*ob.dist;q[2]+=wc*ob.time;q[3]+=wc*ob.dist;}
  }
  const P=ASM.prior;
  const cell=(k,prior)=>{ const [Tf,Df,Tc,Dc,queueSupport]=sums[k];
    const pf=(Tf+P*prior)/(Df+P), pc=(Tc+P*prior)/(Dc+P);   // the prior counts as P metres driven at its pace
    const vStar=Math.min(1/pf,1/pc), vPlan=1/plan[k];
    const w=0.5*(1+Math.tanh((0.6*vPlan-vStar)/(0.2*vPlan)));             // congested where speed < ~60% of planned
    pace[k]=Math.min(2,Math.max(1/35,w*pc+(1-w)*pf));
    const support=Math.max(Df,Dc)+queueSupport;
    conf[k]=support/(support+P); };
  for(let k=0;k<n;k++) cell(k,plan[k]);
  // Where no bus was measured, the timetable alone is too fast (replay 22-26 Nov 2026: 15-24 min early 45-60 min ahead on
  // 19, 480, 484). So there the prior is the timetable times how much slower than it the buses drive right now: the
  // route's typical (median) ratio, so one jam does not slow the whole line, and nearby measured stretches (a queue
  // runs on past the last bus seen). No data at all leaves the timetable as it was.
  const prior=priorPaces(plan,planned,pace,conf,C);
  for(let k=0;k<n;k++) cell(k,prior[k]);
  // distinct buses behind each cell (within 200 m): a jam needs several, one bus is not traffic
  const nvS=Array.from({length:n},()=>new Set());
  for(const o of pairs){ const k0=Math.max(0,Math.floor(o.a0/C)-2), k1=Math.min(n-1,Math.floor(o.a1/C)+2); for(let k=k0;k<=k1;k++){nvS[k].add(o.v); mt[k]=Math.max(mt[k],o.t1);} }
  const nv=Int16Array.from(nvS,x=>x.size);
  return {C,n,pace,conf,plan,prior,nv,mt,tRef,obs:pairs.length,veh,dwellPairs};
}
const PRIOR_REACH=800, PRIOR_LOCAL=300, PRIOR_ROUTE=1000, PRIOR_RATIO=[0.7,2];
// ratio = measured pace / the timetable's whole pace there (a measured pace includes the stops: DWELL_MEASURED);
// the prior adds the extra time to the running pace, and routeLegs still adds DWELL at each station.
function priorPaces(plan,planned,pace,conf,C){
  const n=plan.length, ev=[];
  for(let k=0;k<n;k++){ if(!(conf[k]>=ASM.minConf)||!(planned[k]>0)) continue;
    ev.push({k,w:Math.min(1000,conf[k]/(1-conf[k])*ASM.prior),   // metres of evidence behind the cell
      r:Math.log(Math.min(PRIOR_RATIO[1],Math.max(PRIOR_RATIO[0],pace[k]/planned[k])))}); }
  // the median over measured road (each 100 m cell once, however much data: a jam's cells carry the most data)
  const by=ev.map(e=>e.r).sort((a,b)=>a-b), metres=by.length*C;
  const route=by.length?by[by.length>>1]*metres/(metres+PRIOR_ROUTE):0;   // little measured road: closer to the timetable
  const out=new Float64Array(n);
  let lo=0;
  for(let k=0;k<n;k++){ let num=PRIOR_LOCAL*route, den=PRIOR_LOCAL;
    while(lo<ev.length&&(k-ev[lo].k)*C>4*PRIOR_REACH) lo++;
    for(let i=lo;i<ev.length&&(ev[i].k-k)*C<=4*PRIOR_REACH;i++){ const g=ev[i].w*Math.exp(-Math.abs(ev[i].k-k)*C/PRIOR_REACH); num+=g*ev[i].r; den+=g; }
    out[k]=Math.max(0.5*plan[k],plan[k]+(Math.exp(num/den)-1)*planned[k]); }
  return out;
}
const haveTraffic=()=>!!prof&&prof.conf.some(c=>c>=ASM.minConf);
const MIN_JAM_BUSES=3;
const FLOW_DAY=86400000, FLOW_DAYS=14, FASTEST_BUS_PACE=3.6/110;
let flowHistory=null;
function measuredTraffic(p,k){
  return !!p&&p.conf[k]>=ASM.minConf&&(!p.nv||p.nv[k]>=MIN_JAM_BUSES)&&p.pace[k]>0&&Number.isFinite(p.pace[k]);
}
function freeFlowPaces(profile,now){
  if(!road) return null;
  const key="freeflow1:"+trafficRoadKey(), day=Math.floor(now/FLOW_DAY);
  if(flowHistory?.key!==key){
    let days={};
    try{days=JSON.parse(load(key)||"{}")||{};}catch(_){}
    flowHistory={key,days,savedAt:-Infinity,dirty:false,day:null,baseline:null};
  }
  const state=flowHistory, days=state.days;
  if(state.day!==day){
    for(const d of Object.keys(days)) if(Number(d)<day-FLOW_DAYS||Number(d)>day||days[d]?.length!==profile.n) delete days[d];
    const past=Object.entries(days).filter(([d])=>Number(d)<day).map(([,paces])=>paces);
    // Median of the fastest supported profile per day. A single noisy day or today's jam cannot set free flow.
    const baseline=new Float64Array(profile.n);
    if(past.length>=3) for(let k=0;k<profile.n;k++){
      const paces=past.map(p=>p[k]).filter(p=>p>=FASTEST_BUS_PACE&&p<=3.6/8).sort((a,b)=>a-b);
      if(paces.length>=3) baseline[k]=paces[Math.floor(paces.length/2)];
    }
    state.baseline=baseline;
    state.day=day;
  }
  let today=days[day];
  for(let k=0;k<profile.n;k++){
    const p=profile.pace[k];
    if(!measuredTraffic(profile,k)||p<FASTEST_BUS_PACE||p>3.6/8||Math.floor(profile.mt[k]/FLOW_DAY)!==day||now-profile.mt[k]>MAX_LAG_MS) continue;
    if(!today) today=days[day]=Array(profile.n).fill(0);
    const pace=Math.max(FASTEST_BUS_PACE,Math.round(p*1000)/1000);
    if(!today[k]||pace<today[k]){today[k]=pace;state.dirty=true;}
  }
  if(state.dirty&&now-state.savedAt>=PROBE_MS&&store(key,JSON.stringify(days),(FLOW_DAYS+1)*FLOW_DAY)){
    state.savedAt=now; state.dirty=false;
  }
  return state.baseline;
}
let mapFlowMemo=null;
function mapReferencePaces(n,cell){
  if(roadPaceShape!==routePts||!roadPaces) return null;
  if(mapFlowMemo?.roadPaces===roadPaces) return mapFlowMemo.paces;
  const length=new Float64Array(n), paces=new Float64Array(n);
  for(let i=0;i<roadPaces.length;i++){
    const pace=roadPaces[i];
    if(!(pace>0&&Number.isFinite(pace))) continue;
    const from=routeCum[i], to=routeCum[i+1];
    for(let k=Math.floor(from/cell);k<n&&k*cell<to;k++){
      const meters=Math.min(to,(k+1)*cell)-Math.max(from,k*cell);
      length[k]+=meters; paces[k]+=meters*pace;
    }
  }
  for(let k=0;k<n;k++) paces[k]=length[k]>=0.9*Math.min(cell,routeLen()-k*cell)&&length[k]>0?paces[k]/length[k]:0;
  mapFlowMemo={roadPaces,paces};
  return paces;
}
function trafficReferencePace(p,k){
  return p.freeFlow?.[k]||p.mapFlow?.[k]||Math.max(FASTEST_BUS_PACE,p.plan?.[k]);
}
// Shown: any cell whose pace the ETA counts as measured (conf), so the map and the arrival times agree. Cells seen by
// fewer than MIN_JAM_BUSES buses are drawn paler (cellSparse): one or two buses are a hint, not a confirmed jam, so
// they stay out of the delay badges, hotspots and the learned free flow (strict).
function shownTraffic(p,k){
  return !!p&&p.conf[k]>=ASM.minConf&&p.pace[k]>0&&Number.isFinite(p.pace[k]);
}
const cellSparse=k=>!!prof?.nv&&prof.nv[k]<MIN_JAM_BUSES;
function cellLevel(k,strict=false){ // 0 green, 1 orange, 2 red, null = not enough data
  if(!(strict?measuredTraffic(prof,k):shownTraffic(prof,k))) return null;
  const reference=trafficReferencePace(prof,k);
  if(!Number.isFinite(reference)) return null;
  const r=reference/prof.pace[k];
  return r>=0.75?0:r>=0.35?1:2;
}
// @end-route-model
const LEVEL_COLOR=["#2e7d32","#f29900","#c62828"];
// @route-model
// A leg runs at one pace and ends at a cell boundary, a stop, or the destination.
// Arrival precedes dwell. A position fix within 30 m of a stop already accounts for it.
function* routeLegs(from,to){
  const ahead=intermediateStops().map(s=>s.along)
    .filter(a=>a>from+30 && a<to).sort((a,b)=>a-b);
  const cell=prof?.C ?? 100;
  const origin=prof ? 0 : from, hourScale=prof ? 1 : planScaleAt(Date.now());
  let stop=0, at=from;
  for(let k=Math.floor((at-origin)/cell); at<to; k++){
    const end=Math.min(to,origin+(k+1)*cell);
    const profiled=prof && k>=0 && k<prof.n;
    const pace=profiled?prof.pace[k]:planPace(at)*hourScale;
    const measured=!!profiled && prof.conf[k]>=ASM.minConf;
    while(stop<ahead.length && ahead[stop]<=end){
      const along=ahead[stop++];
      // At a cell boundary, the stop belongs to the cell that starts there.
      const observed=prof && prof.conf[Math.floor(along/cell)]>=ASM.minConf;
      yield {from:at,to:along,pace,measured,dwell:observed?DWELL*DWELL_MEASURED:DWELL};
      at=along;
    }
    if(at<end) yield {from:at,to:end,pace,measured,dwell:0};
    at=end;
  }
}
function journeyTime(from,to){
  let running=0, dwell=0, measuredMetres=0, measuredSeconds=0;
  for(const leg of routeLegs(from,to)){
    const metres=leg.to-leg.from, seconds=metres*leg.pace;
    running+=seconds;
    dwell+=leg.dwell;
    if(leg.measured){ measuredMetres+=metres; measuredSeconds+=seconds; }
  }
  return {running,dwell,measuredSeconds,probe:to>from && 2*measuredMetres>=to-from};
}
function travelTime(from,to){
  const {running,dwell,probe}=journeyTime(from,to);
  return {t:running+dwell,probe};
}
function runTime(from,to){
  const {running,probe}=journeyTime(from,to);
  return {t:running,probe};
}
function advance(from,seconds){
  if(!prof || seconds<=0) return from;
  const end=routeLen();
  for(const leg of routeLegs(from,end)){
    const running=(leg.to-leg.from)*leg.pace;
    if(seconds<=running) return leg.from+seconds/leg.pace;
    seconds-=running;
    if(seconds<=leg.dwell) return leg.to;
    seconds-=leg.dwell;
  }
  return end;
}
function projectedAlong(along,speed,seconds){
  return haveTraffic()?advance(along,seconds):Math.min(routeLen(),along+(speed ?? 0)*seconds);
}
// @end-route-model
function trafficRuns(strict=false){ // contiguous stretches with the same level (and, as drawn, the same paleness)
  const runs=[]; if(!prof) return runs; let cur=null;
  for(let k=0;k<prof.n;k++){const lv=cellLevel(k,strict), sparse=lv!=null&&!strict&&cellSparse(k);
    if(cur&&cur.lv===lv&&cur.sparse===sparse) cur.k1=k; else { if(cur&&cur.lv!=null) runs.push(cur); cur={lv,sparse,k0:k,k1:k}; } }
  if(cur&&cur.lv!=null) runs.push(cur);
  for(const r of runs){ r.a0=r.k0*prof.C; r.a1=Math.min(routeLen(),(r.k1+1)*prof.C); }
  return runs;
}
function trafficDelay(from,to,slowOnly=true,strict=true){
  const delay={seconds:0,current:0,reference:0,distance:0,learned:0,mapped:0};
  if(!prof) return delay;
  for(let k=Math.max(0,Math.floor(from/prof.C));k<prof.n&&k*prof.C<to;k++){
    const level=cellLevel(k,strict);
    if(level==null||(slowOnly&&level===0)) continue;
    const length=Math.min(to,routeLen(),(k+1)*prof.C)-Math.max(from,k*prof.C);
    if(length<=0) continue;
    delay.distance+=length;
    delay.current+=length*prof.pace[k];
    delay.reference+=length*trafficReferencePace(prof,k);
    if(prof.freeFlow?.[k]>0) delay.learned+=length;
    else if(prof.mapFlow?.[k]>0) delay.mapped+=length;
  }
  delay.seconds=Math.max(0,delay.current-delay.reference);
  return delay;
}
function trafficHotspots(runs=trafficRuns(true)){
  const spots=[];
  for(const r of runs){
    if(!r.lv) continue;
    const last=spots.at(-1);
    if(last&&r.a0-last.a1<=150){last.a1=r.a1;last.lv=Math.max(last.lv,r.lv);}
    else spots.push({...r});
  }
  return spots.filter(r=>r.a1-r.a0>=(r.lv===2?200:300)).map(r=>({...r,delay:trafficDelay(r.a0,r.a1)}));
}
function delayBaseline(d){
  const sources=[];
  if(d.learned) sources.push("bus free flow");
  if(d.mapped) sources.push("mapped road speed");
  if(d.distance-d.learned-d.mapped>0.001) sources.push("timetable");
  return sources.join(" + ");
}
function trafficDelayLabel(d){return d.seconds>=30?`+${Math.round(d.seconds/60)} min`:"";}
function trafficDuration(seconds){return seconds<60?`${Math.round(seconds)} sec`:`${Math.round(seconds/6)/10} min`;}
function runName(r){ // plain words: "near X" when the jam's head is close to a station, else "between X and Y"
  if(!stops.length) return "";
  let n=null,nd=Infinity; for(const x of stops){const d=Math.abs(x.along-r.a1); if(d<nd){nd=d;n=x;}}
  if(n&&nd<=300) return `near ${shortName(n.name)}`;
  const mid=(r.a0+r.a1)/2; let i=0; while(i<stops.length-2&&stops[i+1].along<mid) i++;
  return `between ${shortName(stops[i].name)} and ${shortName(stops[i+1].name)}`;
}
// @route-model
function probeWindow(now){
  const bucket=Math.floor(now/PROBE_MS)*PROBE_MS;
  return {from:bucket-25*60000,to:bucket+PROBE_MS};   // 25 min: Stride lags 5-14 min (2026-11-30); a profile uses 12 min of data
}
// @end-route-model
// Positions of all lines inside the route's boxes for one window, via the relay (shared cache) or Stride. The snapshot
// Worker reads the same boxes from its own shared store instead.
async function readTraffic(boxes,window){
  const g=DIR_GEN; probeBusy=true; updateLoading();
  const iso=ms=>new Date(ms).toISOString().slice(0,16)+":00Z";
  const from=iso(window.from), to=iso(window.to);
  let all=[], outside=0, failed=0;
  const qOf=s=>`lat__greater_or_equal=${s.box[0].toFixed(5)}&lat__lower_or_equal=${s.box[1].toFixed(5)}&lon__greater_or_equal=${s.box[2].toFixed(5)}&lon__lower_or_equal=${s.box[3].toFixed(5)}&recorded_at_time_from=${from}&recorded_at_time_to=${to}&limit=1000`;
  const one=async s=>{
    let rows; const viaRelay=!probeDirect;
    try{rows=await getJSON(`probe-${s.i}`,viaRelay?`${LIVE_BASE}/stride/siri_vehicle_locations/list?${qOf(s)}`:`${API}/siri_vehicle_locations/list?${qOf(s)}`,30000,false);
      if(rows&&rows.compact) rows=rows.rows.map(([v,t,lat,lon,b,ds])=>({siri_ride__vehicle_ref:v,recorded_at_time:new Date(t*1000).toISOString(),lat,lon,bearing:b,distance_from_siri_ride_stop_meters:ds}));
      if(!Array.isArray(rows)) throw new Error(`probe-${s.i}: unexpected reply`);
      // Older deployed relays omit IDs and ignore offset. Re-read full boxes directly in ID order.
      if(rows.length>=1000) rows=await getPages("probe-pages-"+s.i,`${API}/siri_vehicle_locations/list?${qOf(s)}`);}
    catch(e){ if(viaRelay&&/HTTP 40[04]/.test(e.message)){ if(!probeDirect){probeDirect=true;log("relay has no probe endpoint (update the relay) -> asking Stride directly");} return one(s);} failed++; return; }
    for(const r of rows) if(r.lat<s.box[0]-0.002||r.lat>s.box[1]+0.002||r.lon<s.box[2]-0.002||r.lon>s.box[3]+0.002) outside++;
    all=all.concat(rows);
  };
  const q=[...boxes];
  try{ await Promise.all([0,1,2].map(async()=>{while(q.length&&!genStale(g)) await one(q.shift());})); }
  finally{ if(!genStale(g)){ probeBusy=false; updateLoading(); } }
  // a Stride that ignores the box filter would make every line's buses look like ours
  return {rows:all,failed,areas:boxes.length,ignoredBoxes:all.length>50&&outside/all.length>0.2&&`${outside}/${all.length}`};
}

