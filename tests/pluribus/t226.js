// v226: timetable published without times -> same weekday a week back; no caching of untimed trips;
// shared snapshot down -> the page polls Stride itself.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8")
  .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="https://snap.test/v1"');
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  // 1) today's trips without times; last week's timed
  run(`window.WEEK=dayIL(-7);
    getPages=async(label)=>label==="routes"?[{id:1,line_ref:19094}]:label==="routes-"+WEEK?[{id:2,line_ref:19094}]:
      label==="rides"?[{id:10,start_time:null}]:label==="rides-"+WEEK?[{id:20,start_time:"2026-01-01T06:00:00Z"}]:
      label==="stops"?[0,1].map(i=>({stop_sequence:i+1,gtfs_stop__code:100+i,gtfs_stop__lat:32+i*.01,gtfs_stop__lon:35,arrival_time:new Date(600000*i).toISOString()})):[];
    getJSON=async()=>[];`);
  assert.equal(await run("loadLine(19094)"),true);
  assert.equal(run("ttDate"),run("WEEK"));
  assert.equal(run("rides[0].start_time"),"2026-01-08T06:00:00.000Z");
  run("clearTimeout(lineRetryT)");
  // 2) untimed trips are not cached
  run(`localStorage.clear(); ttPut("x/gtfs_rides/list?a",[{id:1,start_time:null}]); ttPut("x/gtfs_rides/list?b",[{id:1,start_time:"2026-01-01T06:00:00Z"}]);`);
  assert.equal(run(`localStorage.getItem("tt:x/gtfs_rides/list?a")`),null);
  assert.ok(run(`localStorage.getItem("tt:x/gtfs_rides/list?b")`));
  // 3) snapshot 503 -> standalone polling, road/traffic loaded
  run(`window.__realLoadRoad=loadRoad; useBuiltin(); window.calls=[]; render=()=>{};
    loadRoad=async()=>{calls.push("road")}; loadStopZones=()=>calls.push("zones"); fetchProbes=()=>calls.push("probes");
    getJSON=async(label)=>{ calls.push(label); if(label==="route snapshot") throw Error("route snapshot: HTTP 503"); return []; };
    strideGet=async l=>{calls.push(l); return [];}; window.fetchStride=async()=>{calls.push("stride-30m"); return [];}; fetchLive=async()=>null;`);
  await run("refresh()"); await new Promise(r=>setTimeout(r,50));
  assert.equal(run("snapshotBase"),"");
  const calls=run("calls");
  for(const c of ["route snapshot","road","stride-30m","zones","probes"]) assert.ok(calls.includes(c),c);
  assert.equal(run("okCount"),1);
  run("clearTimeout(timer)");
  // 4) snapshot mode: the quick road is drawn at once from the cache, the snapshot's road is never replaced
  run(`snapshotBase=SNAP_URL; sharedRoute=null; road=null; loadRoad=window.__realLoadRoad; drawStops=()=>{};
    store("road2:"+REF+":"+stops.map(s=>s.code).join(","),JSON.stringify([[32,35],[32.01,35.01]]));`);
  await run("loadRoad()");
  assert.equal(run("road.length"),2);
  run(`road=[[1,1],[2,2],[3,3]]; loadRoad.forKey=""; sharedRoute={ref:String(REF)};`);
  await run("loadRoad()");
  assert.equal(run("road.length"),3);
  // 5) first read: buses from Stride at once; the snapshot is adopted when it arrives
  run(`snapshotBase=SNAP_URL; snapRetryAt=0; sharedRoute=null; window.calls=[];
    getJSON=async(label)=>{ calls.push(label); if(label!=="route snapshot") return [];
      await new Promise(r=>setTimeout(r,30));
      return {schema:1,line:String(LINE),ref:String(REF),asOf:Date.now(),id:"snap-1",rows:[],arrivals:[],live:[],road:[[32,35],[32.01,35.01]]}; };`);
  await run("refresh()");
  assert.ok(run("calls").includes("stride-30m"));   // did not wait for the snapshot
  assert.equal(run("sharedRoute"),null);
  await new Promise(r=>setTimeout(r,80));
  assert.equal(run("sharedRoute&&sharedRoute.id"),"snap-1");
  assert.equal(run("snapshotBase"),run("SNAP_URL"));
  run("clearTimeout(timer)");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
