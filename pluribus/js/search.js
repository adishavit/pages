"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- search: lines and stops, in one box ----------
// Lines: the line numbers come from tt/lines.json (instant suggestions; "no such line" without asking Stride); a line's
// routes come from its timetable file (or Stride), shown one block per line with its directions, the closest first.
// Stops: tt/stops.json (every stop with the routes that pick up there), searched by name, city or the code on the
// stop's sign; Hebrew without quote marks or final letters, abbreviations (ת. = תחנה), and one or two typos.
// Both files are made daily by tools/timetable/build.py. Without them the box falls back to the old line lookup.

// --- where "near" is: the user's location if on, else the middle of the map
function searchHere(){ if(typeof ME!=="undefined"&&ME) return [ME.lat,ME.lon];
  if(HAVE_MAP){ try{ const c=map.getCenter(); return [c.lat,c.lng]; }catch(_){} } return null; }
const fmtDist=m=>m<950?`${Math.max(50,Math.round(m/50)*50)} m`:m<20000?`${(m/1000).toFixed(1)} km`:`${Math.round(m/1000)} km`;
const lineSort=(a,b)=>(parseInt(a,10)||1e9)-(parseInt(b,10)||1e9)||String(a).localeCompare(String(b));

// --- the published search files: fetched once, kept by the browser's HTTP cache (not "no-store" like getJSON)
async function fetchFile(label,url,ms){
  const c=new AbortController(), t=setTimeout(()=>c.abort(),ms), t0=performance.now();
  try{ const r=await fetch(url,{signal:c.signal}); log(`<- ${label} HTTP ${r.status} ${Math.round(performance.now()-t0)}ms`);
    if(!r.ok) throw new Error("HTTP "+r.status); return await r.json(); }
  finally{ clearTimeout(t); } }
const SEARCH_FILES={};
function searchFile(name,prep,ms){   // a failure is not kept: the next search asks again
  if(!SEARCH_FILES[name]) SEARCH_FILES[name]=fetchFile(name,TT_BASE+name,ms).then(prep).catch(e=>{ log(`search file ${name}: ${e.message}`); delete SEARCH_FILES[name]; return null; });
  return SEARCH_FILES[name]; }
const lineList=()=>searchFile("lines.json",j=>Array.isArray(j&&j.lines)?{all:j.lines.map(String),set:new Set(j.lines.map(String))}:null,8000);
const stopIndex=()=>searchFile("stops.json",prepStops,30000);

