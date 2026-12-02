// v254: (1) a first-stage snapshot (positions, no predictions yet, e.g. right after a deploy) keeps the last predictions;
// (2) with the shared GPS minutes old (Stride behind), the live feed is read not only at my stop but also just ahead of
// the selected bus, so the bus I ride gets a live position; (3) such a bus is predicted from that live position here.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8")
  .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="https://snap.test/v1"');
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`render=()=>{}; window.T0=Date.now();
    window.setup={ttDate:"2026-12-02",route:{line_ref:19094,route_short_name:"484",route_mkt:"1",agency_name:"A"},routeOpts:[],twins:[],
      title:{num:"484",from:"A",to:"B"},stops:[0,1,2,3,4].map(i=>({seq:i+1,name:"S"+i,city:"x",lat:32.06-i*.01,lon:34.78,code:String(200+i),off:i*240})),rides:[]};
    window.snap=(o)=>({schema:1,stage:"full",line:"484",ref:"19094",asOf:Date.now(),id:"s"+Math.random(),newestObservation:Date.now()-13*60000,
      rows:[{id:"r1",recorded_at_time:new Date(Date.now()-13*60000).toISOString(),lat:32.0505,lon:34.78,siri_ride__vehicle_ref:"bus",
        siri_ride__scheduled_start_time:new Date(Date.now()-40*60000).toISOString(),distance_from_journey_start:1100}],
      arrivals:[["bus",[["204",{src:"traffic",t:Date.now()+5*60000}]]]],live:[],road:setup.stops.map(s=>[s.lat,s.lon]),
      probeState:"off",probeInfo:"",liveState:"untried",profile:null,setup,...o});
    window.reads=[]; getJSON=async(label,url)=>{
      if(label.startsWith("route snapshot")) return window.next;
      if(label.startsWith("live-")){ const code=label.slice(5); reads.push(code); const ts=new Date(Date.now()-10000).toISOString();
        if(code!=="202") return {timestamp:ts,visits:{}};
        return {timestamp:ts,visits:{"202":[{line_id:19094,vehicle_ref:"bus",timestamp:ts,eta:new Date(Date.now()+90000).toISOString(),location:{lat:32.045,lon:34.78}}]}}; }
      throw Error("unexpected "+label); };
    window.next=snap({}); `);
  await run("bootFromSnapshot()");
  assert.ok(run(`sharedRoute.byBus.get("bus")?.has("204")`),"full snapshot predictions");
  // (1) the next snapshot is a first stage without predictions: keep the last ones
  run(`window.next=snap({stage:"buses",arrivals:[],asOf:Date.now()+1000}); applySnapshot(next)`);
  assert.ok(run(`sharedRoute.byBus.get("bus")?.has("204")`),"a first-stage snapshot must not drop the predictions");
  // (2) old shared GPS: my stop first, then the stop ahead of the selected bus (which has passed my stop)
  await new Promise(r=>setTimeout(r,50));
  run(`MY_STOP="200"; SEL_BUS="bus"; lastModel=buildModel(); window.next=snap({}); reads.length=0; inFlight=false;`);
  await run("refresh()"); run("clearTimeout(timer); lastModel=buildModel(); inFlight=false");
  run(`window.next=snap({})`); await run("refresh()"); run("clearTimeout(timer)");
  const r=run("reads.slice()"); assert.equal(r[0],"200","my stop first"); assert.ok(r.length>=2&&r[1]!=="200","then ahead of the selected bus: "+r);
  // (3) the live position is used, and predictions for it come from here, not from the 13-min-old shared picture
  const b=run(`(()=>{ const b=buildModel().find(x=>x.ref==="bus"); return {live:b.live,lat:b.r.lat,src:rankedPrediction(b,stops[4])?.src}; })()`);
  assert.equal(b.live,true,"bus has the live position"); assert.equal(b.lat,32.045);
  assert.notEqual(b.src,undefined,"a prediction exists");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
