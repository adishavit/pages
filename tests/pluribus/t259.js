// v259: while the Worker is still reading Stride for a line nobody had open (route stage; 484 took ~25 s on 3 Dec),
// the page shows the live feed's buses. Harness as t254. (was: v254 (1) a first-stage snapshot (positions, no predictions yet, e.g. right after a deploy) keeps the last predictions;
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
  run(`render=()=>{}; window.setup={ttDate:"2026-12-03",route:{line_ref:19094,route_short_name:"484",route_mkt:"1",agency_name:"A"},routeOpts:[],twins:[],
      title:{num:"484",from:"A",to:"B"},stops:[0,1,2,3,4].map(i=>({seq:i+1,name:"S"+i,city:"x",lat:32.06-i*.01,lon:34.78,code:String(200+i),off:i*240})),rides:[]};
    window.reads=[]; getJSON=async(label,url)=>{
      if(label.startsWith("route snapshot")) return {schema:1,stage:"route",line:"484",ref:"19094",asOf:Date.now(),id:"r1",road:setup.stops.map(s=>[s.lat,s.lon]),setup,rows:[],arrivals:[],live:[]};
      if(label.startsWith("live-")){ const code=label.slice(5); reads.push(code); const ts=new Date(Date.now()-10000).toISOString();
        return {timestamp:ts,visits:{[code]:[{line_id:19094,vehicle_ref:"bus",timestamp:ts,eta:new Date(Date.now()+90000).toISOString(),location:{lat:32.045,lon:34.78}}]}}; }
      throw Error("unexpected "+label); };`);
  await run("bootFromSnapshot()"); await new Promise(r=>setTimeout(r,50));
  run("inFlight=false; MY_STOP=''"); await run("refresh()"); run("clearTimeout(timer)");
  assert.ok(run("reads.length")>=1,"read the live feed while the Worker is still reading Stride");
  assert.equal(run(`buildModel().filter(b=>b.ref==="bus"&&b.live).length`),1,"the live bus is on the map");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
