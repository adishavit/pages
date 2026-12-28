// v302-v304: no live data. A quiet bus is predicted by the bus-traffic model counted from its last report (one that had
// not left: from its expected departure, never "now"), so its time does not slide later while the feed stays silent; it
// is drawn at that estimated position as a dashed ghost. Without traffic data: the timetable shifted by its delay. A
// timetable trip with no bus is a ghost at its estimated position if it left on time. A trip not on the road yet can
// be selected: its arrival at my stop is predicted like a bus waiting at the first station, and the selection moves to
// the bus once one reports for that trip.
const assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
const html=require("../../tools/pluribus-page.js")().split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true});
const w=dom.window,run=c=>w.eval(c),txt=id=>w.document.getElementById(id).textContent;
try{
  run(`setRoute([[32,35],[32.2,35]]);
    stops=[{code:"A",name:"A",along:0,off:0},{code:"B",name:"B",along:6000,off:600},{code:"C",name:"C",along:20000,off:2400}];
    window.now=Date.parse("2026-12-28T17:10:00+02:00");Date.now=()=>now;MY_STOP="B";TO_STOP="";
    window.fix=(t,a)=>({recorded_at_time:new Date(t).toISOString(),lat:32,lon:35,_sn:{along:a,d:3}});
    window.bus=(ref,a,age,start,extra)=>{const r=fix(now-age,a);return {ref,r,fx:[r],off:3,along:a,start,etas:[],delay:null,live:false,stale:false,...extra};};
    window.P={conf:[1],n:0,C:100,pace:[],plan:[],obs:1}; prof=P;   // 5 m/s everywhere: 6000 m = 20 min
    travelTime=(a,b)=>({t:(b-a)/5,probe:true}); advance=(a,sec)=>Math.min(20000,a+5*sec);`);
  // 1. A bus seen at the first station 15 min ago, scheduled 17:00, quiet: traffic from its expected departure.
  run(`window.q=bus("q",0,900000,now-600000,{stale:true,delay:0,nd:{at:true,d:20,depT:now-600000}}); rides=[{start_time:new Date(now-600000).toISOString(),end_time:new Date(now+1800000).toISOString()}];`);
  const p1=JSON.parse(run("JSON.stringify(rankedPrediction(q,myStop()))"));
  assert.equal(p1.src,"traffic","quiet bus: the bus-traffic model: "+JSON.stringify(p1));
  assert.equal(p1.t,run("now+600000"),"left 17:00 + 20 min running = 17:20");
  assert.equal(run("goT(q)"),run("now-600000"),"a quiet bus that had not left: its expected departure, not now");
  run("now+=300000");
  assert.equal(JSON.parse(run("JSON.stringify(rankedPrediction(q,myStop()))")).t,run("now+300000"),"5 min later: still 17:20, no slide");
  run("now-=300000; prof=null");
  const p0=JSON.parse(run("JSON.stringify(rankedPrediction(q,myStop()))"));
  assert.equal(p0.src,"sched","no traffic data: the timetable shifted by its delay: "+JSON.stringify(p0));
  // 2. Drawn at the estimated position, never behind its report, not past my stop
  run("prof=P");
  assert.equal(run("quietAlong(q)"),3000,"10 min at 5 m/s from the first station");
  run(`q.nd.depT=now-3600000;`);
  assert.equal(run("quietAlong(q)"),6000,"capped at my stop: due there, not known to have passed");
  run(`q.nd.depT=now-600000; prof=null; q.start=now-300000; q.along=4000;`);
  assert.equal(run("quietAlong(q)"),4000,"no traffic data: timetable position, never behind its last report");
  run("prof=P");
  run(`q.along=0; q.start=now-600000; lastModel=[q]; renderStrip(lastModel); renderHero(lastModel);`);
  assert.match(txt("heroStop"),/No live data since 16:55/,"headline says there is no live data: "+txt("heroStop"));
  assert.match(run("busTagHtml(q,false)"),/^~/,"a quiet bus tag is approximate");
  // 3. Timetable trips: a started one with no bus is a ghost; a bus reporting for it removes the ghost
  run(`vehicles.clear(); liveEta.clear(); rideStart.clear(); lastModel=[];
    rides=[{start_time:new Date(now-600000).toISOString(),end_time:new Date(now+1800000).toISOString()},
           {start_time:new Date(now+900000).toISOString(),end_time:new Date(now+3600000).toISOString()}];`);
  let g=JSON.parse(run("JSON.stringify(ghostTrips())"));
  assert.equal(g.length,1,"one started trip with no bus: "+JSON.stringify(g));
  assert.equal(g[0].along,3000,"at its estimated position if it left on time (10 min at 5 m/s)");
  assert.deepEqual(JSON.parse(run(`JSON.stringify(plannedPrediction(${run("now-600000")},myStop()))`)),{src:"traffic",t:run("now+600000")},"left on time + running time, not 'leaving now'");
  run(`now+=1000; vehicles.set("v",new Map([["k",{...fix(now-60000,5000),siri_ride__scheduled_start_time:new Date(now-601000).toISOString()}]]));`);
  assert.equal(JSON.parse(run("JSON.stringify(ghostTrips())")).length,0,"a bus reports for that trip: no ghost");
  run(`now-=1000; vehicles.clear();`);
  // 4. Before it leaves: the trip departing in 15 min, predicted like a bus waiting at the first station
  const st2=run("now+900000");
  const pp=JSON.parse(run(`JSON.stringify(plannedPrediction(${st2},myStop()))`));
  assert.deepEqual(pp,{src:"traffic",t:st2+1200000},"departure + traffic running time to my stop");
  run("prof=null");
  assert.deepEqual(JSON.parse(run(`JSON.stringify(plannedPrediction(${st2},myStop()))`)),{src:"tt",t:st2+600000},"no traffic data: the timetable");
  run("prof=P");
  const bp=JSON.parse(run("JSON.stringify(myStopPredictions([]))"));
  assert.ok(bp.some(x=>x.plan==="tt:"+st2&&x.src==="traffic"&&x.t===st2+1200000),"the board uses the same prediction: "+JSON.stringify(bp));
  // 5. Select it before it leaves; the selection moves to the bus that reports for it
  run(`lastModel=[]; SEL_BUS="tt:${st2}"; renderHero(lastModel);`);
  assert.match(txt("heroStop"),/Not on the road yet/,"selected scheduled trip: "+txt("heroStop"));
  assert.equal(txt("heroMin"),run(`hm(${st2}+1200000)`));
  run(`renderStrip([]);`);
  run(`window.realBuild=buildModel; buildModel=()=>[bus("v2",0,30000,${st2},{nd:{at:true,d:10,depT:${st2}}})]; render();`);
  assert.equal(run("SEL_BUS"),"v2","the bus reporting for the selected trip takes over the selection");
  // 6. A bus is a bus: a bus whose reported trip start matches no timetable trip still runs one of them: no ghost, no row
  run(`SEL_BUS=null; vehicles.clear(); liveEta.clear(); rideStart.clear(); buildModel=window.realBuild||buildModel;
    rides=[{start_time:new Date(now-600000).toISOString(),end_time:new Date(now+1800000).toISOString()},
           {start_time:new Date(now+900000).toISOString(),end_time:new Date(now+3600000).toISOString()}];
    window.orphan=bus("o",3000,30000,null); lastModel=[orphan];`);
  assert.equal(JSON.parse(run("JSON.stringify(ghostTrips())")).length,0,"the bus with no trip id claims the running trip");
  const rows=JSON.parse(run("JSON.stringify(myStopPredictions(lastModel).filter(x=>x.plan))"));
  assert.deepEqual(rows.map(x=>x.start),[st2],"only the trip no bus runs keeps a timetable row: "+JSON.stringify(rows));
  run(`window.orphan2=bus("o2",3000,30000,now-600000+300000); lastModel=[orphan2];`);   // reports a start 5 min off the timetable
  assert.equal(JSON.parse(run("JSON.stringify(ghostTrips())")).length,0,"a start off by minutes still claims the nearest trip");
  // 7. Live overrides: a quiet bus whose trip a live bus now runs (vehicle swap) is gone
  run(`vehicles.clear(); rideStart.clear(); window.st0=now-600000;
    const P=a=>pointAt(a), f=(ref,t,a)=>{ const [lat,lon]=P(a); return {recorded_at_time:new Date(t).toISOString(),lat,lon,siri_ride__scheduled_start_time:new Date(st0).toISOString()}; };
    vehicles.set("A",new Map([["1",f("A",now-1200000,1500)]])); vehicles.set("B",new Map([["1",f("B",now-60000,2500)]]));
    rideStart.set("A",st0); rideStart.set("B",st0); newestMs=now-60000; strideNewestMs=now-60000;`);
  const refs=JSON.parse(run("JSON.stringify(buildModel().map(b=>b.ref+(b.stale?':quiet':'')))"));
  assert.deepEqual(refs,["B"],"one bus for the trip, the live one: "+JSON.stringify(refs));
  console.log("Harness passed");
}finally{w.close()}