// --- text: lower case, no niqqud, quote marks, punctuation or final letters; abbreviations spelled out as extra words
const FINALS={"ך":"כ","ם":"מ","ן":"נ","ף":"פ","ץ":"צ"};
function normText(s){ return String(s||"").toLowerCase().normalize("NFKD").replace(/[̀-֑ͯ-ׇ]/g,"")
  .replace(/[ךםןףץ]/g,c=>FINALS[c]).replace(/["'`׳״]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim(); }
const ABBR={"ת":["תחנה","תחנת"],"תח":["תחנה","תחנת"],"רקל":["רכבת","קלה"],"ביהס":["בית","ספר"],"ביח":["בית","חולים"],"ביהח":["בית","חולים"],
  "שד":["שדרות"],"רח":["רחוב"],"צ":["צומת"],"מ":["מסוף","מרכז"],"תמ":["תחנה","מרכזית"],"אוני":["אוניברסיטה"],"קנ":["קניון"],"ככר":["כיכר"],"כיכר":["ככר"]};
function searchTokens(s){ const t=normText(s).split(" ").filter(Boolean), out=[...t]; for(const w of t) if(ABBR[w]) out.push(...ABBR[w]); return out; }
// edit distance between q and the start of t (q is what was typed so far), at most `max`; Infinity if more
function prefixEdits(q,t,max){
  const n=q.length, m=Math.min(t.length,n+max); let prev=Array.from({length:m+1},(_,j)=>j);
  for(let i=1;i<=n;i++){ const cur=[i]; let lo=i;
    for(let j=1;j<=m;j++){ const v=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(q[i-1]===t[j-1]?0:1)); cur.push(v); if(v<lo) lo=v; }
    if(lo>max) return Infinity; prev=cur; }
  let best=Infinity; for(let j=Math.max(0,n-max);j<=m;j++) best=Math.min(best,prev[j]); return best; }
// how well one typed word matches a list of words: 4 whole word, 3 start of a word, 2 inside one, 1 with a typo, 0 not at all
function wordScore(q,toks){ let best=0;
  for(const t of toks){ if(t===q) return 4; if(t.startsWith(q)) best=3; else if(best<2&&q.length>=3&&t.includes(q)) best=2; }
  if(best||q.length<4) return best;
  const max=q.length>=7?2:1; for(const t of toks) if(Math.abs(t.length-q.length)<=max+8&&prefixEdits(q,t,max)<=max) return 1;
  return 0; }

// --- the stop index
function prepStops(j){
  if(!j||!Array.isArray(j.stops)||!Array.isArray(j.routes)) return null;
  const cities=j.cities||[], ctoks=cities.map(c=>searchTokens(c));
  const routes=j.routes.map(([ref,num,ag,toName,toCity,loop])=>({ref:String(ref),num:String(num),agency:(j.agencies||[])[ag]||"",toName,toCity,loop:!!loop}));
  const stops=j.stops.map(([code,name,ci,la,lo,all,en],i)=>({i,code:String(code),name,en:en||"",city:cities[ci]||"",lat:la/1e5,lon:lo/1e5,
    ks:all.filter(k=>k>=0),ka:all.filter(k=>k<0).map(k=>-k-1),   // routes that board here; that only get off here
    toks:searchTokens(name+" "+(en||"")),ctoks:ctoks[ci]||[],key:normText(name)}));
  log(`stop index: ${stops.length} stops, ${routes.length} routes`);
  return {first:j.first,routes,stops,byCode:new Map(stops.map(s=>[s.code,s]))}; }
// Stops matching the query, best first, the two sides of a street (same name and city, within 400 m) as one place.
function findStops(ix,q,here,limit=12){
  const qn=normText(q); if(!qn) return [];
  const hits=[];
  if(/^\d+$/.test(qn)){   // digits: the code on the stop's sign
    const s=ix.byCode.get(qn.replace(/^0+(?=\d)/,"")); if(s) hits.push({s,score:100});
  }else{
    const qt=qn.split(" ").filter(Boolean);
    for(const s of ix.stops){ let sc=0;
      for(const w of qt){ const v=Math.max(wordScore(w,s.toks),.8*wordScore(w,s.ctoks)); if(!v){ sc=-1; break; } sc+=v; }
      if(sc<0) continue;
      if(qt.length>1&&s.key.includes(qn)) sc+=1;   // the words together, in that order ("הר הרצל" as a phrase)
      // how well the words match comes first (a whole word beats the start of one); among equal matches, busier
      // stops, then closer ones: a stop is often where you are going, not where you are (at most 3 + 1 points)
      sc=sc*4+Math.min(3,.5*Math.log2(1+s.ks.length+s.ka.length));
      if(here) sc-=Math.min(100,dist(here[0],here[1],s.lat,s.lon)/1000)/100;
      hits.push({s,score:sc}); }
    hits.sort((a,b)=>b.score-a.score);
  }
  return toPlaces(hits,here,limit); }
function toPlaces(hits,here,limit){   // hits in order -> places (the two sides of a street as one), at most limit
  const places=[];
  for(const h of hits){ if(places.length>=limit) break;
    const p=places.find(p=>p.key===h.s.key&&p.city===h.s.city&&p.stops.some(o=>dist(o.lat,o.lon,h.s.lat,h.s.lon)<400));
    if(p) p.stops.push(h.s); else places.push({key:h.s.key,name:h.s.name,en:h.s.en,city:h.s.city,stops:[h.s],score:h.score}); }
  for(const p of places) p.m=here?Math.min(...p.stops.map(s=>dist(here[0],here[1],s.lat,s.lon))):null;
  return places; }
// the closest places with a line that boards there, nearest first (within NEAR_M)
const NEAR_M=1000, NEAR_N=4;
function nearPlaces(ix,here,n=NEAR_N){
  const dLat=NEAR_M/111000, dLon=NEAR_M/(111000*Math.cos(here[0]*Math.PI/180));
  const hits=ix.stops.filter(s=>s.ks.length&&Math.abs(s.lat-here[0])<dLat&&Math.abs(s.lon-here[1])<dLon)
    .map(s=>({s,m:dist(here[0],here[1],s.lat,s.lon)})).filter(x=>x.m<=NEAR_M).sort((a,b)=>a.m-b.m);
  return toPlaces(hits,here,n); }

// --- line results: one block per line (operator + number), its directions inside, the closest line first
function routeTrips(r){   // trips today from the timetable file; null if not known
  const t=typeof ttRoutes!=="undefined"&&ttRoutes.get(String(r.line_ref)); if(!t) return null;
  const k=t.days[r.date||todayIL()]; return k==null?0:(t.tables[k]||[]).length; }
function routeDist(r,here){ const t=here&&typeof ttRoutes!=="undefined"&&ttRoutes.get(String(r.line_ref)); if(!t) return null;
  let m=Infinity; for(const s of t.stops) m=Math.min(m,dist(here[0],here[1],s[4],s[5])); return Number.isFinite(m)?m:null; }
function groupLines(list,here){
  const groups=new Map();
  for(const r of list){ const k=`${r.route_short_name}|${r.route_mkt||""}|${r.agency_name||""}`;
    if(!groups.has(k)) groups.set(k,{num:r.route_short_name,agency:r.agency_name||"",routes:[]}); groups.get(k).routes.push(r); }
  const out=[...groups.values()];
  for(const g of out){
    g.m=null; for(const r of g.routes){ const m=routeDist(r,here); if(m!=null&&(g.m==null||m<g.m)) g.m=m; }
    g.cur=g.routes.some(r=>String(r.line_ref)===String(REF));
    // per direction: the variant with the most trips today first (main), the others behind "more"
    const dirs=new Map();
    for(const r of g.routes){ const d=String(r.route_direction||""); if(!dirs.has(d)) dirs.set(d,[]); dirs.get(d).push(r); }
    const main=a=>({"0":0,"#":0,"":0})[String(a.route_alternative||"")]===0?1:0;
    g.dirs=[...dirs.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,rs])=>rs.sort((a,b)=>(routeTrips(b)||0)-(routeTrips(a)||0)||main(b)-main(a)));
    const p=prettyRoute(g.dirs[0][0]); g.city=p.city||""; g.ends=p.city?"":[p.from,p.to].filter(Boolean).join(" – ");
  }
  return out.sort((a,b)=>(a.m==null)-(b.m==null)||(a.m||0)-(b.m||0)||b.cur-a.cur); }
function dirButton(r,more){ const p=prettyRoute(r), n=routeTrips(r), cur=String(r.line_ref)===String(REF);
  const nstops=more&&typeof ttRoutes!=="undefined"&&ttRoutes.get(String(r.line_ref));
  const note=[n===0?"no trips today":n!=null?`${n} trip${n===1?"":"s"} today`:"", nstops?`${nstops.stops.length} stops`:""].filter(Boolean).join(" · ");
  return `<button class="dopt${cur?" cur":""}${n===0?" none":""}" data-ref="${esc(r.line_ref)}" data-line="${esc(r.route_short_name)}">`+
    (p.loop?`<bdi dir="rtl" lang="he" class="rt">↺ ${esc(p.from)}</bdi>`:routeHtml(p.from,p.to))+
    (cur?' <span class="badge b-live">current</span>':"")+(note?` <span class="mut nt">${esc(note)}</span>`:"")+`</button>`; }
