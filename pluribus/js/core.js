"use strict";
window.__appParts=(window.__appParts||0)+1;   // counted by start.js, for the boot guard in index.html
const VERSION="v294";
const PAGE_LOADED=Date.now();
// ---------- debug log ----------
const LOG=[];
function log(m){const t=new Date().toISOString().slice(11,23);LOG.push(t+" "+m);if(LOG.length>500)LOG.shift();const e=document.getElementById("dbg");if(e&&e.offsetParent)e.textContent=LOG.join("\n");}
window.addEventListener("error",e=>log("JS error: "+e.message+" @"+(e.lineno||"?")));
window.addEventListener("unhandledrejection",e=>log("Unhandled rejection: "+(e.reason&&e.reason.message||e.reason)));
// ---------- utils ----------
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// @route-model
const parseTs=x=>{const t=Date.parse(String(x||"").replace(" ","T"));return Number.isFinite(t)?t:NaN;};
const tms=r=>Date.parse(r.recorded_at_time);
const TZ="Asia/Jerusalem";
const hm=ms=>new Date(ms).toLocaleTimeString("he-IL",{timeZone:TZ,hour:"2-digit",minute:"2-digit"});
const hms=ms=>new Date(ms).toLocaleTimeString("he-IL",{timeZone:TZ,hour:"2-digit",minute:"2-digit",second:"2-digit"});
const fmtAge=s=>{s=Math.max(0,Math.floor(s));const m=Math.floor(s/60);return m?`${m}m${s%60}s`:`${s}s`;};
function dist(a,b,c,d){const R=6371e3,t=Math.PI/180,dl=(c-a)*t,dn=(d-b)*t;const h=Math.sin(dl/2)**2+Math.cos(a*t)*Math.cos(c*t)*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
// @end-route-model
function toast(t){const e=$("toast");e.textContent=t;e.classList.add("on");clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove("on"),2200);}
function store(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v);return true;}catch(_){return false;}}
function load(k){try{return localStorage.getItem(k);}catch(_){return null;}}

// ---------- config (URL first: this browser may not keep localStorage) ----------
// @route-model
const API="https://open-bus-stride-api.hasadna.org.il";
// @end-route-model
const qs=new URLSearchParams(location.search);
let LINE=qs.get("line")||"484";
let REF=+qs.get("ref")||(LINE==="484"?19094:0);
let MY_STOP=qs.get("stop")||load("mystop:"+LINE+":"+REF)||(REF===19094?"20750":"");   // From (boarding); default Karliback for 484 -> Mevaseret
let TO_STOP=qs.get("to")||load("tostop:"+LINE+":"+REF)||"";                          // To (getting off); per line direction
// @route-model
const RELAY_DEFAULT="https://shiny-shadow-cc40.adishavit.workers.dev";
// @end-route-model
const relayOk=u=>{ try{ const x=new URL(u); return x.protocol==="https:"&&/(^|\.)adishavit\.workers\.dev$/.test(x.hostname)&&x.pathname.replace(/\/$/,"")===""; }catch(_){ return false; } };
let LIVE_BASE=RELAY_DEFAULT;
{ const q=qs.get("relay"), st=load("relay484");
  if(q&&relayOk(q)){ LIVE_BASE=q.replace(/\/$/,""); store("relay484",LIVE_BASE); }
  else if(st&&relayOk(st)) LIVE_BASE=st.replace(/\/$/,"");
  else if(st) store("relay484",null);                      // drop a stored relay that is not allowed
  if(q&&!relayOk(q)) setTimeout(()=>log("ignored ?relay= (not an allowed relay host)"),0); }
