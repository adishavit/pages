// Build-time template. build.js inserts the browser's shared route declarations.
const {createTrafficStore}=require("./traffic");
// kv: optional {get(key,now),put(key,value,expires)} (the Durable Object's SQLite): what the page keeps in localStorage
// (timetable, road, traced road, last congestion picture) survives the Worker's eviction too.
function createModel(LINE,ref,upstream=fetch,traffic=createTrafficStore(upstream),kv=null,raw=null){
  let REF=Number(ref), lastModel=[], tomorrow=null;
  const sharedRoute=null, snapshotBase="", MY_STOP="", SEL_BUS=null;
  const DIR_GEN=0, switching=false, genStale=()=>false;
  const noop=()=>{}, log=noop, render=noop, renderTitle=noop, renderLineOpts=noop;
  const step=noop, scheduleLineRetry=noop, refresh=noop, restoreSavedProf=()=>false;
  const drawStops=()=>layoutRoute();
  const memory=new Map(), KEEP_MS=86400000, kvKey=k=>"kv/"+LINE+"/"+ref+"/"+k;
  const store=(k,v,ttl=KEEP_MS)=>{ memory.set(k,v); try{ kv?.put(kvKey(k),v,Date.now()+ttl); }catch(_){} return true; };
  const load=k=>{ if(memory.has(k)) return memory.get(k); let v=null; try{ v=kv?.get(kvKey(k),Date.now())??null; }catch(_){}
    if(v!=null) memory.set(k,v); return v; };
  const ttClear=noop;
  const acc={}, predLog=new Map(), passed=new Set(), accKey=()=>"accuracy";
  let positionReads=0;
  async function getJSON(label,url,timeout=30000,wantArray=true,headers={}){
    if(url.includes("/siri_vehicle_locations/list?") && url.includes("siri_routes__line_ref=")) positionReads++;
    const tt=TT_RE.test(url);
    if(tt){ const cached=ttGet(url); if(cached) return cached; }
    const response=await upstream(url,{headers,signal:AbortSignal.timeout(timeout)});
    if(!response.ok) throw Error(label+": HTTP "+response.status);
    const data=await response.json();
    if(wantArray && !Array.isArray(data)) throw Error(label+": invalid response");
    if(tt) ttPut(url,data);
    return data;
  }
  // @insert-route-model
  // Positions from the raw minute feed (rawfeed.js: ~1 min old) instead of Stride's (10-13 min old on weekdays); Stride
  // when the feed is not usable, and once in the background for a line's first half hour of trail.
  const strideFetch=fetchStride; let rawSince=0, trailP=null, rawDeadline=0;
  fetchStride=async function(){
    const rows=raw&&await raw.rows(lineRefs(),rawSince).catch(()=>null);
    rawDeadline=raw?.nextRead?.()||0;
    if(!rows) return strideFetch();
    rawSince=Date.now()-120000;   // include late files after a publication retry; merge deduplicates by report id
    if(!strideNewestMs&&!trailP) trailP=strideFetch().then(t=>{ merge(t); log(`trail: ${t.length} rows`); }).catch(e=>{ trailP=null; log("trail: "+e.message); });
    return rows;
  };
  const LIVE_BASE=RELAY_DEFAULT;
  // the shared traffic store: overlapping routes reuse each other's area reads
  let trafficTiming=null;
  const readTraffic=(secs,window)=>traffic.collect(String(REF),secs.map(({box:[south,north,west,east]})=>[south,west,north,east]),window)
    .then(r=>{ trafficTiming=r.timing; return r; });
  let serviceDay, recheckAt=0;
  // read(onStage): one step of the page's own producer. onStage gets each usable snapshot: "buses" first, then "full".
  return {async read(onStage=()=>{}){
    positionReads=0; trafficTiming=null;
    const began=Date.now(), stageMs={};
    let positions=null, firstRoad=null, twins=null;
    if(todayIL()!==serviceDay && Date.now()>=recheckAt){
      // the positions need only the line id: read them while the timetable loads (the road follows in the step)
      if(!vehicles.size){ positions=fetchStride(); positions.catch(()=>{}); }
      if(!await loadLine()) throw Error("Could not load route timetable: "+LINE_FAIL);
      if(loadRoad.forKey&&!loadRoad.forKey.endsWith(stops.map(s=>s.code).join(","))) road=null;
      layoutRoute();
      if(!serviceDay) firstRoad=loadRoad().catch(e=>log("road: "+e.message));
      twins=loadTwins();
      serviceDay=ttDate;
      recheckAt=serviceDay===todayIL()?0:Date.now()+120000;
    }
    const cutoff=Date.now()-3*3600000;
    for(const [key,entries] of predLog) if(!entries.length || entries.at(-1).at<cutoff) predLog.delete(key);
    for(const key of passed) if(Number(key.split("|").pop())<Math.round(cutoff/1800000)) passed.delete(key);
    let snapshot=null;
    const refresh=(async()=>{
      await twins;
      // timing of this refresh in the snapshot (ms from its start to each stage, and the congestion reads)
      await produceStep(stage=>{ if(stage==="rows") return; stageMs[stage]=Date.now()-began; snapshot=snapshotOf(stage);
        if(rawDeadline)snapshot.refreshAt=rawDeadline;
        snapshot.timing={...stageMs,traffic:trafficTiming}; onStage(snapshot); },positions);
    })();
    if(firstRoad){
      // A cold route may have a street shape and timetable well before either live feed.
      // Give an immediately available bus stage priority over a geometry-only response.
      let timer;
      try{
        await Promise.race([refresh,Promise.all([firstRoad,new Promise(r=>{timer=setTimeout(r,750);})])]);
        if(!snapshot && road && road.length>1) onStage(snapshotOf("route"));
      }finally{ clearTimeout(timer); }
    }
    await refresh;
    console.log(JSON.stringify({line:LINE,ref,id:snapshot.id,stage:snapshot.stage,positionReads,newestObservation:snapshot.newestObservation}));
    return snapshot;
  },shadowInputs(at){
    return lastModel.filter(b=>!b.stale&&b.start&&b.fx.length&&at-tms(b.r)<300000)
      .map(b=>({key:b.ref+"/"+b.start,classic:b.estAlong,
        fixes:b.fx.filter(f=>f._sn&&(!f.siri_ride__scheduled_start_time||Date.parse(f.siri_ride__scheduled_start_time)===b.start))
          .map(f=>({t:tms(f),a:f._sn.along,off:f._sn.d})),
        input:()=>trackingInput(b,at)}));
  },close(){memory.clear();}};
}
createModel.version=MODEL_VERSION;   // build.js: fingerprint of the model code (a stored snapshot of other code is refreshed at once)
module.exports={createModel};
