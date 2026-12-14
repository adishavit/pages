// v234: the line is drawn from the snapshot's setup without waiting for Stride's timetable; "not published yet" is
// remembered for 10 min; the timetable cache lasts the day.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=require("../../tools/pluribus-page.js")()
  .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="https://snap.test/v1"');
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=19&ref=10804",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  // 1) Stride's timetable never answers; the snapshot does: stops, title and trips come from it
  run(`window.__refresh=refresh; render=()=>{}; refresh=()=>{}; window.calls=[];
    window.setup={ttDate:"2026-11-23",route:{line_ref:10804,route_short_name:"19",route_mkt:"15019",agency_name:"A"},routeOpts:[],twins:[],
      title:{num:"19",from:"A",to:"B"},stops:[0,1,2].map(i=>({seq:i+1,name:"S"+i,city:"ירושלים",lat:31.78+i*.01,lon:35.2,code:String(100+i),off:i*120})),
      rides:[{id:1,start_time:new Date(Date.now()+600000).toISOString()}]};
    getJSON=async(label)=>{ calls.push(label); if(label.startsWith("route snapshot")) return {schema:1,stage:"full",line:"19",ref:"10804",asOf:Date.now(),id:"s1",
      rows:[],arrivals:[],live:[],road:setup.stops.map(s=>[s.lat,s.lon]),probeState:"ok",probeInfo:"",liveState:"ok",profile:null,setup};
      return new Promise(()=>{}); };`);
  assert.equal(run("stops.length"),0);
  await run("bootFromSnapshot()");
  assert.equal(run("stops.length"),3);
  assert.equal(run("rides.length"),1);
  assert.equal(run("title.to"),"B");
  assert.equal(run("sharedRoute.id"),"s1");
  // a timetable already loaded is never replaced by the snapshot's
  run(`rides=[{id:9,start_time:new Date().toISOString()},{id:10,start_time:new Date().toISOString()}]; sharedRoute=null;`);
  await run("bootFromSnapshot()");
  assert.equal(run("rides.length"),2);

  // 1b) a stale snapshot (Worker refreshing, Stride slow): the line and road come from it; refresh asks again in 3 s
  run(`stops=[]; rides=[]; road=null; sharedRoute=null; window.produced=0; produceStep=async()=>{produced++;};
    getJSON=async(label)=>{ if(label.startsWith("route snapshot")) return {schema:1,stage:"stale",line:"19",ref:"10804",asOf:Date.now()-3600000,id:"old",
      rows:[],arrivals:[],live:[],road:setup.stops.map(s=>[s.lat,s.lon]),probeState:"ok",probeInfo:"",liveState:"ok",profile:null,setup};
      return new Promise(()=>{}); };`);
  await run("bootFromSnapshot()");
  assert.equal(run("stops.length"),3); assert.equal(run("road.length"),3); assert.equal(run("sharedRoute"),null);
  run("refresh=window.__refresh||refresh");
  run(`refresh=__refresh; inFlight=false; refresh.staleSince=0;`);
  await run("refresh()");
  assert.equal(run("produced"),0,"produced here although the Worker is refreshing");
  assert.ok(run("nextAt-Date.now()")<=3000);
  run("refresh.staleSince=Date.now()-61000; clearTimeout(timer)"); await run("refresh()");
  assert.equal(run("produced"),1,"stale for over a minute: produce here");
  run("clearTimeout(timer)");

  // 1c) the start-up read and the first refresh get the same first stage: the refresh still asks again in 3 s
  run(`clearTimeout(timer); inFlight=false; refresh.lastId=undefined; refresh.staleSince=0;
    getJSON=async(label)=>({schema:1,stage:"buses",line:"19",ref:"10804",asOf:Date.now(),id:"b-same",rows:[],arrivals:[],live:[],
      road:setup.stops.map(s=>[s.lat,s.lon]),probeState:"off",probeInfo:"",liveState:"ok",profile:null,setup});`);
  run("okCount=0; inFlight=false; switching=false; snapRetryAt=0; clearTimeout(timer)"); await run("bootFromSnapshot()"); await new Promise(r=>setTimeout(r,20));   // start-up triggers the first refresh
  assert.ok(run("refresh.lastId")==="b-same");
  assert.ok(run("nextAt-Date.now()")<=3000,"first stage seen at start-up: refresh stopped asking");
  run("clearTimeout(timer)"); await run("refresh()");
  const again=run("nextAt-Date.now()");
  assert.ok(again>2000&&again<=5000,"same first stage: keeps asking, a little slower ("+again+")");
  // v282: buses without traffic keep asking past the first minute (947 on 14 Dec: no traffic 35 s after opening, and
  // the old 1-minute cut-off left it waiting for the minute poll), then the normal poll after 3 minutes
  run("clearTimeout(timer); refresh.sameSince=Date.now()-61000"); await run("refresh()");
  assert.ok(run("nextAt-Date.now()")<=5000,"traffic still on its way after a minute: keeps asking");
  run("clearTimeout(timer); refresh.sameSince=Date.now()-181000"); await run("refresh()");
  assert.ok(run("nextAt-Date.now()")>10000,"first stage unchanged for 3 minutes: normal polling");
  run("clearTimeout(timer)");

  // A recently produced snapshot can still be missing the bus approaching the selected stop.
  run(`liveRetryAt=0; stationFallback.clear();   // earlier route-stage polls asked the live feed (unanswered here)
    MY_STOP="101"; window.liveReads=0; window.snapSeq=0; window.positionAge=13*60000;
    getJSON=async(label,url)=>{
      if(label.startsWith("route snapshot")) return {schema:1,stage:"full",line:"19",ref:"10804",asOf:Date.now(),id:"gps-"+ ++snapSeq,
        newestObservation:Date.now()-positionAge,rows:[],arrivals:[],live:[],road:setup.stops.map(s=>[s.lat,s.lon]),probeState:"off",probeInfo:"",liveState:"untried",profile:null,setup};
      if(label==="live-101"&&url.endsWith("/101")){
        liveReads++;
        const timestamp=new Date(Date.now()-10000).toISOString();
        return {timestamp,visits:{"101":[{line_id:10804,vehicle_ref:"incoming",timestamp,eta:new Date(Date.now()+60000).toISOString(),
          location:{lat:31.785,lon:35.2}}]}};
      }
      throw Error("unexpected request "+label);
    };`);
  await run("refresh()");
  assert.equal(run("liveReads"),1,"an old GPS observation triggers a read for the selected station");
  assert.equal(run("buildModel().some(b=>b.ref==='incoming'&&b.live&&rankedPrediction(b,myStop())?.src==='ETA')"),true);
  await run("refresh()");
  assert.equal(run("liveReads"),1,"reuse the operator result across successive snapshots");
  assert.equal(run("buildModel().some(b=>b.ref==='incoming'&&b.live&&rankedPrediction(b,myStop())?.src==='ETA')"),true);
  run("positionAge=60000; stationFallback.clear()");
  await run("refresh()");
  assert.equal(run("liveReads"),1,"fresh GPS data does not incur an extra request");
  run("clearTimeout(timer); MY_STOP=''");

  // 2) today's trips without times: asked once, then remembered for 10 min
  run(`localStorage.clear(); window.pages=0;
    getPages=async(label)=>{ pages++; return [{id:5,start_time:null}]; };
    getJSON=async()=>[];`);
  assert.equal(await run(`publishedRides("rides",77).then(r=>r.length)`),0);
  assert.equal(await run(`publishedRides("rides",77).then(r=>r.length)`),0);
  assert.equal(run("pages"),1,"asked Stride again about an unpublished day");

  // 3) timetable answers are kept for the day (not 20 min)
  assert.ok(run("TT_TTL")>=12*3600000);
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