// where along a route the user is (0 at its first stop, 1 at its last); null if not known
function routeFrac(r,here){ const t=here&&typeof ttRoutes!=="undefined"&&ttRoutes.get(String(r.line_ref)); if(!t||t.stops.length<2) return null;
  let bi=0,bm=Infinity; t.stops.forEach((s,i)=>{ const m=dist(here[0],here[1],s[4],s[5]); if(m<bm){ bm=m; bi=i; } }); return bi/(t.stops.length-1); }
// One row per line: its number, the direction shown, and a button that swaps to the other direction. The direction
// shown first is the one you are on, else the one that has more of its route ahead of you (where you'd ride it).
function lineRow(g,r,hidden){ const p=prettyRoute(r), n=routeTrips(r), cur=String(r.line_ref)===String(REF);
  const meta=[g.agency?`<bdi lang="he">${esc(g.agency)}</bdi>`:"", n===0?"no trips today":n!=null?`${n} trip${n===1?"":"s"} today`:"", g.m!=null&&ME?fmtDist(g.m):""].filter(Boolean).join(" · ");
  return `<button class="dopt lrow${cur?" cur":""}${n===0?" none":""}"${hidden?" hidden":""} data-ref="${esc(r.line_ref)}" data-line="${esc(r.route_short_name)}">`+
    `<b class="ln">${esc(g.num)}</b><span class="lt">`+(p.loop?`<bdi dir="rtl" lang="he" class="rt">↺ ${esc(p.from)}</bdi>`:routeHtml(p.from,p.to))+
    `<span class="mut nt">${cur?'<span class="badge b-live">current</span> ':""}${meta}</span></span></button>`; }
function lineGroupsHtml(list){
  const here=searchHere();
  return groupLines(list,here).map(g=>{ const more=g.dirs.flatMap(rs=>rs.slice(1)), mains=g.dirs.map(rs=>rs[0]);
    let first=mains.findIndex(r=>String(r.line_ref)===String(REF));
    if(first<0&&mains.length>1){ const f=mains.map(r=>routeFrac(r,here)); if(f.every(x=>x!=null)) first=f.indexOf(Math.min(...f)); }
    if(first<0) first=0;
    const order=[mains[first],...mains.filter((_,i)=>i!==first)];
    return `<div class="lg l1">`+order.map((r,i)=>lineRow(g,r,i>0)).join("")+
      (order.length>1?`<button class="swap" type="button" aria-label="Other direction" title="Other direction">⇄</button>`:"")+
      (more.length?`<details class="more"><summary>${more.length} other version${more.length>1?"s":""}</summary>${more.map(r=>dirButton(r,true)).join("")}</details>`:"")+
      `</div>`; }).join(""); }

// --- stop results
function stopPlaceHtml(p,i){
  const ix=SEARCH_STOPS; if(!ix) return "";
  const nums=[...new Set(p.stops.flatMap(s=>s.ks.map(k=>ix.routes[k].num)))].sort(lineSort);
  const shown=nums.slice(0,6).map(n=>`<span class="lnum">${esc(n)}</span>`).join("")+(nums.length>6?`<span class="mut"> +${nums.length-6}</span>`:"");   // one line on a 320 px phone
  return `<div class="sg"><button class="sgh" data-place="${i}" aria-expanded="false">`+
    `<span class="sgn">${p.saved?'<span class="svm" aria-label="Saved">★</span>':""}<bdi lang="he" dir="rtl">${esc(p.name)}</bdi>${p.city?`<span class="mut"> · <bdi lang="he">${esc(p.city)}</bdi></span>`:""}`+
    `${p.m!=null&&ME?`<span class="dist">${fmtDist(p.m)}</span>`:""}</span>`+
    `<span class="sgm">${shown||'<span class="mut">no lines board here</span>'}<span class="mut code"> · stop ${p.stops.map(s=>esc(s.code)).join(", ")}</span></span>`+
    `${p.saved?'<span class="sgm nxs mut"></span>':""}</button><div class="sgl" hidden></div></div>`; }
// a place opened: every route that boards there, by line number, with its next departures from the timetable
function stopLinesHtml(p){
  const ix=SEARCH_STOPS;
  const by=new Map();   // versions of a line from the same stop to the same place are one row
  for(const s of p.stops) for(const k of s.ks){ const r=ix.routes[k];
    const to=r.loop?`↺ ${r.toCity||shortName(r.toName)}`:(r.toCity&&r.toCity!==s.city?r.toCity:shortName(r.toName));
    const key=r.num+"|"+s.code+"|"+to; if(by.has(key)) by.get(key).refs.push(r.ref); else by.set(key,{r,s,to,refs:[r.ref]}); }
  const rows=[...by.values()].sort((a,b)=>lineSort(a.r.num,b.r.num)||a.to.localeCompare(b.to));
  if(!rows.length) return `<div class="mut">No line boards here.</div>`;
  const nums=new Map(); for(const x of rows){ if(!nums.has(x.r.num)) nums.set(x.r.num,[]); nums.get(x.r.num).push(x); }
  // one row per line number; where it goes in each direction (often from the other side of the street) swaps in place
  return [...nums.values()].map(xs=>`<div class="l1 slr">`+xs.map(({r,s,to,refs},i)=>
    `<button class="dopt lrow"${i?" hidden":""} data-ref="${esc(r.ref)}" data-line="${esc(r.num)}" data-stop="${esc(s.code)}">`+
    `<b class="ln">${esc(r.num)}</b><span class="lt"><bdi dir="rtl" lang="he" class="rt">${esc(to)}</bdi>`+
    `<span class="mut nt">${p.stops.length>1?`stop ${esc(s.code)}`:""}<span class="nx" data-nx="${esc(refs.join(","))}|${esc(s.code)}"></span></span></span></button>`).join("")+
    (xs.length>1?`<button class="swap" type="button" aria-label="Other direction" title="Other direction">⇄</button>`:"")+`</div>`).join(""); }
