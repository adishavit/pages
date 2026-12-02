// Run the real timetable, pagination, prediction and refresh functions with controlled feeds.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const html = fs.readFileSync(path.join(__dirname, "../../pluribus/index.html"), "utf8");
const dom = new JSDOM(html.slice(0, html.indexOf("// ---------- start ----------")) + "</script>", {
  url: "https://example.org/?line=484&ref=19094", runScripts: "dangerously", pretendToBeVisual: true
});
const w = dom.window;
const run = code => w.eval(code);
async function check() {
  const offsets = [];
  w.page = async (_, url) => {
    const offset = Number(new URL(url).searchParams.get("offset"));
    offsets.push(offset);
    return [{id:1},{id:2},{id:3}].slice(offset,offset+2);
  };
  run("getJSON=window.page");
  assert.equal((await run('getPages("positions","https://example.org/?limit=2")')).length, 3);
  assert.deepEqual(offsets, [0,2]);

  run('getPages=async(label,url)=>{ if(!/^routes(-[0-9-]+)?$/.test(label)) throw Error("unexpected lookup"); return []; }; useBuiltin();');
  assert.equal(await run("loadLine()"), false);
  assert.equal(run("rides.length"), 0);
  assert.match(run("LINE_FAIL"), /today/);
  const boarding = run("stops[0].code");
  run('getPages=async(label)=>label==="routes"?[{id:2,line_ref:19095}]:label==="rides"?[{id:4,start_time:new Date().toISOString()}]:[];');
  assert.equal(await run("loadLine(19095)"), false);
  assert.equal(run("REF"),19094);
  assert.equal(run("stops[0].code"),boarding);

  // Observed 484 return-direction feed: summaries missing times, stop rows timed.
  run(`getPages=async label=>label==="routes"?[{id:2,line_ref:19095}]:
    label==="rides"?[{id:10,start_time:null},{id:11,start_time:null}]:
    label==="rides origins"?[10,11].map(id=>({gtfs_ride_id:id,stop_sequence:1,departure_time:new Date(1800000000000+(id-10)*3600000).toISOString()})):
    label==="stops"?[0,1].map(i=>({stop_sequence:i+1,gtfs_stop__code:2454+i,
      gtfs_stop__lat:32+i*.01,gtfs_stop__lon:35,arrival_time:new Date(100000*i).toISOString()})):[];
    getJSON=async(_,url)=>{
      const id=new URL(url).searchParams.get("gtfs_ride_ids");
      if(!["10","11"].includes(id)) throw Error("one ride ID required");
      return [{gtfs_ride_id:+id,gtfs_stop_id:5,stop_sequence:1,departure_time:new Date(1800000000000+(+id-10)*3600000).toISOString()}];
    };`);
  assert.equal(await run("loadLine(19095)"),true);
  assert.equal(run("REF"),19095);
  assert.equal(run("rides.length"),2);
  assert.equal(run("Date.parse(rides[1].start_time)"),1800003600000);

  // Force the overnight gap regardless of the runner's local clock.
  run(`window.RealDate=Date;
    window.Date=class extends RealDate {
      constructor(...args){super(...(args.length?args:["2026-11-29T22:10:00Z"]));}
      static now(){return RealDate.parse("2026-11-29T22:10:00Z");}
    };
    window.routeFeed=getPages;
    getPages=(label,url)=>label==="routes"?[]:routeFeed(/^routes-/.test(label)?"routes":label,url);   // today: none yet; yesterday: the line`);
  assert.equal(await run("loadLine(19095)"),true);
  assert.equal(run("ttDate"),"2026-11-29");
  assert.equal(run("Date.parse(rides[1].start_time)"),1800003600000);
  run("window.Date=RealDate; clearTimeout(lineRetryT);");
  
  // Line 480: a parked fix five minutes before departure and only 66 seconds of trip history.
  run(`stops=[{along:0,off:0},{along:6000,off:360}];
    window.fix=(seconds,along)=>({recorded_at_time:new Date(seconds*1000).toISOString(),_sn:{along}});
    window.startupFixes=[fix(700,0),fix(1020,970),fix(1086,1109)];`);
  assert.equal(run("recentTripSpeed(startupFixes,1000000)"),null);
  assert.equal(run("fallbackSeconds(1000,5500,null,1086000,1000000)"),270);
  assert.equal(run("recentTripSpeed([fix(1020,900),fix(1110,1800)],1000000)"),10);
  assert.equal(run("recentTripSpeed([fix(1020,900),fix(1110,900)],1000000)"),0);
  assert.equal(run("fallbackSeconds(1000,5500,0,1110000,1000000)"),null);

  run('prof={C:100,n:10,pace:Array(10).fill(0.1),conf:[1,...Array(9).fill(0)]}');
  assert.equal(run("runTime(0,1000).probe"),false);
  assert.equal(run("runTime(0,100).probe"),true);
  run(`updateIdentity("bus",2000,1000,"new"); updateIdentity("bus",1000,500,"old");`);
  assert.equal(run('startOf("bus")'),1000);
  assert.equal(run('vehTrip.get("bus")'),"new");
  run(`{
    const now=Date.now();
    predLog.set("bus|stop",Array.from({length:10},(_,i)=>({m:"traffic",at:now-(5+i)*60000,t:now})));
    scorePass("bus",{code:"stop"},now);
  }`);
  assert.equal(run('acc.traffic["5-15"].n'),1);
  run(`{
    const now=Date.now();
    MY_STOP=stops[0].code; stops[0].off=0;
    rides=[10,14].map(m=>({start_time:new Date(now+m*60000).toISOString()}));
  }`);
  assert.equal(run('myStopPredictions([]).filter(x=>x.src==="tt").length'),2);

  run('methodPreds=()=>({traffic:Date.now()+600000,ETA:Date.now()+120000}); methodRank=()=>["ETA","traffic"];');
  assert.equal(run("rankedPrediction({},{}).src"),"ETA");

  // A physical bus reported through both feeds contributes one pair and one vehicle.
  run(`setRoute([[32,34],[32,34.05]]);
    stops=[{along:0,off:0},{along:routeLen(),off:400}];
    probeRows=[0,1].map(i=>({id:i,lat:32,lon:34.01+i*.005,
      recorded_at_time:new Date(Date.now()-(1-i)*60000).toISOString(),siri_ride__vehicle_ref:"42"}));
    merge(probeRows); buildProfile();`);
  assert.equal(run("prof.veh"),1);
  assert.equal(run("prof.obs"),1);
  run(`vehicles.clear(); window.queueClock=Date.now();
    probeRows=[0,1,2].flatMap(i=>[0,1,2,3,4].map(j=>({
      lat:32,lon:34.015+i*.0003,recorded_at_time:new Date(queueClock-(4-j)*60000).toISOString(),
      bearing:90,siri_ride__vehicle_ref:String(i)
    })));
    buildProfile(queueClock);`);
  assert.equal(run('prof.conf.some((_,k)=>cellLevel(k)===2)'),true);
  run('buildProfile(queueClock+35*60000)');
  assert.equal(run('haveTraffic()'),false);
  run('probeRows=probeRows.filter(r=>r.siri_ride__vehicle_ref==="0"); buildProfile(queueClock)');
  assert.equal(run('haveTraffic()'),false);

  run(`render=()=>{}; fetchStride=async()=>[{...probeRows[0],id:99,siri_ride__vehicle_ref:"fast"}];
    fetchLive=()=>new Promise(resolve=>window.releaseRelay=resolve);
    refresh.backfill=true; detectPasses=()=>{}; recordPredictions=()=>{};`);
  const refreshing = run("refresh()");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run('vehicles.has("fast")'),true);
  w.releaseRelay([]);
  await refreshing;
  require("./finish")([]);
}
check().catch(error=>{ console.error(error); process.exit(1); });
