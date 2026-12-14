"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- line data ----------
// stop: {seq,name,city,lat,lon,code,off (s from ride start),along}
// @route-model
let stops=[], routeOpts=[], route=null, rides=[], title={num:LINE,from:"",to:""};
// @end-route-model
const BUILTIN_19094={from:"תל אביב יפו",to:"מבשרת ציון",stops:[
 [1,"ת. רכבת תל אביב- סבידור/רציפים A",32.083157,34.796089,20001,0],[2,"מתחם מידטאון/דרך מנחם בגין",32.080071,34.795266,21705,101],
 [3,"קניון עזריאלי/דרך מנחם בגין",32.074584,34.790607,21472,198],[4,"ת.רק''ל יהודית/דרך מנחם בגין",32.070002,34.787954,20728,346],
 [5,"ת.רק''ל קרליבך/דרך מנחם בגין A",32.065556,34.783121,20750,446],[6,"ת. רכבת ההגנה/החרש",32.055692,34.783286,20353,674],
 [7,"דרך קיבוץ גלויות/כביש 1",32.046861,34.784605,25069,831],[8,"מחלף שורש",31.800293,35.077409,5524,2519],
 [9,"מחלף חמד",31.800330,35.126238,640,2721],[10,"הראל/יסמין",31.799962,35.148045,5664,2939],
 [11,"תחנת משטרה/הראל",31.802479,35.149484,5827,2999],[12,"מרכז ספורט",31.804484,35.151863,2454,3053]]};
