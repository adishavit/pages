// Build-time template. build.js inserts the browser's shared route declarations.
const {createTrafficStore}=require("./traffic");
function createModel(LINE,ref,upstream=fetch,traffic=createTrafficStore(upstream)){
  let REF=Number(ref), lastModel=[], tomorrow=null;
  const sharedRoute=null, snapshotBase="", MY_STOP="", SEL_BUS=null;
  const DIR_GEN=0, switching=false, genStale=()=>false;
  const noop=()=>{}, log=noop, render=noop, renderTitle=noop, renderLineOpts=noop;
  const step=noop, scheduleLineRetry=noop, refresh=noop, restoreSavedProf=()=>false;
  const drawStops=()=>layoutRoute();
  const memory=new Map(), store=(k,v)=>memory.set(k,v),load=k=>memory.get(k);
  const acc={}, predLog=new Map(), passed=new Set(), accKey=()=>"accuracy";
  let positionReads=0;
  async function getJSON(label,url,timeout=30000,wantArray=true,headers={}){
    if(url.includes("/siri_vehicle_locations/list?") && url.includes("siri_routes__line_ref=")) positionReads++;
    const response=await upstream(url,{headers,signal:AbortSignal.timeout(timeout)});
    if(!response.ok) throw Error(label+": HTTP "+response.status);
    const data=await response.json();
    if(wantArray && !Array.isArray(data)) throw Error(label+": invalid response");
    return data;
  }
  // @insert-route-model
  const LIVE_BASE=RELAY_DEFAULT;
  async function collect(){
  const now=Date.now();
  const positions=strideNewestMs?fetchStride():strideGet("initial history",now-HISTORY_MIN*60000,now);
  const [positionResult,liveResult]=await Promise.allSettled([positions,fetchLive()]);
  if(positionResult.status==="rejected") throw positionResult.reason;
  const rows=positionResult.value, live=liveResult.status==="fulfilled" ? liveResult.value : null;
  merge(rows); if(live) merge(live);
  if(!probeAt || probeWindow(now).from!==probeWindow(probeAt).from){
    const observations=await traffic.collect(String(REF),sections.map(({box:[south,north,west,east]})=>[south,west,north,east]),probeWindow(now));
    probeAt=now; probeRows=observations.rows;
    probeInfo=probeRows.length+" positions · "+observations.areas+" traffic areas · "+observations.failed+" failed";
  }
  buildProfile(); probeState=haveTraffic()?"ok":"no data";
  detectPasses();
  const cutoff=now-3*3600000;
  for(const [key,entries] of predLog) if(!entries.length || entries.at(-1).at<cutoff) predLog.delete(key);
  for(const key of passed) if(Number(key.split("|").pop())<Math.round(cutoff/1800000)) passed.delete(key);
  const model=buildModel();
  recordPredictions(model);
  lastModel=model;
  const asOf=Date.now();
  const arrivals=model.filter(b=>!b.stale).map(b=>[b.ref,stops.filter(s=>s.along>b.along)
    .map(s=>[s.code,rankedPrediction(b,s)]).filter(([,prediction])=>prediction)]);
  const history=[...vehicles.values()].flatMap(m=>[...m.values()]).filter(r=>tms(r)>=asOf-HISTORY_MIN*60000);
  return {schema:1,line:String(LINE),ref:String(REF),id:VERSION+"/"+REF+"/"+asOf,asOf,
    newestObservation:history.reduce((t,r)=>Math.max(t,tms(r)),0)||null,
    road:routePts,profile:prof && {...prof,pace:[...prof.pace],conf:[...prof.conf],plan:[...prof.plan],nv:[...prof.nv],mt:[...prof.mt]},
    probeState,probeInfo,rows:history.map(({_sn,...row})=>row),arrivals,
    live:[...liveEta].map(([bus,m])=>[bus,[...m]]),liveState};
  }
  let serviceDay, recheckAt=0;
  return {async read(){
    positionReads=0;
    if(todayIL()!==serviceDay && Date.now()>=recheckAt){
      if(!await loadLine()) throw Error("Could not load route timetable: "+LINE_FAIL);
      await loadTwins(); layoutRoute(); await loadRoad(true); await loadStopZones();
      serviceDay=ttDate;
      recheckAt=serviceDay===todayIL()?0:Date.now()+120000;
    }
    const snapshot=await collect();
    console.log(JSON.stringify({line:LINE,ref,id:snapshot.id,positionReads,newestObservation:snapshot.newestObservation}));
    return snapshot;
  },close(){memory.clear();}};
}
module.exports={createModel};