// next departures from a stop, from the route's timetable file (today's trips; offsets from the first stop)
async function nextAtStop(num,ref,code,n=2){
  const f=await ttFile(num), t=f&&ttRoutes.get(String(ref)); if(!t) return null;
  const st=t.stops.find(x=>String(x[1])===String(code)); if(!st) return null;
  const now=Date.now(), out=[];
  for(const k of [-1,0]){ const d=dayIL(k), tb=t.tables[t.days[d]]; if(!tb) continue; const t0=ilMidnight(d);
    for(const [s] of tb){ const at=t0+(s+st[6])*1000; if(at>=now-60000) out.push(at); } }
  return out.sort((a,b)=>a-b).slice(0,n); }
function fillNext(el){
  for(const x of el.querySelectorAll("[data-nx]")){ const [refs,code]=x.dataset.nx.split("|"), btn=x.closest(".dopt"), num=btn.dataset.line;
    Promise.all(refs.split(",").map(ref=>nextAtStop(num,ref,code).then(ts=>(ts||[]).map(t=>({t,ref})),()=>[]))).then(all=>{
      const ts=all.flat().sort((a,b)=>a.t-b.t).slice(0,2); const sep=x.previousSibling&&x.previousSibling.textContent.trim()?" · ":"";
      x.textContent=sep+(ts.length?ts.map(a=>hm(a.t)).join(", "):"no more today");
      if(ts.length) btn.dataset.ref=ts[0].ref; }); } }   // a tap opens the version that comes next

// --- trips to a stop: direct lines from stops within a walk of the user (or the map's middle) to the chosen place,
// by when they arrive there (walk to the stop, the next departure in the timetable, the ride). Times are scheduled;
// opening one shows that line with both stops set, and its live arrival there.
const WALK_M=800, WALK_MPS=1.2, WALK_DETOUR=1.3, TRIP_HOURS=3;
const walkMin=m=>Math.max(1,Math.round(m*WALK_DETOUR/WALK_MPS/60));
async function tripsTo(p,here,now=Date.now()){
  const ix=SEARCH_STOPS; if(!ix||!here) return null;
  const dLat=WALK_M/111000, dLon=WALK_M/(111000*Math.cos(here[0]*Math.PI/180));
  const near=ix.stops.filter(s=>Math.abs(s.lat-here[0])<dLat&&Math.abs(s.lon-here[1])<dLon).map(s=>({s,m:dist(here[0],here[1],s.lat,s.lon)})).filter(x=>x.m<=WALK_M);
  const dest=new Set(p.stops.map(s=>s.code)), destK=new Set(p.stops.flatMap(s=>s.ks.concat(s.ka)));
  if(near.some(x=>dest.has(x.s.code))) return {walk:walkMin(Math.min(...near.filter(x=>dest.has(x.s.code)).map(x=>x.m))),trips:[]};
  const cand=new Map();   // route index -> origin stops near here that board it
  for(const x of near) for(const k of x.s.ks) if(destK.has(k)){ if(!cand.has(k)) cand.set(k,[]); cand.get(k).push(x); }
  const trips=[];
  await Promise.all([...cand].map(async([k,origins])=>{ const r=ix.routes[k];
    const f=await ttFile(r.num), t=f&&ttRoutes.get(String(r.ref)); if(!t) return;
    const at=code=>t.stops.findIndex(x=>String(x[1])===String(code));
    const di=t.stops.findIndex(x=>dest.has(String(x[1]))); if(di<0) return;
    let best=null;
    for(const o of origins){ const oi=at(o.s.code); if(oi<0||oi>=di) continue;   // the bus has to get to the origin first
      const run=nextRun(t,oi,di,now+walkMin(o.m)*60000,now+TRIP_HOURS*3600000);
      if(run&&(!best||run.arr<best.arr)) best={r,o,dep:run.dep,arr:run.arr,dest:t.stops[di],to:p}; }
    if(best) trips.push(best); }));
  trips.sort((a,b)=>a.arr-b.arr);
  // with one change, where that gets there sooner than any direct line (or there is none)
  let ch=[]; try{ ch=await changeTrips(p,here,near,now); }catch(e){ log("trips with a change: "+e.message); }
  const first=trips.length?trips[0].arr:Infinity;
  const all=trips.concat(ch.filter(x=>x.arr<first).slice(0,3)).sort((a,b)=>a.arr-b.arr);
  return {trips:all.slice(0,6),walk:null}; }
// the first trip of a route's timetable (today's or one that started yesterday) leaving stop index i at or after
// `after` and no later than `until`, and when it gets to stop index j
function nextRun(t,i,j,after,until){ let best=null; const off0=t.stops[i][6], off1=t.stops[j][6];
  for(const k of [-1,0]){ const d=dayIL(k), tb=t.tables[t.days[d]]; if(!tb) continue; const t0=ilMidnight(d);
    for(const [s0] of tb){ const dep=t0+(s0+off0)*1000; if(dep<after||dep>until) continue;
      if(!best||dep<best.dep) best={dep,arr:t0+(s0+off1)*1000}; } }
  return best; }

