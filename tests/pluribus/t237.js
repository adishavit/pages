// v237: switching direction while Stride's timetable hangs: the other direction comes from the Worker's snapshot at once
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8")
  .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="https://snap.test/v1"');
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=19&ref=10803",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`render=()=>{}; refresh=()=>{}; loadTwins=()=>{}; loadRoad=async()=>{};
    stops=[0,1].map(i=>({seq:i+1,name:"A"+i,lat:31.77,lon:35.2+i*.01,code:String(1+i),off:i*60})); rides=[{id:1,start_time:new Date().toISOString()}];
    route={line_ref:10803,route_short_name:"19"}; layoutRoute();
    window.release=null; loadLine=ref=>new Promise(r=>{ release=r; });   // Stride's timetable hangs
    window.setup={ttDate:"2026-11-23",route:{line_ref:10804,route_short_name:"19",route_mkt:"15019",agency_name:"A"},routeOpts:[],twins:[],
      title:{num:"19",from:"B",to:"C"},stops:[0,1,2].map(i=>({seq:i+1,name:"S"+i,city:"ירושלים",lat:31.78+i*.01,lon:35.2,code:String(100+i),off:i*120})),
      rides:[{id:7,start_time:new Date(Date.now()+600000).toISOString()}]};
    getJSON=async(label,url)=>({schema:1,stage:"full",line:"19",ref:"10804",asOf:Date.now(),id:"s-10804",rows:[],arrivals:[],live:[],
      road:setup.stops.map(s=>[s.lat,s.lon]),probeState:"ok",probeInfo:"",liveState:"ok",profile:null,setup});`);
  const t0=Date.now();
  await run("switchDirInPlace(10804)");
  assert.ok(Date.now()-t0<2000,"switch waited for Stride");
  assert.equal(run("switching"),false);
  assert.equal(run("REF"),10804);
  assert.equal(run("stops.length"),3);
  assert.equal(run("title.to"),"C");
  assert.equal(run("sharedRoute&&sharedRoute.id"),"s-10804");
  assert.equal(run("road.length"),3);
  // Worker down too: no direction to switch to, the current one stays
  run(`getJSON=async()=>{ throw Error("HTTP 503"); }; loadLine=async()=>false;`);
  await run("switchDirInPlace(10803)");
  assert.equal(run("REF"),10804); assert.equal(run("switching"),false);
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
