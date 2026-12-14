// v296: a bus icon keeps up with its position when the browser gives no animation frames (a busy or throttled tab).
// Each move starts where the previous one is by the clock, so the icon is at most one tick behind; before, a glide
// started from the last frame drawn, and with no frames the icon stayed where it was while its band moved on.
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
const w=dom.window, run=c=>w.eval(c);
setTimeout(()=>{ try{
  assert.equal(run("HAVE_MAP"),true,"Leaflet loaded");
  run(`setRoute([[32,35],[32.1,35]]);
    window.T=1e6; performance.now=()=>T; requestAnimationFrame=()=>1; cancelAnimationFrame=()=>{};   // no frames at all
    window.pos=null; tracking.position=()=>pos;
    busMarkers.clear();
    window.e={m:new SmoothMarker([32,35]).addTo(map),along:1000,b:{},stale:true};
    busMarkers.set("x",e);
    window.at=()=>snap(e.m.getLatLng().lat,e.m.getLatLng().lng).along;`);
  const near=(want,msg)=>{ const got=run("at()"); assert.ok(Math.abs(got-want)<2,`${msg}: icon at ${got.toFixed(0)} m, expected ${want}`); };
  // Classic -> Bayes: the first glide starts at the icon (0 m) and heads for the median
  run("pos=2000; tickEst(false)"); near(0,"Bayes, first tick");
  run("T+=1000; pos=2100; tickEst(false)"); near(2000,"Bayes, next tick starts at the previous median");
  run("T+=1000; pos=2200; tickEst(false)"); near(2100,"Bayes, third tick");
  // Bayes -> Classic: continues from where the glide is by the clock, then reaches the report
  run("T+=1000; pos=null; e.fix=pointAt(5000); tickEst(false)"); near(2200,"Classic, first tick");
  run("T+=1000; tickEst(false)"); near(5000,"Classic, next tick");
  // Classic -> Bayes again, from where the Classic move is by now
  run("T+=500; e.fix=pointAt(6000); tickEst(false)"); near(5000,"Classic, new report");
  run("T+=200; pos=6500; tickEst(false)"); 
  const mid=run("at()"); assert.ok(mid>5000&&mid<6000,`Bayes after a half-done Classic move starts mid-way: ${mid}`);
  run("T+=1000; pos=6600; tickEst(false)"); near(6500,"Bayes, next tick");
  // a full second of frames still ends exactly on the target
  run("requestAnimationFrame=f=>{ T+=1000; f(T); return 1; }; pos=7000; T+=10; tickEst(false)"); near(7000,"with frames");
  console.log("Harness passed");
}catch(err){ console.error(err); process.exitCode=1; } finally{ w.close(); } },300);