// --- trips with one change. tt/net.json has every route of stops.json as its stops in order (indexes into the stop
// list) and minutes from its first stop. A first pass over it, with no timetables, finds the pairs of lines that
// could work (ride, change within a short walk, ride) by their riding and walking time; only the best few are then
// timed from their timetable files, as the direct trips are.
const XFER_M=300, XFER_MIN=2, CHANGE_PAIRS=10, CELL=.004;   // a cell is about 440 m by 380 m: the 3x3 around a stop covers 300 m
const netFile=()=>searchFile("net.json",j=>Array.isArray(j&&j.routes)?j:null,30000);
function stopsNear(ix,lat,lon,m){
  if(!ix.grid){ ix.grid=new Map(); for(const s of ix.stops){ const c=Math.floor(s.lat/CELL)+","+Math.floor(s.lon/CELL); if(!ix.grid.has(c)) ix.grid.set(c,[]); ix.grid.get(c).push(s); } }
  const a=Math.floor(lat/CELL), b=Math.floor(lon/CELL), out=[];
  for(let x=a-1;x<=a+1;x++) for(let y=b-1;y<=b+1;y++) for(const s of ix.grid.get(x+","+y)||[]){ const d=dist(lat,lon,s.lat,s.lon); if(d<=m) out.push({s,m:d}); }
  return out; }
async function changeTrips(p,here,near,now){
  const ix=SEARCH_STOPS, net=await netFile();
  if(!net||net.first!==ix.first||net.routes.length!==ix.routes.length) return [];   // not from the same build
  const R=net.routes, dest=new Set(p.stops.map(s=>s.i));
  const at=(seq,n,from=0)=>{ for(let q=from;q<seq.length;q++) if(seq[q]===n) return q; return -1; };
  const gets=(n,k)=>{ const s=ix.stops[n]; return s.ks.includes(k)||s.ka.includes(k); };
  // second rides: the routes that get to the place
  const last=new Set(); for(const s of p.stops) for(const k of s.ks.concat(s.ka)) last.add(k);
  const destAfter=(k,b)=>{ const seq=R[k][0]; for(let q=b+1;q<seq.length;q++) if(dest.has(seq[q])&&gets(seq[q],k)) return q; return -1; };
  // first rides: each route that boards near here, from the stop nearest to here that boards it
  const first=new Map();
  for(const o of near) for(const k of o.s.ks) if(!first.has(k)||o.m<first.get(k).m) first.set(k,o);
  const nearMemo=new Map(), best=new Map();
  for(const [k,o] of first){ if(last.has(k)) continue;   // goes there itself: a direct trip
    const [seq,off]=R[k], oq=at(seq,o.s.i); if(oq<0) continue;
    for(let q=oq+1;q<seq.length;q++){ const n=seq[q]; if(n<0||!gets(n,k)) continue;
      if(!nearMemo.has(n)){ const s=ix.stops[n]; nearMemo.set(n,stopsNear(ix,s.lat,s.lon,XFER_M)); }
      for(const y of nearMemo.get(n)) for(const k2 of y.s.ks){ if(k2===k||!last.has(k2)) continue;
        const [seq2,off2]=R[k2], b=at(seq2,y.s.i); if(b<0) continue; const j=destAfter(k2,b); if(j<0) continue;
        const xw=y.s.i===n?0:walkMin(y.m), est=walkMin(o.m)+(off[q]-off[oq])+xw+XFER_MIN+(off2[j]-off2[b]);
        const key=k+","+k2; if(!best.has(key)||est<best.get(key).est) best.set(key,{est,k,k2,o,xa:ix.stops[n],y,xw,d:ix.stops[seq2[j]]}); } } }
  // the best few pairs, with no more than 3 sharing a second ride, so that different ways there get timed
  const per=new Map(), pairs=[];
  for(const c of [...best.values()].sort((a,b)=>a.est-b.est)){ if(pairs.length>=CHANGE_PAIRS) break;
    const n=per.get(c.k2)||0; if(n<3){ per.set(c.k2,n+1); pairs.push(c); } }
  const until=now+TRIP_HOURS*3600000, out=[];
  await Promise.all(pairs.map(async c=>{ const r=ix.routes[c.k], r2=ix.routes[c.k2];
    const [f1,f2]=await Promise.all([ttFile(r.num),ttFile(r2.num)]); const t1=f1&&ttRoutes.get(r.ref), t2=f2&&ttRoutes.get(r2.ref); if(!t1||!t2) return;
    const idx=(t,code,from=0)=>{ for(let q=from;q<t.stops.length;q++) if(String(t.stops[q][1])===code) return q; return -1; };
    const oi=idx(t1,c.o.s.code), xi=oi<0?-1:idx(t1,c.xa.code,oi+1); if(xi<0) return;
    const bi=idx(t2,c.y.s.code), di=bi<0?-1:idx(t2,c.d.code,bi+1); if(di<0) return;
    const a=nextRun(t1,oi,xi,now+walkMin(c.o.m)*60000,until); if(!a) return;
    const b=nextRun(t2,bi,di,a.arr+(c.xw+XFER_MIN)*60000,until); if(!b) return;
    out.push({r,o:c.o,dep:a.dep,arr:b.arr,dest:t1.stops[xi],to:p,change:{r:r2,at:c.xa,from:c.y.s,walk:c.xw,arr1:a.arr,dep:b.dep}}); }));
  // several first rides can make the same second one: keep the one that leaves last (the least waiting), then the
  // shortest walk; and one trip for each pair of line numbers
  out.sort((a,b)=>a.arr-b.arr||b.dep-a.dep||a.change.walk-b.change.walk);
  const seen=new Set(); return out.filter(x=>{ const k1=x.change.r.ref+"@"+x.change.dep, k2=x.r.num+">"+x.change.r.num;
    if(seen.has(k1)||seen.has(k2)) return false; seen.add(k1); seen.add(k2); return true; }); }
