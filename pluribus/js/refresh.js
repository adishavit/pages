"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- refresh loop ----------
// Poll every minute only when it matters: a live bus is moving, or the next bus at my stop is due within 20 min.
function pollInterval(){
  const now=Date.now();
  const active=lastModel.some(b=>!b.stale);
  const p=myStop()?myStopPredictions(lastModel):[];
  const soon=p.length&&p[0].t-now<20*60000;
  // the slow poll saves Stride requests while this page produces the picture itself; the Worker's picture costs nothing
  // to re-read, and with no bus on the road a slow poll left a line empty for up to 3 min after a bus appeared
  const iv=(active||soon||!okCount||snapshotBase)?REFRESH_MS:IDLE_REFRESH_MS;
  if(iv!==pollInterval.last){log(`poll interval ${iv/1000}s (${active?"bus active":soon?"bus due soon":!okCount?"first load":"quiet"})`);pollInterval.last=iv;}
  return iv;
}
function schedule(ms){clearTimeout(timer);nextAt=Date.now()+ms;if(!document.hidden)timer=setTimeout(refresh,ms);}
// The live feed answers per stop and only for buses approaching it: at most one stop per refresh. The answers of the
// last few minutes are kept, so every new snapshot (which replaces the positions) gets them back.
const stationFallback=new Map();
async function supplementSnapshotLive(){
  const g=DIR_GEN;
  for(const [k,x] of stationFallback) if(x.gen!==g||Date.now()-x.at>STALE_MIN*60000) stationFallback.delete(k);
  // the stop read longest ago among: my stop, the stop ahead of the selected bus, of the other buses (ties in that order),
  // unless it was read within the last minute
  const age=c=>Date.now()-(stationFallback.get(c)?.at??-Infinity);
  const ahead=liveAhead(), code=[...new Set([MY_STOP,...(ahead.length?ahead:liveSpread())].filter(Boolean))].reduce((x,c)=>x==null||age(c)>age(x)?c:x,null);
  if(code&&age(code)>=REFRESH_MS){
    const entry={gen:g,at:Date.now(),rows:null,arrivals:new Map()};
    entry.rows=await fetchLive(code,entry.arrivals);
    if(entry.rows) stationFallback.set(code,entry);
  }
  if(genStale(g)) return;
  for(const x of stationFallback.values()) supplementWith(x);
  liveState="ok";
}
function supplementWith(entry){
  merge(entry.rows.filter(row=>Date.now()-tms(row)<=STALE_MIN*60000));
  for(const [ref,visits] of entry.arrivals){
    if(!liveEta.has(ref)) liveEta.set(ref,new Map());
    const current=liveEta.get(ref);
    for(const [stop,visit] of visits)
      if(visit.seen>(current.get(stop)?.seen??0)) current.set(stop,{...visit,stopFallback:true});
  }
}
let refreshQueued=false;
async function refresh(){
  if(switching) return;
  if(inFlight){log("refresh skipped (running)");return;}
  refreshQueued=false;inFlight=true;clearTimeout(timer);nextAt=0;lastRun=Date.now(); const g=DIR_GEN; let soon=0;
  try{
    if(!REF||!stops.length) return;
    // the shared picture from the snapshot Worker; produced here only while the Worker can't answer (then asked again
    // after a minute)
    let snap=null;
    if(SNAP_URL&&Date.now()>=snapRetryAt){
      try{ snap=await readPollSnapshot(REF);
        if(genStale(g)) return;
        // the Worker is still reading Stride for this line (a line nobody had open: ~25 s for 484 on 3 Dec): show the
        // live feed's buses meanwhile (seconds old, under a second to read). Its buses usually follow within 1-3 s
        // (484 on 14 Dec: buses ready on the Worker 1.2 s after the road, shown 3.9 s later with a 3 s retry): ask
        // again after 1 s, slowing to 3 s.
        if(snap.stage==="route"){ drawSnapshotRoad(snap); refresh.routeN=(refresh.routeN||0)+1; soon=Math.min(3000,500+refresh.routeN*500); await supplementSnapshotLive(); return; }
        refresh.routeN=0;
        if(snap.stage==="stale"){   // the Worker is refreshing an older picture (Stride slow): ask again in 2 s
          if(!refresh.staleSince) refresh.staleSince=Date.now();
          if(Date.now()-refresh.staleSince<60000){ soon=2000; log("snapshot: refreshing ("+snap.id+")"); return; }
          throw Error("stale for over a minute"); }
        refresh.staleSince=0;
        // the full picture (traffic) follows the first stage within seconds to a minute: keep asking (3 s, slowing to
        // 10 s) for up to a minute of the same first stage, then the normal poll. While only the buses are there (the
        // traffic still on its way), ask every 2 s, slowing to 5 s, for up to 3 minutes: the old minute cut-off left a
        // slow traffic stage waiting up to a minute more (947 on 14 Dec: no traffic 35 s after opening).
        if(refresh.lastId!==snap.id){ refresh.lastId=snap.id; refresh.sameSince=Date.now(); refresh.sameN=0; } else refresh.sameN++;
        const waitingTraffic=snap.stage==="buses"&&Date.now()-refresh.sameSince<180000;
        const seen=!waitingTraffic&&Date.now()-refresh.sameSince>60000;
        applySnapshot(snap);
        // A newly generated snapshot can contain old GPS data (Stride minutes behind): add the live feed's positions
        if(Date.now()-(snap.newestObservation??0)>STALE_MIN*60000){
          render();
          await supplementSnapshotLive();
          if(genStale(g)) return;
        }
        detectPasses(); log(`shared snapshot ${snap.id} (${snap.stage||"full"})`);
        // traffic and predictions follow within seconds; an older picture (the Worker refreshing it) too
        // The server knows the next raw file deadline. A cached answer can
        // arrive while its replacement is being built. Retry briefly, then back off.
        if(Number.isFinite(snap.refreshAt)){
          const delay=snap.refreshAt-Date.now();
          soon=delay>0?Math.min(60000,Math.max(2000,delay+Math.random()*1200)):seen?30000:5000;
        }
        if(waitingTraffic) soon=Math.min(5000,2000+refresh.sameN*500);
        else if(!seen&&Date.now()-snap.asOf>60000) soon=Math.min(10000,3000+refresh.sameN*2000);
      }catch(e){ if(genStale(g)||refreshQueued) return; snap=null; snapRetryAt=Date.now()+60000; log("snapshot Worker unavailable ("+e.message+"): producing here"); }
    }
    if(!snap){
      // producing here from now on: the Worker's congestion stays on screen until this page has read the traffic itself
      if(snapshotBase){ snapshotBase=""; sharedRoute=null; probeAt=0; probeRows=[]; }
      await produceStep(()=>{ if(!genStale(g)) render(); });
    }
    if(genStale(g)) return;
    okCount++; refreshErr="";
  }catch(e){failCount++;refreshErr=e.message;log("refresh failed: "+e.message);}
  finally{
    inFlight=false;
    if(genStale(g)){ if(!switching) refresh(); return; }
    // Keep the next deadline even while suspended. A failed paint must never stop polling.
    schedule(refreshQueued?0:soon||pollInterval());
    render();
  }
}
function adoptSetup(su,ref){   // the line's timetable from a snapshot (start-up, direction switch)
  if(!su||!su.stops||su.stops.length<2||String(su.route&&su.route.line_ref)!==String(ref)) return false;
  REF=+ref; route=su.route; routeOpts=su.routeOpts&&su.routeOpts.length?su.routeOpts:routeOpts; title=su.title; TWINS=su.twins||[]; ttDate=su.ttDate;
  stops=su.stops.map(x=>({...x})); rides=su.rides||[]; LINE_FAIL="";
  log(`line from the shared snapshot: ${stops.length} stops, ${rides.length} trips (timetable ${ttDate})`); return true; }
