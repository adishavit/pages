// v297: a bus on screen never moves backward along the route in Bayesian mode. After the page opens a bus is placed by
// the Classic estimate; when the Bayesian median arrives behind it, the bus holds its place (map icon and line strip)
// until the median catches up. Only a median far behind (a corrected report, 500 m or more) moves it back.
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
  run(`setRoute([[32,35],[32.1,35]]);
    window.T=1e6; performance.now=()=>T; requestAnimationFrame=()=>1; cancelAnimationFrame=()=>{};
    window.pos=null; tracking.position=()=>pos;
    busMarkers.clear();
    window.b={ref:"x",start:null,along:3000,stale:true,sp:0,r:{recorded_at_time:new Date().toISOString(),lat:32,lon:35}};
    window.e={m:new SmoothMarker(pointAt(3000)).addTo(map),along:3000,fix:pointAt(3000),stale:true,b};
    busMarkers.set("x",e);
    window.at=()=>snap(e.m.getLatLng().lat,e.m.getLatLng().lng).along;
    window.tick=p=>{ T+=1000; pos=p; tickEst(false); T+=1000; tickEst(false); };`);   // two ticks: the glide reaches its target
  const near=(want,msg)=>{ const got=run("at()"), strip=run("busNowAlong(b)");
    assert.ok(Math.abs(got-want)<2,`${msg}: icon at ${got.toFixed(0)} m, expected ${want}`);
    assert.ok(Math.abs(strip-want)<2,`${msg}: line strip at ${strip.toFixed(0)} m, expected ${want}`); };
  run("tick(null)"); near(3000,"Classic, before the first Bayesian answer");
  run("tick(2800)"); near(3000,"Bayesian median 200 m behind: holds");
  run("tick(2950)"); near(3000,"still behind: holds");
  run("tick(3050)"); near(3050,"median ahead: moves on");
  run("tick(3040)"); near(3050,"median wobbles back: holds");
  run("tick(2400)"); near(2400,"median 650 m behind (a corrected report): moves back");
  run("DIR_GEN++; tick(1000)"); near(1000,"another trip or direction: nothing held over");
  console.log("Harness passed");
}catch(err){ console.error(err); process.exitCode=1; } finally{ w.close(); } },300);