function tripsHtml(res,fromMe){
  if(!res) return `<div class="mut">Trip search needs the stop list.</div>`;
  if(res.walk!=null) return `<div class="mut">It's about a ${res.walk} min walk from ${fromMe?"you":"the middle of the map"}.</div>`;
  if(!res.trips.length) return `<div class="mut">No trip from within ${WALK_M} m of ${fromMe?"you":"the middle of the map"} in the next ${TRIP_HOURS} hours, direct or with one change.</div>`;
  const he=t=>`<bdi dir="rtl" lang="he">${esc(shortName(t))}</bdi>`, full=t=>`<bdi dir="rtl" lang="he">${esc(t)}</bdi>`;
  return res.trips.map(x=>{ const c=x.change;
    return `<button class="dopt trip" data-ref="${esc(x.r.ref)}" data-line="${esc(x.r.num)}" data-stop="${esc(x.o.s.code)}" data-to="${esc(x.dest[1])}">`+
    `<b class="ln">${esc(x.r.num)}</b>${c?` → <b class="ln">${esc(c.r.num)}</b>`:""} <span>arrive <b>${hm(x.arr)}</b></span>`+
    `<span class="mut nt"> · walk ${walkMin(x.o.m)} min to ${he(x.o.s.name)}, leaves ${hm(x.dep)}`+
    (c?` · change at ${full(c.at.name)}${c.walk?` (${c.walk} min walk to ${full(c.from.name)})`:""} to ${esc(c.r.num)} at ${hm(c.dep)}`
      :` · ${Math.round((x.arr-x.dep)/60000)} min ride`)+`</span></button>`; }).join("")+
    `<div class="mut nt">Scheduled times. Open a trip for the live arrival.</div>`; }
async function showTrips(btn){ const p=searchPlaces[+btn.dataset.go], box=btn.closest(".sgl").querySelector(".trips"); if(!p||!box) return;
  const here=searchHere(), fromMe=!!ME; box.hidden=false; box.innerHTML=`<div class="mut">Finding trips…</div>`;
  try{ box.innerHTML=`<h3>Trips from ${fromMe?"your location":"the middle of the map"}</h3>`+tripsHtml(await tripsTo(p,here),fromMe); }
  catch(e){ log("trips: "+e.message); box.innerHTML=`<div class="mut">Trip search failed.</div>`; } }

// --- the box
let SEARCH_STOPS=null, searchSeq=0, searchT=0, searchPlaces=[];
function searchReset(){ clearTimeout(searchT); searchSeq++; $("lineIn").value=""; $("sugg").innerHTML=""; $("stopOpts").innerHTML=""; $("searchMsg").textContent=""; searchPlaces=[];
  lineList(); renderHome(); }   // fetch the line list while the user types; the home view loads the stops

// --- the empty box is home: saved lines and stops (next departures), the stops near you, then recent lines.
// Saved items live in this browser only (localStorage), like the recent lines.
const SAVED_STOPS="savedStops", SAVED_LINES="savedLines";
const loadList=k=>{ try{ const v=JSON.parse(load(k)||"[]"); return Array.isArray(v)?v:[]; }catch(_){ return []; } };
const placeKey=p=>p.stops.map(s=>s.code).sort().join(",");
function isSavedStop(p){ const k=placeKey(p); return loadList(SAVED_STOPS).some(x=>(x.codes||[]).slice().sort().join(",")===k); }
function toggleSavedStop(p){ const k=placeKey(p), l=loadList(SAVED_STOPS), i=l.findIndex(x=>(x.codes||[]).slice().sort().join(",")===k);
  if(i>=0) l.splice(i,1); else l.unshift({codes:p.stops.map(s=>s.code),name:p.name,city:p.city});
  store(SAVED_STOPS,JSON.stringify(l.slice(0,12))); return i<0; }
function isSavedLine(ref){ return loadList(SAVED_LINES).some(x=>String(x.ref)===String(ref)); }
function toggleSavedLine(row){   // the direction shown in that row; for the line on the map, from your stop
  const ref=String(row.dataset.ref), cur=ref===String(REF), r=(pickOpts||routeOpts).find(x=>String(x.line_ref)===ref), p=r?prettyRoute(r):{};
  const l=loadList(SAVED_LINES), i=l.findIndex(x=>String(x.ref)===ref);
  if(i>=0) l.splice(i,1); else l.unshift({ref,line:String(row.dataset.line),stop:cur?MY_STOP||"":"",from:(cur?title.from:p.from)||"",to:(cur?title.to:p.to)||""});
  store(SAVED_LINES,JSON.stringify(l.slice(0,12))); return i<0; }
function syncStar(g){ const st=g&&g.querySelector(":scope > .star"), row=g&&g.querySelector(":scope > .lrow:not([hidden])"); if(!st||!row) return;
  const on=isSavedLine(row.dataset.ref); st.setAttribute("aria-pressed",String(on)); st.textContent=on?"★":"☆";
  st.setAttribute("aria-label",on?"Saved: tap to remove":"Save this line"); }