// The snapshot carries the line's timetable: draw the line from it at once (Stride's timetable can take a minute:
// 6-10 s per request on 2026-11-30); this page's own timetable lookup runs alongside and takes over when it answers.
async function bootFromSnapshot(){
  if(!SNAP_URL||!REF) return;
  const g=DIR_GEN;
  try{ const snap=await readSharedSnapshot("route snapshot (start)",REF);
    if(genStale(g)||String(snap.ref)!==String(REF)) return;
    const su=snap.setup;
    if(!rides.length&&adoptSetup(su,REF)){ setUrl(); renderLineOpts(); renderTitle(); }
    if(snap.stage==="stale"||snap.stage==="route"){ drawSnapshotRoad(snap); render(); if(!okCount&&!inFlight) refresh(); return; }
    if(inFlight && snapRetryAt>Date.now()){ drawSnapshotRoad(snap); return; }   // a local refresh already owns the live data
    applySnapshot(snap); detectPasses(); render(); if(typeof refitSheet==='function') requestAnimationFrame(refitSheet);
    if(!okCount&&!inFlight) refresh();
  }catch(e){ log("snapshot at start: "+e.message); }
}
if(document.fonts&&document.fonts.ready) document.fonts.ready.then(()=>{ labWc.clear(); if(lastModel) render(); });   // label widths were measured with the fallback font
setInterval(()=>{ // ticking clocks + countdown
  if(document.hidden) return;
  // Recover an overdue timer even if the browser missed the resume event.
  if(!inFlight&&nextAt&&Date.now()>nextAt+5000) resumePolling();
  renderFresh();
  $("ver").textContent=`${VERSION} · opened ${fmtAge((Date.now()-PAGE_LOADED)/1000)} ago · ok ${okCount}/fail ${failCount}${inFlight?" · fetching…":nextAt?` · next in ${Math.max(0,Math.round((nextAt-Date.now())/1000))}s`:""} · relay ${LIVE_BASE.replace(/^https?:\/\//,"")}`;
},1000);
setInterval(()=>{ if(!document.hidden){ const m=lastModel.length?buildModel():lastModel; renderHero(m); renderBoard(m); renderBusCard(m); if(!lensK) renderStrip(m);} },15000);
// iOS may suspend timers mid-request. Respect real elapsed time and serialize
// one catch-up poll behind any unfinished work so two writers never race.
function resumePolling(force=false){
  if(document.hidden||switching) return;
  const now=Date.now();
  for(const c of ACTIVE) if(c.deadline<=now) c.abort();
  const due=force||now-lastRun>=15000||now<lastRun;
  if(inFlight){ if(due) refreshQueued=true; return; }
  if(due||!nextAt||nextAt<=now) refresh();
  else schedule(nextAt-now);   // retain the short retry while waiting for congestion
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){clearTimeout(timer);log("hidden: paused");return;}
  log("visible"); checkVersion(); resumePolling();
});
window.addEventListener("pageshow",e=>{if(e.persisted) resumePolling();});
window.addEventListener("online",()=>{log("online");resumePolling(true);});
// the version, small and gray beside the panel's handle (visible in every panel state); amber "v1 → v2" when a newer
// one is published (checked at start, on return to the page and every 5 min): tap it to reload
const vtag=$("vtag"); vtag.textContent=VERSION;
vtag.addEventListener("pointerdown",e=>{ if(vtag.classList.contains("new")) e.stopPropagation(); });   // not a panel drag
function reloadURL(){
  const url=new URL(location.href);
  url.searchParams.set("v",vtag.dataset.v||Date.now().toString(36));
  return url.href;
}
function reloadPage(){ rememberMap(true); location.replace(reloadURL()); }
$("reloadPage").addEventListener("click",reloadPage);
vtag.addEventListener("click",e=>{ if(vtag.dataset.v){ e.stopPropagation(); reloadPage(); } });
async function checkVersion(){
  try{const r=await fetch("version.json?t="+Date.now(),{cache:"no-store"});if(!r.ok)return;const v=(await r.json()).version;
    if(v&&v!==VERSION){ vtag.dataset.v=v; vtag.textContent=`${VERSION} → ${v}`; vtag.classList.add("new");
      vtag.title=`New version ${v} available (you have ${VERSION}). Tap to reload.`; vtag.setAttribute("role","button"); }}
  catch(e){log("version check failed: "+e.message);}
}
setInterval(()=>{ if(!document.hidden) checkVersion(); },5*60000);