function useBuiltin(){
  stops=BUILTIN_19094.stops.map(([seq,name,lat,lon,code,off])=>({seq,name,lat,lon,code:String(code),off,city:seq<=7?"תל אביב יפו":"מבשרת ציון"}));
  title={num:"484",from:BUILTIN_19094.from,to:BUILTIN_19094.to};
}
// @route-model
const todayIL=()=>new Date().toLocaleDateString("sv",{timeZone:TZ});
const dayIL=k=>new Date(Date.now()+k*86400000).toLocaleDateString("sv",{timeZone:TZ});
let ttDate=null;
const jnum=j=>String(j||"").split("_")[0];       // journey ref without its date suffix
let LINE_FAIL="", lineRetry=0, lineRetryT=null;   // timetable lookup failed (Stride slow/down): retry with backoff
let NO_SERVICE=null;   // the line does not run today (Ministry timetable): the next day it does
const routesUrl=(d,line=LINE)=>`${API}/gtfs_routes/list?route_short_name=${encodeURIComponent(line)}&date_from=${d}&date_to=${d}&limit=50`;
// A line's directions: today's, else yesterday's, else a week ago's. Stride loads a day's timetable hours late (00:10
// on 3 Dec: line 480 had 0 routes for 3 Dec, 8 for 2 Dec), and a line may not run today; it still exists.
async function routesNear(line,label="routes"){
  for(const k of [0,1,7]){ const d=dayIL(-k), options=await getPages(k?`${label}-${d}`:label,routesUrl(d,line)); if(options.length) return {options,d}; }
  return {options:[],d:todayIL()};
}
// @end-route-model
function step(t){ if(!stops.length){ const h=$("heroTxt"); h.textContent=t; h.classList.add("msg"); } else if(switching) toast(t); }
// @route-model
// Stride can publish the actual stop times before filling the ride summary.
async function publishedRides(label,routeId){
  const unpub="unpub:"+routeId;   // this day's times not published yet: asked again after 10 min, not on every reload
  if(Date.now()-(+load(unpub)||0)<10*60000) return [];
  const rides=await getPages(label,`${API}/gtfs_rides/list?gtfs_route_id=${routeId}&limit=200`);
  const missing=rides.filter(r=>!Number.isFinite(Date.parse(r.start_time)));
  if(!missing.length) return rides;
  // Summaries without times: read the start times at the first stop. One ride's first stop, then every ride's row at
  // that stop in one request (Stride needs a time range for that). It was one request per ride: 229 for line 62.
  // No stop rows at all = the day's times are not published yet (nothing to read).
  const starts=new Map();
  const [first]=await getJSON(label+" origin",`${API}/gtfs_ride_stops/list?gtfs_ride_ids=${missing[0].id}&order_by=stop_sequence%20asc&limit=1`);
  if(first&&first.gtfs_stop_id){
    const d=missing[0].gtfs_route__date||ttDate||todayIL(), next=new Date(Date.parse(d+"T12:00:00Z")+86400000).toISOString().slice(0,10);
    const rows=await getPages(label+" origins",`${API}/gtfs_ride_stops/list?gtfs_stop_ids=${first.gtfs_stop_id}&gtfs_ride__gtfs_route_id=${routeId}&arrival_time_from=${d}T00:00:00%2B03:00&arrival_time_to=${next}T06:00:00%2B02:00&limit=500`);
    const best=new Map(); for(const r of rows){ const o=best.get(r.gtfs_ride_id); if(!o||r.stop_sequence<o.stop_sequence) best.set(r.gtfs_ride_id,r); }
    for(const [id,r] of best) starts.set(id,r.departure_time||r.arrival_time);
  }
  const out=rides.map(r=>starts.has(r.id)&&!Number.isFinite(Date.parse(r.start_time))?{...r,start_time:starts.get(r.id)}:r)
    .filter(r=>Number.isFinite(Date.parse(r.start_time)));
  if(rides.length&&!out.length) store(unpub,String(Date.now()));
  return out;
}
async function loadLine(requestedRef=REF){
  const generation=DIR_GEN, today=todayIL();
  let d=today;
  let candidateRef=requestedRef;
  try{
    step("Finding line "+LINE+"…");
    const overnight=+new Date().toLocaleString("en-GB",{hour:"2-digit",hour12:false,timeZone:TZ})<4;
    const near=await routesNear(LINE); let options=near.options; d=near.d;
    // the Ministry timetable covers today and the line does not run today (484 on Fridays and Saturdays): not an error.
    // Its directions and stops from the next day it runs; no trips today (the page says so, with the next first bus).
    let noneToday=null;
    if(!options.length||d!==today){ const f=await ttFile(LINE);
      if(f&&f.first<=today&&today<=f.last){ const next=f.routes.flatMap(r=>Object.keys(r.days)).filter(x=>x>today).sort()[0];
        if(next){ noneToday=next; d=next; options=await getPages("routes-"+next,routesUrl(next)); log(`line ${LINE} does not run on ${today}: directions from ${next}`); } } }
    if(d!==today&&!noneToday) log(`no timetable for line ${LINE} on ${today} yet: directions from ${d}`);
    if(genStale(generation)) return false;
    if(!options.length) throw new Error("No published timetable for today");
    if(!candidateRef){
      const recent=recentLines().find(x=>String(x.line)===String(LINE)&&options.some(r=>String(r.line_ref)===String(x.ref)));
      if(recent) candidateRef=+recent.ref;
      else if(new Set(options.map(r=>r.route_mkt||r.agency_name)).size>1){
        routeOpts=options; openPicker(true); $("heroTxt").textContent="Choose your line above."; return false;
      }
    }
    const candidate=options.find(r=>r.line_ref===candidateRef)||(!candidateRef&&options[0]);
    if(!candidate) throw new Error("Direction missing from today's timetable");
    step("Loading timetable…");
    let trips=(await publishedRides("rides",candidate.id))
      .sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time));
    // Stride may publish a day's trips hours before their times (seen 2026-11-30 08:30: every line, all start times
    // empty, no stop times). Use the same weekday one or two weeks back, shifted; loadLine retries for today's.
    // directions from another day (today's not published yet): after midnight yesterday's trips are the current ones;
    // otherwise take the same weekday's trips, shifted to today
    if(d!==today&&!overnight&&!noneToday) trips=[];
    if(!trips.length&&!noneToday){   // also overnight when yesterday has no times (Stride, 3 Dec 00:55: none for 2 Dec)
      for(const k of [7,14]){ const dd=dayIL(-k);
        const older=(await getPages("routes-"+dd,routesUrl(dd))).find(r=>r.line_ref===candidate.line_ref); if(!older) continue;
        const sh=t=>t?new Date(Date.parse(t)+k*86400000).toISOString():t;
        const t2=(await publishedRides("rides-"+dd,older.id)).map(r=>({...r,start_time:sh(r.start_time),end_time:sh(r.end_time)}));
        if(!t2.length) continue;
        trips=t2.sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time)); d=dd;
        log(`today's departure times not published yet: using ${dd}'s timetable (${trips.length} trips)`); break; } }
    if(!trips.length) throw new Error("No published departure times");
    // just after midnight, the evening's last trips belong to yesterday's timetable (times like 24:30): add those
    // that started in the last 4 hours
    if(overnight && d===today){ try{
      const dd=dayIL(-1), r0=(await getPages("routes-"+dd,routesUrl(dd))).find(r=>r.line_ref===candidate.line_ref);
      if(r0){ const have=new Set(trips.map(x=>x.id)), cut=Date.now()-4*3600000;
        const late=(await publishedRides("rides-"+dd,r0.id)).filter(x=>!have.has(x.id)&&Date.parse(x.start_time)>=cut);
        if(late.length){ trips=trips.concat(late).sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time)); log(`after midnight: +${late.length} trips from ${dd}`); } }
    }catch(e){ log("yesterday's late trips: "+e.message); } }
    const ref=trips[Math.floor(trips.length/2)];   // a mid-day ride as the timing reference
    step("Loading stops…");
    const rs=(await getPages("stops",`${API}/gtfs_ride_stops/list?gtfs_ride_ids=${ref.id}&limit=200`)).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    const ok=rs.filter(r=>Number.isFinite(r.gtfs_stop__lat)&&Number.isFinite(r.gtfs_stop__lon));
    if(ok.length<2) throw new Error("No published stops");
    if(genStale(generation)) return false;
    {
      REF=candidate.line_ref; route=candidate; routeOpts=options; rides=noneToday?[]:trips; ttDate=noneToday?today:d; LINE_FAIL=""; NO_SERVICE=noneToday;

      const st0=Date.parse(ok[0].arrival_time)||Date.parse(ref.start_time);   // offsets from the first stop
      stops=ok.map(r=>({seq:r.stop_sequence,name:r.gtfs_stop__name,city:r.gtfs_stop__city,lat:r.gtfs_stop__lat,lon:r.gtfs_stop__lon,code:String(r.gtfs_stop__code),pu:r.pickup_type,dof:r.drop_off_type,   // 1 = no boarding / no getting off here (timetable)
        off:Math.round((Date.parse(r.arrival_time)-st0)/1000)}));
      { const c0=ok[0].gtfs_stop__city||"", c1=ok[ok.length-1].gtfs_stop__city||"", same=c0===c1;
        // circular only if it really ends where it starts: direction "3" is not reliable (433 Jerusalem -> Rishon has it)
        const loop=dist(ok[0].gtfs_stop__lat,ok[0].gtfs_stop__lon,ok[ok.length-1].gtfs_stop__lat,ok[ok.length-1].gtfs_stop__lon)<300;
        title={num:route.route_short_name||LINE,from:same?shortName(ok[0].gtfs_stop__name||c0):c0,to:same?shortName(ok[ok.length-1].gtfs_stop__name||c1):c1,city:same?c0:"",loop}; }
      log(`stops: ${stops.length} (timing from ride ${ref.id})`);
    }
  }catch(e){
    if(genStale(generation)) return false;
    log("Timetable: "+e.message);
    if(!switching){ LINE_FAIL=e.message; scheduleLineRetry(); }
    return false;
  }
  lineRetry=0;
  if(d!==today){ lineRetry=3; scheduleLineRetry(); }
  renderLineOpts(); return true;
}
// "Twins": the same line entered as several routes that differ only by hours (seen on 863: "direction" 1 runs
// 06:00–10:45, "direction" 2 11:00–22:45, same stops in the same order). They are one line: their timetables are joined
// and live positions are fetched for each. Candidates must have the same end stops in the name; confirmed by the stops.
let TWINS=[];
const lineRefs=()=>[REF,...TWINS.map(t=>t.line_ref)];
async function loadTwins(){
  TWINS=[]; if(!route) return;
  const me=parseRouteName(route), codes=stops.map(s=>s.code).join(",");
  const cand=routeOpts.filter(r=>r.line_ref!==REF&&r.route_mkt===route.route_mkt&&r.agency_name===route.agency_name&&
    (n=>n.fromStop===me.fromStop&&n.toStop===me.toStop)(parseRouteName(r)));
  if(!cand.length) return;
  const add=[], g=DIR_GEN;
  for(const r of cand){ try{
    const rd=(await publishedRides("rides-twin",r.id)).filter(x=>Number.isFinite(Date.parse(x.start_time)));
    if(!rd.length) continue;
    const rs=(await getPages("stops-twin",`${API}/gtfs_ride_stops/list?gtfs_ride_ids=${rd[Math.floor(rd.length/2)].id}&limit=200`))
      .filter(x=>Number.isFinite(x.gtfs_stop__lat)&&Number.isFinite(x.gtfs_stop__lon)).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    if(rs.map(x=>String(x.gtfs_stop__code)).join(",")!==codes){ log(`route ${r.line_ref}: same ends, different stops: kept apart`); continue; }
    if(genStale(g)) return;
    TWINS.push(r); add.push(...rd);
    log(`route ${r.line_ref} (dir ${r.route_direction}) has the same stops: joined, +${rd.length} trips`);
  }catch(e){ log("twin check failed: "+e.message); } }
  if(!add.length||genStale(g)) return;
  const seen=new Set(rides.map(x=>x.id)); rides=rides.concat(add.filter(x=>!seen.has(x.id))).sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time));
  tomorrow=null; historyOk=false; renderTitle(); render(); if(!inFlight) refresh();   // older positions again: now for every route
}
// @end-route-model
function scheduleLineRetry(){ clearTimeout(lineRetryT);
  const ms=Math.min(120000,15000*2**lineRetry++); log(`timetable retry in ${ms/1000}s`);
  lineRetryT=setTimeout(async()=>{ if(await loadLine()){ loadTwins(); log("timetable loaded on retry"); setUrl(); drawStops(); renderTitle(); render(); loadRoad(); } else render(); },ms); }