function nearFail(){ const b=document.querySelector("#pick .nearOn"); if(b){ b.disabled=false; b.textContent="Show stops near me"; } }
let homeSeq=0, homeAt=null;
const homeOpen=()=>!$("pick").hidden&&!$("lineIn").value.trim();
async function renderHome(){
  const my=++homeSeq, sv=$("savedOpts"), so=$("stopOpts");
  starCurrentLine();
  const lines=loadList(SAVED_LINES), stopsSaved=loadList(SAVED_STOPS);
  if(!SEARCH_STOPS){ if(stopsSaved.length||lines.length) sv.innerHTML=`<h3>Saved</h3><div class="mut">Loading…</div>`;
    const ix=await stopIndex(); if(ix) SEARCH_STOPS=ix; }
  if(my!==homeSeq||!homeOpen()) return;
  const ix=SEARCH_STOPS, here=typeof ME!=="undefined"&&ME?[ME.lat,ME.lon]:null;
  const saved=ix?stopsSaved.map(x=>{ const st=(x.codes||[]).map(c=>ix.byCode.get(String(c))).filter(Boolean); if(!st.length) return null;
    const p={key:st[0].key,name:st[0].name,en:st[0].en,city:st[0].city,stops:st,saved:true};
    p.m=here?Math.min(...st.map(s=>dist(here[0],here[1],s.lat,s.lon))):null; return p; }).filter(Boolean):[];
  const near=ix&&here?nearPlaces(ix,here).filter(p=>!saved.some(q=>placeKey(q)===placeKey(p))):[];
  searchPlaces=saved.concat(near); homeAt=here;
  const ls=lines.filter(x=>String(x.ref)!==String(REF));   // the line on the map is in the list below, its star filled
  sv.innerHTML=(ls.length||saved.length)?`<h3>Saved</h3>`+ls.map(savedLineHtml).join("")+saved.map((p,i)=>stopPlaceHtml(p,i)).join(""):"";
  so.innerHTML=!ix?"":here?(near.length?`<h3>Near you</h3>`+near.map((p,i)=>stopPlaceHtml(p,saved.length+i)).join(""):`<div class="mut nr">No bus stop within ${NEAR_M/1000} km of you.</div>`)
    :(typeof meStart==="function"&&window.isSecureContext&&navigator.geolocation?`<button class="chip go nearOn" type="button">Show stops near me</button>`:"");
  for(const x of sv.querySelectorAll(".sv[data-nx]")) fillSavedLine(x);
  sv.querySelectorAll(".nxs").forEach((x,i)=>fillSoonest(x,saved[i]));
  const first=so.querySelector(".sgh"); if(first){ openPlace(first); first.dataset.auto="1"; }   // the nearest stop opens with its departures
}
function savedLineHtml(x){
  return `<div class="l1 svl"><button class="dopt lrow sv" data-ref="${esc(x.ref)}" data-line="${esc(x.line)}" data-stop="${esc(x.stop)}" data-nx="${esc(x.stop)}">`+
    `<b class="ln">${esc(x.line)}</b><span class="lt">${routeHtml(x.from,x.to)}<span class="mut nt">★ saved</span></span></button></div>`; }
async function fillSavedLine(btn){ const nt=btn.querySelector(".nt"), {line,ref,stop}=btn.dataset; if(!stop) return;
  try{ const s=SEARCH_STOPS&&SEARCH_STOPS.byCode.get(String(stop)), ts=await nextAtStop(line,ref,stop);
    nt.textContent=`★ ${s?shortName(s.name):"stop "+stop} · `+(ts&&ts.length?ts.map(hm).join(", "):"no more today"); }catch(_){} }
async function fillSoonest(el,p){ if(!p||!SEARCH_STOPS) return;   // a saved stop's next 3 departures, any line
  const rs=p.stops.flatMap(s=>s.ks.map(k=>({r:SEARCH_STOPS.routes[k],code:s.code}))).slice(0,12);
  const all=await Promise.all(rs.map(({r,code})=>nextAtStop(r.num,r.ref,code,1).then(ts=>(ts||[]).map(t=>({t,num:r.num})),()=>[])));
  const seen=new Set(), out=[]; for(const x of all.flat().sort((a,b)=>a.t-b.t)) if(!seen.has(x.num)&&out.length<3){ seen.add(x.num); out.push(x); }
  el.textContent=out.length?"Next: "+out.map(x=>`${x.num} at ${hm(x.t)}`).join(" · "):"No more buses today"; }
// the line on the map, in the home view: a star saves it (this direction, from your stop)
function starCurrentLine(){ if(!homeOpen()) return;
  const row=[...$("lineOpts").querySelectorAll(".lrow")].find(r=>r.dataset.ref===String(REF)), g=row&&row.closest(".l1"); if(!g||g.querySelector(".star")) return;
  g.classList.add("hasstar"); g.insertAdjacentHTML("beforeend",`<button class="star" type="button" title="Save this line"></button>`); syncStar(g); }
function nearUpdate(){   // a new location fix: redo "near you" when it moved the user 150 m (or is the first)
  if(!homeOpen()||!SEARCH_STOPS||typeof ME==="undefined"||!ME) return;
  if(homeAt&&dist(homeAt[0],homeAt[1],ME.lat,ME.lon)<150) return;
  if($("pick").querySelector('.sgh[aria-expanded="true"]:not([data-auto])')) return;   // don't pull a stop the user opened out from under them
  renderHome(); }   // fetch both while the user types