// @route-model
const REFRESH_MS=60000, IDLE_REFRESH_MS=180000, TIMEOUT_MS=30000, LIMIT=500, FIRST_WINDOW_MIN=30, KEEP_MIN=30, HISTORY_MIN=90, STALE_MIN=5;   // KEEP: shown on map/cards; HISTORY: kept for "passed my stop" (hourly lines run late)
// @end-route-model
log(`start ${VERSION} line=${LINE} ref=${REF} stop=${MY_STOP} relay=${LIVE_BASE}`);
log(`UA: ${navigator.userAgent} | origin=${location.origin} | secure=${window.isSecureContext}`);
// Opened without a line (the home-screen icon, the bare address), the address stays bare until a line is picked, so an
// icon added from there (Safari keeps the address it was added from) opens on home again
let URL_BARE=!qs.get("line");
function setUrl(){const p=new URLSearchParams(location.search);if(typeof MAP_STYLE!=="undefined"&&MAP_STYLE!==DEF_STYLE())p.set("map",MAP_STYLE);else p.delete("map");p.set("line",LINE);if(REF)p.set("ref",REF);if(MY_STOP)p.set("stop",MY_STOP);else p.delete("stop");if(TO_STOP)p.set("to",TO_STOP);else p.delete("to");p.delete("relay");p.delete("v");
  if(URL_BARE) for(const k of ["line","ref","stop","to"]) p.delete(k);
  try{history.replaceState(null,"",location.pathname+"?"+p.toString());}catch(_){}}

// ---------- network ----------
async function probe(url){const c=new AbortController(),t=setTimeout(()=>c.abort(),10000);
  try{await fetch(url,{mode:"no-cors",signal:c.signal,cache:"no-store"});log("probe: reachable with no-cors => CORS blocks reads");}
  catch(e){log("probe: no-cors failed too ("+e.message+") => network problem");}finally{clearTimeout(t);}}
const ACTIVE=new Set();   // in-flight requests; a direction switch aborts them (they would hold the few connections the browser allows per server)
function abortStale(){ for(const c of ACTIVE){ c.stale=true; c.abort(); } ACTIVE.clear(); }
// @route-model
const TT_RE=/\/(gtfs_routes|gtfs_rides|gtfs_ride_stops)\/list/, TT_TTL=12*3600000;   // every reload / switch repeats them; each names a date (or a date's ids), so a published answer doesn't change
function ttGet(url){ try{ const v=JSON.parse(load("tt:"+url)||"null"); if(v&&Date.now()-v.t<TT_TTL) return v.d; }catch(_){} return null; }
function ttPut(url,d){ if(!Array.isArray(d)||!d.length) return;
  if(d.some(x=>x&&typeof x==="object"&&"start_time" in x&&!x.start_time)) return;   // times not published yet: ask again next time
  if(!store("tt:"+url,JSON.stringify({t:Date.now(),d}))) ttClear(); }
// @end-route-model
function ttClear(){ try{ for(const k of Object.keys(localStorage)) if(k.startsWith("tt:")) localStorage.removeItem(k); }catch(_){} }
async function getJSON(label,url,ms=TIMEOUT_MS,wantArray=true,headers={}){
  const t0=performance.now(), tt=TT_RE.test(url);
  if(tt){ const h=ttGet(url); if(h){ log(`<- ${label} cached`); return h; } }
  log(`-> ${label} ${url}`);
  const c=new AbortController(),t=setTimeout(()=>c.abort(),ms); c.deadline=Date.now()+ms; ACTIVE.add(c);
  try{const r=await fetch(url,{signal:c.signal,cache:"no-store",headers});
    log(`<- ${label} HTTP ${r.status} ${Math.round(performance.now()-t0)}ms${r.headers&&r.headers.get?(" cache="+(r.headers.get("X-Relay-Cache")||"-")):""}`);
    if(!r.ok) throw new Error(`${label}: HTTP ${r.status}`);
    const d=await r.json();
    if(wantArray&&!Array.isArray(d)) throw new Error(`${label}: expected array`);
    if(tt) ttPut(url,d);
    return d;
  }catch(e){
    if(c.stale){ log(`xx ${label} cancelled (direction changed)`); throw new Error(`${label}: cancelled`); }
    log(`!! ${label} ${e.name}: ${e.message}`);
    if(e.name==="AbortError") throw new Error(`${label}: timed out after ${ms/1000}s`);
    if(e.name==="TypeError"){probe(url);throw new Error(`${label}: ${e.message} (network error or blocked by CORS)`);}
    throw e;
  }finally{clearTimeout(t);ACTIVE.delete(c);}
}

