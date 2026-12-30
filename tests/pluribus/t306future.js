// v306: the next scheduled departure is always drawn, even more than an hour ahead (a faint dashed "dep" tag at the
// first station, on the strip and on the map), and selecting it works with the map present (v302-v305 threw while
// panning the map to it, so the selection never showed).
const assert=require("node:assert/strict"),fs=require("fs"),{JSDOM}=require("jsdom");
let html=require("../../tools/pluribus-page.js")();
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
html=html.replace(/<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*><\/script>/,()=>"<script>"+leaflet+"</script>");
const dom=new JSDOM(html,{url:"http://videocortex.io/pages/pluribus/",runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
  try{ w.localStorage.setItem("mapstyle3","osmL"); }catch(_){}
  w.SVGSVGElement.prototype.createSVGRect=()=>({});
  w.fetch=(u,o={})=>{ const ok=d=>Promise.resolve({ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>d});
    if(u.includes("version.json")) return ok({version:"v42"});
    return new Promise((res,rej)=>{ if(o.signal) o.signal.addEventListener("abort",()=>rej(Object.assign(new Error("aborted"),{name:"AbortError"}))); }); };
}});
const w=dom.window, run=c=>w.eval(c), errors=[];
w.addEventListener("error",e=>errors.push(e.message));
setTimeout(()=>{ try{
  assert.equal(run("HAVE_MAP"),true,"Leaflet loaded");
  run(`setRoute([[32,35],[32.1,35]]);
    stops=[{code:"A",name:"A",along:0,off:0,lat:32,lon:35},{code:"B",name:"B",along:6000,off:600,lat:32.05,lon:35},{code:"C",name:"C",along:11000,off:1100,lat:32.1,lon:35}];
    window.now=Date.parse("2026-12-30T14:45:00+02:00"); Date.now=()=>now; MY_STOP="B"; TO_STOP=""; tomorrow={none:true};
    vehicles.clear(); liveEta.clear(); prof=null;
    window.st=now+75*60000; rides=[{start_time:new Date(st).toISOString(),end_time:new Date(st+1800000).toISOString()},{start_time:new Date(st+3600000).toISOString(),end_time:new Date(st+5400000).toISOString()}];
    lastModel=[]; render();`);
  assert.deepEqual(JSON.parse(run("JSON.stringify(upcomingTrips([]))")),[run("st")],"the next departure, 75 min ahead, is drawn (not the one after)");
  assert.ok(w.document.querySelector(".bm.future"),"a faint dashed 'dep' marker on the map");
  assert.match(w.document.querySelector(".bm.future").textContent,/16:00dep/);
  run(`selectBus("tt:"+st)`);
  assert.deepEqual(errors,[],"selecting it does not throw: "+errors.join(" | "));
  assert.equal(run("SEL_BUS"),"tt:"+run("st"));
  assert.match(w.document.getElementById("heroStop").textContent,/Not on the road yet/);
  assert.equal(w.document.getElementById("heroMin").textContent,"16:10","scheduled departure + timetable run (no traffic data)");
  assert.ok(w.document.querySelector(".bm.future.sel"),"the map marker shows it is selected");
  console.log("Harness passed");
}catch(err){ console.error(err); process.exitCode=1; } finally{ w.close(); } },300);