function dirOptions(){ // same marketing number, other direction(s)
  if(!route) return [];
  const refs=lineRefs(); return routeOpts.filter(r=>!refs.includes(r.line_ref)&&r.route_mkt===route.route_mkt&&r.agency_name===route.agency_name);
}
// route_long_name: "<stop>-<city><-><stop>-<city>-<suffix>" (suffix like 10, 2#, 1ב, 30). Stop names may contain "-".
// @route-model
function parseRouteName(r){ const p=String(r.route_long_name||"").split("<->");
  const side=(x,suf)=>{ x=String(x||"").trim(); if(suf) x=x.replace(/-[0-9#\u05d0-\u05ea]{1,3}$/,"");
    const i=x.lastIndexOf("-"); return i<0?{stop:x,city:""}:{stop:x.slice(0,i).trim(),city:x.slice(i+1).trim()}; };
  const a=side(p[0],false), b=side(p[1],true); return {fromStop:a.stop,fromCity:a.city,toStop:b.stop,toCity:b.city}; }
// @end-route-model
// labels: intercity -> cities; same city -> terminal stops (+ city); circular (direction 3) -> ↺
function prettyRoute(r){ const n=parseRouteName(r);
  // picker (no coordinates yet): circular if direction "3" and both ends in the same city (433, direction 3, is intercity)
  const loop=String(r.route_direction)==="3"&&!!n.fromCity&&n.fromCity===n.toCity;
  if(n.fromCity&&n.fromCity!==n.toCity) return {from:n.fromCity,to:n.toCity,loop};
  return {from:shortName(n.fromStop)||n.fromCity,to:shortName(n.toStop)||n.toCity,city:n.fromCity,loop}; }
// Switch direction in place, no page reload (that blanked the screen): fetch the other direction's timetable and road
// first, then swap the scene in one go. The map stays where it is.
let switching=false;
// DIR_GEN changes on every in-place direction switch; an async load remembers it at the start and drops its
// result if it changed meanwhile (else a fetch still running for the old direction lands on the new one)
let DIR_GEN=0; const genStale=g=>g!==DIR_GEN;
async function switchDirInPlace(ref){
  if(switching){ toast("Still switching…"); return; } switching=true;
  URL_BARE=false;   // a direction picked: the address names it from now on
  try{
    clearTimeout(lineRetryT); clearTimeout(timer); DIR_GEN++; abortStale(); probeBusy=false; loadTracedRoad.busy=false;
    const g=DIR_GEN;
    // whichever answers first: this page's timetable lookup (Stride: up to a minute when slow) or the Worker's snapshot
    // of that direction (its timetable included); the lookup still finishes and takes over
    let sw=null;
    const viaLine=loadLine(+ref).then(ok=>{ if(ok&&!genStale(g)&&sw){ drawStops(); renderTitle(); render(); } return ok?"line":null; },()=>null);
    const viaSnap=SNAP_URL?readSharedSnapshot("route snapshot (switch)",ref)
      .then(x=>{ if(x&&String(x.ref)===String(ref)&&x.setup){ sw=x; return "snap"; } return null; },()=>null):Promise.resolve(null);
    const got=await new Promise(res=>{ let n=2; for(const p of [viaLine,viaSnap]) p.then(v=>{ if(v) res(v); else if(!--n) res(null); }); });
    if(genStale(g)) return;
    if(!got){ toast("Direction unavailable. Keeping current direction."); return; }
    if(got==="snap"&&String(REF)!==String(ref)) adoptSetup(sw.setup,ref);
    TWINS=got==="snap"?(sw.setup.twins||[]):[]; sharedRoute=null;
    MY_STOP=load("mystop:"+LINE+":"+REF)||""; TO_STOP=load("tostop:"+LINE+":"+REF)||""; SEL_BUS=null; CARD_OPEN=false;
    for(const m of [vehicles,rideStart,vehTrip,identityTime,liveEta]) m.clear(); newestMs=null; strideNewestMs=null; liveTurn=0; liveRetryAt=0;
    predLog.clear(); passed.clear(); tomorrow=null; lastModel=[]; produceBg=null; historyOk=false; historyBusy=false; trafficRead=null; loadAcc();
    prof=null; sectionSig=""; probeRows=[]; probeAt=0; zoneStops=[]; zoneAlong=[];
    road=null; roadFailed=false;
    setUrl(); renderTitle(); drawStops(); render();
    if(sw&&sw.stage!=="stale"&&sw.stage!=="route"){ try{ applySnapshot(sw); detectPasses(); }catch(e){ log("switch snapshot: "+e.message); } }   // road, buses, congestion at once
    if(!road){ if(sw&&Array.isArray(sw.road)&&sw.road.length>1){ setTracedRoad(sw.road,sw.roadPaces); drawStops(); } else loadRoad().catch(e=>log("road: "+e.message)); }
    probeState=sharedRoute?probeState:"off"; restoreSavedProf();   // this direction's last picture at once (if recent); the sweep shows while waiting
    render(); loadTwins();
    log(`switched to line_ref ${REF} in place`);
  }catch(e){ log("in-place switch failed ("+e.message+"): reloading"); switchTo(ref,LINE); }
  finally{ switching=false; if(!inFlight) refresh(); } }
function rememberMap(preserve=false){
  try{ if(HAVE_MAP){ const c=map.getCenter(); sessionStorage.setItem("mapView",JSON.stringify({lat:c.lat,lng:c.lng,z:map.getZoom(),preserve,selected:preserve?SEL_BUS:null})); } }catch(_){}
}
function switchTo(ref,line,stop,to){   // keep the map where it is across the reload; the new line then glides into view
  rememberMap();
  const p=new URLSearchParams();p.set("line",line||LINE);p.set("ref",ref);if(stop)p.set("stop",stop);if(to)p.set("to",to);   // boarding / getting-off stop: picked in a search
  p.set("v",Date.now().toString(36));   // unique URL: the browser may hold an older copy of the page under the plain one (seen: switching direction loaded an old version)
  location.search=p.toString(); }

