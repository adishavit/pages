// v226: timetable published without times -> same weekday a week back; no caching of untimed trips;
// Worker down -> the page runs the same producer; Worker up -> the page only shows its snapshots.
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
  // 3) Worker down -> this page produces the picture itself (same producer), asks the Worker again after a minute
  run(`window.__realLoadRoad=loadRoad; useBuiltin(); layoutRoute(); probeState="off"; probeAt=0; window.calls=[]; render=()=>{};
    loadRoad=async()=>{calls.push("road")}; loadStopZones=async()=>calls.push("zones"); loadTracedRoad=async()=>calls.push("trace");
    window.snapReply=()=>{ throw Error("route snapshot: HTTP 503"); };
    getJSON=async(label)=>{ calls.push(label); if(label==="route snapshot") return snapReply(); return []; };
    fetchStride=async()=>{calls.push("stride-30m"); return [];}; fetchLive=async()=>null; strideGet=async l=>{calls.push(l); return [];};
    readTraffic=async()=>{calls.push("traffic"); return {rows:[],failed:0,areas:1};};`);
  await run("refresh()"); await new Promise(r=>setTimeout(r,30));
  let calls=run("calls");
  for(const c of ["route snapshot","stride-30m","zones","trace","stride-history","traffic"]) assert.ok(calls.includes(c),c);
  assert.equal(run("snapshotBase"),"");
  assert.ok(run("snapRetryAt-Date.now()")>50000);
  assert.equal(run("okCount"),1);
  run("calls.length=0; clearTimeout(timer)"); await run("refresh()");
  calls=run("calls");
  assert.ok(!calls.includes("route snapshot"),"asked the Worker again within a minute");
  assert.ok(calls.includes("stride-30m"));
  assert.ok(!calls.includes("zones")&&!calls.includes("trace")&&!calls.includes("stride-history"),"background work repeated: "+calls);
  run("clearTimeout(timer)");

  // 4) Worker answers: its picture is shown; the page fetches nothing itself; stage "buses" -> asked again in 3 s
  run(`snapRetryAt=0; calls.length=0; window.snap=(stage,id)=>({schema:1,stage,line:String(LINE),ref:String(REF),asOf:Date.now(),id,
      rows:[],arrivals:[],live:[],road:[[32,35],[32.01,35.01],[32.02,35.02]],probeState:"ok",probeInfo:"",liveState:"ok",
      profile:{C:100,n:3,pace:[.1,.1,.1],conf:[1,1,1],plan:[.1,.1,.1],nv:[3,3,3],mt:[Date.now(),Date.now(),Date.now()],tRef:Date.now(),obs:9,veh:3,dwellPairs:0}});
    snapReply=()=>snap("buses","s-1");`);
  await run("refresh()");
  calls=run("calls");
  assert.equal(JSON.stringify(calls),JSON.stringify(["route snapshot"]));
  assert.equal(run("sharedRoute.id"),"s-1");
  assert.equal(run("snapshotBase"),run("SNAP_URL"));
  assert.ok(run("nextAt-Date.now()")<=3000,"stage buses: next read soon");
  run(`clearTimeout(timer); snapReply=()=>snap("full","s-2")`); await run("refresh()");
  assert.equal(run("sharedRoute.id"),"s-2");
  assert.ok(run("nextAt-Date.now()")>3000,"full picture: normal polling");
  run(`clearTimeout(timer); sharedRoute=null; snapReply=()=>({...snap("full","s-old"),asOf:Date.now()-90000})`); await run("refresh()");
  assert.equal(run("sharedRoute.id"),"s-old");
  assert.ok(run("nextAt-Date.now()")<=3000,"older picture (Worker refreshing it): next read soon");
  run(`clearTimeout(timer); snapReply=()=>snap("full","s-2b")`); await run("refresh()");
  // its road and congestion are kept for an instant start next time
  assert.equal(JSON.parse(run(`load(tracedKey())`)).p.length,3);
  run("prof=null"); assert.equal(run("restoreSavedProf()"),true);
  run("clearTimeout(timer)");

  // 5) Worker fails later: back to producing here, without the Worker's road/predictions
  run(`snapReply=()=>{ throw Error("route snapshot: timed out"); }; calls.length=0;`);
  await run("refresh()");
  assert.equal(run("snapshotBase"),""); assert.equal(run("sharedRoute"),null);
  assert.ok(run("calls").includes("stride-30m"));
  assert.ok(run("calls").includes("traffic"),"falling back must read traffic at once, not rebuild congestion from nothing");
  run("clearTimeout(timer)");

  // 6) the quick road: a traced road kept earlier is used at once, without fetching
  run(`loadRoad=__realLoadRoad; road=null; loadRoad.forKey=""; loadTracedRoad.done=""; drawStops=()=>{}; calls.length=0;
    store("road2:"+REF+":"+stops.map(s=>s.code).join(","),JSON.stringify([[32,35],[32.01,35.01]]));
    store(tracedKey(),JSON.stringify({t:Date.now(),p:[[1,1],[2,2],[3,3],[4,4]],cov:3}));`);
  await run("loadRoad()");
  assert.equal(run("road.length"),4);
  assert.equal(run("calls.length"),0);
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