// @route-model
// The Ministry of Transport timetable, prepared daily by tools/timetable/build.py and published with the page, one file
// per line number. It answers the timetable lookups (a day's directions of a line, a direction's trips, a trip's stops)
// in one request instead of 4-6 Stride calls (15-30 s each when Stride is busy), also for days Stride has not loaded
// yet (it loads each day after it starts). Without a file (failed, or a line it does not know): Stride, as before.
const TT_BASE=typeof location!=="undefined"&&/^https?:/.test(location.href)?new URL("tt/",location.href).href:"https://videocortex.io/pages/pluribus/tt/";
const ttFiles=new Map(), ttRoutes=new Map();
function ttFile(line){ const k=String(line);
  // a failure is not remembered: the next lookup asks again (a phone that missed the file once, e.g. on a slow
  // connection or during a deploy, otherwise waited on Stride for the rest of the session)
  if(!ttFiles.has(k)) ttFiles.set(k,getJSON("timetable "+k,`${TT_BASE}l/${encodeURIComponent(k.replace(/[^\p{L}\p{N}]/gu,"_"))}.json`,8000,false)
    .then(f=>{ for(const r of f.routes) ttRoutes.set(String(r.route.line_ref),r); return f; }).catch(()=>{ ttFiles.delete(k); return null; }));
  return ttFiles.get(k); }
const ilMidnight=d=>{ const h=+new Date(Date.parse(d+"T12:00:00Z")).toLocaleString("en-GB",{hour:"2-digit",hour12:false,timeZone:TZ}); return Date.parse(d+"T00:00:00Z")-(h-12)*3600000; };
async function fromTimetable(url){
  const u=new URL(url), q=u.searchParams, iso=ms=>new Date(ms).toISOString();
  if(u.pathname.endsWith("/gtfs_routes/list")){
    const d=q.get("date_from"); if(!q.get("route_short_name")||d!==q.get("date_to")) return null;
    const f=await ttFile(q.get("route_short_name")); if(!f||d<f.first||d>f.last) return null;   // a day the file does not cover: Stride
    return f.routes.filter(r=>r.days[d]!=null).map(r=>({...r.route,id:`tt:${r.route.line_ref}:${d}`,date:d}));
  }
  const id=q.get("gtfs_route_id")||q.get("gtfs_ride_ids")||""; if(!id.startsWith("tt:")) return null;
  const [,ref,d,k]=id.split(":"), r=ttRoutes.get(ref); if(!r) return null;
  const t0=ilMidnight(d), table=r.tables[r.days[d]]||[];
  if(u.pathname.endsWith("/gtfs_rides/list"))
    return table.map(([s,dur,trip],i)=>({id:`tt:${ref}:${d}:${i}`,start_time:iso(t0+s*1000),end_time:iso(t0+(s+dur)*1000),journey_ref:trip+"_tt",gtfs_route__date:d}));
  const s=(table[+k]||[])[0]; if(s==null) return [];
  return r.stops.map(([seq,code,name,city,lat,lon,off,pu,dof])=>({id:`${id}:${seq}`,stop_sequence:seq,gtfs_stop__code:code,gtfs_stop__name:name,gtfs_stop__city:city,
    gtfs_stop__lat:lat,gtfs_stop__lon:lon,arrival_time:iso(t0+(s+off)*1000),departure_time:iso(t0+(s+off)*1000),pickup_type:pu,drop_off_type:dof}));
}
async function getPages(label,url){
  if(/\/gtfs_(routes|rides|ride_stops)\/list/.test(url)){ const t=await fromTimetable(url); if(t){ log(`<- ${label} from the timetable (${t.length})`); return t; } }
  const size=Number(new URL(url).searchParams.get("limit"));
  if(!(size>0)) throw new Error("Pagination requires a positive limit");
  const rows=[], seen=new Set();
  for(let offset=0;;offset+=size){
    const page=await getJSON(label,offset?url+"&offset="+offset:url);
    if(page.length===size && seen.has(page[0].id)) throw new Error(label+": repeated page");
    if(page.length===size) seen.add(page[0].id);
    rows.push(...page);
    if(page.length<size) return rows;
  }
}
// @end-route-model

