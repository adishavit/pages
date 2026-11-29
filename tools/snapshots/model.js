// Run the same timetable, map matching, traffic and prediction functions as the page.
// Only a trusted, locally installed copy of the app is loaded. No external scripts run.
const {JSDOM}=require("jsdom");
const {createTrafficStore}=require("./traffic");
const fs=require("node:fs");
const path=require("node:path");
const app=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
const boot=app.lastIndexOf("// ---------- start ----------");
if(boot<0) throw Error("Missing Pluribus startup marker");
const html=app.slice(0,boot).replace(/(<meta name="pluribus-snapshots" content=")[^"]*/,'$1')+`
render=renderTitle=renderLineOpts=refresh=scheduleLineRetry=()=>{};
drawStops=layoutRoute;
MY_STOP="";
window.prepare=async()=>{
  if(!await loadLine()) throw Error("Could not load route timetable");
  await loadTwins(); layoutRoute(); await loadRoad(); await loadStopZones();
};
window.collect=async()=>{
  const now=Date.now();
  const positions=strideNewestMs?fetchStride():strideGet("initial history",now-HISTORY_MIN*60000,now);
  const [positionResult,liveResult]=await Promise.allSettled([positions,fetchLive()]);
  if(positionResult.status==="rejected") throw positionResult.reason;
  const rows=positionResult.value, live=liveResult.status==="fulfilled" ? liveResult.value : null;
  merge(rows); if(live) merge(live);
  if(!probeAt || probeWindow(now).from!==probeWindow(probeAt).from){
    const observations=await window.readTraffic(sections.map(({box:[south,north,west,east]})=>[south,west,north,east]),probeWindow(now));
    probeAt=now; probeRows=observations.rows;
    probeInfo=probeRows.length+" positions · "+observations.areas+" traffic areas · "+observations.failed+" failed";
  }
  buildProfile(); probeState=haveTraffic()?"ok":"no data";
  detectPasses();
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
};
</script></body></html>`;
function createModel(line,ref,upstream=fetch,traffic=createTrafficStore(upstream)){
  let positionReads=0;
  const dom=new JSDOM(html,{url:"https://videocortex.io/pages/pluribus/?"+new URLSearchParams({line,ref}),
    runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
      w.readTraffic=(boxes,window)=>traffic.collect(ref,boxes,window);
      w.setInterval=()=>0; // The service refreshes on demand.
      w.fetch=(url,opts)=>{
        if(String(url).includes("/siri_vehicle_locations/list?") && String(url).includes("siri_routes__line_ref=")) positionReads++;
        return upstream(url,opts);
      };
    }});
  let serviceDay;
  return {async read(){
    positionReads=0;
    const today=dom.window.eval("todayIL()");
    if(today!==serviceDay){await dom.window.prepare();serviceDay=today;}
    const snapshot=await dom.window.collect();
    console.log(JSON.stringify({line,ref,id:snapshot.id,positionReads,newestObservation:snapshot.newestObservation}));
    return snapshot;
  },close(){dom.window.close();}};
}
module.exports={createModel};