async function runSearch(q){
  const my=++searchSeq, msg=$("searchMsg"), sugg=$("sugg"), lo=$("lineOpts"), so=$("stopOpts");
  q=q.trim(); if(!q){ pickOpts=null; sugg.innerHTML=""; so.innerHTML=""; msg.textContent=""; renderLineOpts(); $("recentWrap").style.display=""; renderRecent(); renderHome(); return; }
  $("recentWrap").style.display="none"; $("savedOpts").innerHTML=""; homeSeq++;
  const L=await lineList(); if(my!==searchSeq) return;
  const qn=q.replace(/\s+/g,""), isLine=L?L.set.has(qn):/^\d/.test(qn);   // no list (old deploy, offline): ask as before
  // suggestions: line numbers that start with what was typed
  const pre=L&&/^\d/.test(qn)?L.all.filter(n=>n.startsWith(qn)&&n!==qn).sort(lineSort).slice(0,8):[];
  sugg.innerHTML=pre.map(n=>`<button class="chip sug" type="button" data-q="${esc(n)}">${esc(n)}</button>`).join("");
  // lines
  pickOpts=[]; lo.innerHTML=""; msg.textContent="";
  const lines=isLine?(async()=>{ lo.innerHTML=`<div class="mut">Searching for line ${esc(qn)}…</div>`;
    try{ const {options,d}=await routesNear(qn); if(my!==searchSeq) return;
      if(!options.length){ lo.innerHTML=`<div class="mut">No line ${esc(qn)} in the timetable</div>`; return; }
      await Promise.all([...new Set(options.map(r=>r.route_short_name))].map(n=>ttFile(n)));   // stops for distances (cached)
      if(my!==searchSeq) return;
      pickOpts=options; renderLineOpts();
      if(d!==todayIL()) lo.insertAdjacentHTML("afterbegin",`<div class="mut">No timetable for ${esc(qn)} today yet · directions as of ${esc(d)}</div>`);
    }catch(e){ if(my===searchSeq){ lo.innerHTML=""; toast("Search failed"); } } })():null;
  // stops: names (2+ letters) or a sign code
  const wantStops=/^\d+$/.test(qn)?qn.length>=2:normText(q).length>=2;
  if(wantStops){
    if(!SEARCH_STOPS) so.innerHTML=`<div class="mut">Loading stops…</div>`;
    const ix=SEARCH_STOPS||await stopIndex(); if(my!==searchSeq) return;
    if(ix){ SEARCH_STOPS=ix; searchPlaces=findStops(ix,q,searchHere());
      so.innerHTML=searchPlaces.length?`<h3>Stops</h3>`+searchPlaces.map(stopPlaceHtml).join(""):"";
      if(searchPlaces.length===1&&/^\d+$/.test(qn)&&!isLine) openPlace(so.querySelector(".sgh")); }
    else so.innerHTML="";
  }else so.innerHTML="";
  await lines; if(my!==searchSeq) return;
  if(!isLine&&!searchPlaces.length) msg.textContent=/^\d+$/.test(qn)?`No line ${qn} in the timetable`:SEARCH_STOPS?`Nothing found for “${q}”`:"";
}
function openPlace(btn){ const p=searchPlaces[+btn.dataset.place], box=btn.nextElementSibling; if(!p) return;
  const open=box.hidden; box.hidden=!open; btn.setAttribute("aria-expanded",String(open));
  if(open&&!box.dataset.done){ box.dataset.done="1";
    const sv=isSavedStop(p);
    box.innerHTML=`<div class="sgt"><h3>Lines here</h3><button class="chip svs" type="button" data-sv="${btn.dataset.place}" aria-pressed="${sv}">${sv?"★ Saved":"☆ Save"}</button>`+
      `<button class="chip go" type="button" data-go="${btn.dataset.place}">Trips to here</button></div><div class="trips" hidden></div>`+stopLinesHtml(p); fillNext(box); } }
// the panel ends where the keyboard starts (iOS keeps the layout viewport and overlays the keyboard), so every result can scroll into view
(function(){ const vv=window.visualViewport, pk=$("pick"); if(!vv) return;
  const fit=()=>{ if(pk.hidden) return; const top=pk.getBoundingClientRect().top;
    pk.style.maxHeight=Math.max(120,Math.floor(vv.offsetTop+vv.height-top-6))+"px"; };
  vv.addEventListener("resize",fit); vv.addEventListener("scroll",fit);
  new MutationObserver(fit).observe(pk,{attributes:true,attributeFilter:["hidden"]}); })();
(function(){
  const inp=$("lineIn");
  inp.addEventListener("input",()=>{ clearTimeout(searchT); const v=inp.value; searchT=setTimeout(()=>runSearch(v),180); });
  $("lineForm").addEventListener("submit",e=>{ e.preventDefault(); clearTimeout(searchT); inp.blur(); runSearch(inp.value); });
  $("sugg").addEventListener("click",e=>{ const b=e.target.closest(".sug"); if(!b) return; inp.value=b.dataset.q; clearTimeout(searchT); runSearch(b.dataset.q); });
  $("pick").addEventListener("click",e=>{
    const h=e.target.closest(".sgh"); if(h){ delete h.dataset.auto; openPlace(h); return; }
    const on=e.target.closest(".nearOn"); if(on){ on.disabled=true; on.textContent="Finding you…"; meStart(false);
      setTimeout(()=>{ if(typeof ME==="undefined"||!ME) nearFail(); },20000); return; }   // no answer to the location prompt: the button comes back
    const g=e.target.closest(".go"); if(g){ showTrips(g); return; }
    const sv=e.target.closest(".svs"); if(sv){ const p=searchPlaces[+sv.dataset.sv]; if(!p) return; const v=toggleSavedStop(p);
      sv.setAttribute("aria-pressed",String(v)); sv.textContent=v?"★ Saved":"☆ Save"; toast(v?"Stop saved":"Stop removed"); return; }
    const st=e.target.closest(".star"); if(st){ const row=st.parentElement.querySelector(":scope > .lrow:not([hidden])"); if(!row) return;
      const v=toggleSavedLine(row); syncStar(st.parentElement); toast(v?"Line saved":"Line removed"); return; }
    const sw=e.target.closest(".swap"); if(sw){ const rows=[...sw.parentElement.querySelectorAll(":scope > .lrow")], i=rows.findIndex(r=>!r.hidden);
      rows.forEach((r,k)=>r.hidden=k!==(i+1)%rows.length); syncStar(sw.parentElement); return; }
    const b=e.target.closest(".dopt[data-ref]"); if(b) switchTo(b.dataset.ref,b.dataset.line,b.dataset.stop,b.dataset.to); });
})();
