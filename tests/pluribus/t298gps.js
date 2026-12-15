// v298: on a phone the location watch can stop with no error after the page was in the background (iOS Safari), and
// the blue dot then stayed where it was while the bus, and the rider on it, moved on (Adi, line 484, 15 Dec: the dot
// was about 2 km behind the bus the rider was on). The page now restarts the watch when it comes back into view and
// when no fix has come for a while, and draws a fix older than 30 s gray, with its age, instead of as current.
const assert=require("node:assert/strict"),fs=require("fs"),{JSDOM}=require("jsdom");
let html=require("../../tools/pluribus-page.js")();
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
html=html.replace(/<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*><\/script>/,()=>"<script>"+leaflet+"</script>");
const geo={watches:[],cleared:[],next:1};
const dom=new JSDOM(html,{url:"https://videocortex.io/pages/pluribus/",runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
  try{ w.localStorage.setItem("mapstyle3","osmL"); w.localStorage.setItem("meOn","1"); }catch(_){}
  w.SVGSVGElement.prototype.createSVGRect=()=>({});
  w.fetch=(u,o={})=>{ const ok=d=>Promise.resolve({ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>d});
    if(u.includes("version.json")) return ok({version:"v42"});
    return new Promise((res,rej)=>{ if(o.signal) o.signal.addEventListener("abort",()=>rej(Object.assign(new Error("aborted"),{name:"AbortError"}))); }); };
  Object.defineProperty(w,"isSecureContext",{value:true,configurable:true});
  Object.defineProperty(w.navigator,"geolocation",{configurable:true,value:{
    watchPosition(ok,err,opt){ const id=geo.next++; geo.watches.push({id,ok}); return id; },
    clearWatch(id){ geo.cleared.push(id); },
    getCurrentPosition(){} }});
}});
const w=dom.window, run=c=>w.eval(c);
let now=Date.parse("2026-12-15T05:40:00Z"); w.Date.now=()=>now;
const fix=(lat,lon)=>{ const last=geo.watches[geo.watches.length-1]; last.ok({coords:{latitude:lat,longitude:lon,accuracy:20},timestamp:now}); };
const dotOld=()=>{ const d=w.document.querySelector(".medot"); assert.ok(d,"the location dot is on the map"); return d.classList.contains("old"); };
const hidden=v=>{ Object.defineProperty(w.document,"hidden",{value:v,configurable:true}); w.document.dispatchEvent(new w.Event("visibilitychange")); };
setTimeout(async()=>{ try{
  assert.equal(geo.watches.length,1,"the saved location setting starts one watch");
  fix(31.9275,34.9275);
  assert.equal(dotOld(),false,"a fresh fix is drawn as current");
  // The page goes to the background; on return the watch gives nothing more (as iOS did).
  hidden(true); now+=3*60000; hidden(false);
  assert.equal(geo.watches.length,2,"coming back into view starts the watch again");
  assert.deepEqual(geo.cleared,[1],"the old watch is cleared");
  assert.equal(dotOld(),true,"a 3-min-old fix is drawn gray, not as current");
  assert.match(w.document.querySelector(".medot").parentElement.title,/3 min ago/);
  // A late answer from the old watch is ignored; the new watch's fix is current again.
  geo.watches[0].ok({coords:{latitude:31.0,longitude:34.0,accuracy:20},timestamp:now});
  assert.notEqual(run("ME.lat"),31.0,"the cleared watch cannot move the dot");
  fix(31.9541,34.9349);
  assert.equal(dotOld(),false,"the new fix is current");
  assert.equal(run("ME.lat"),31.9541);
  // In view, but the watch goes quiet with no error: it is restarted within a few seconds.
  now+=25000; run("meCheck(false)");
  assert.equal(geo.watches.length,3,"a watch quiet for 25 s is restarted");
  now+=10000; run("meCheck(false)");
  assert.equal(dotOld(),true,"35 s with no fix: gray");
  assert.equal(geo.watches.length,3,"10 s after a restart: not yet restarted again");
  now+=15000; run("meCheck(false)");
  assert.equal(geo.watches.length,4,"still quiet 25 s after the restart: restarted again");
  fix(31.96,34.94); assert.equal(dotOld(),false);
  // Hidden: nothing is restarted while the page is in the background.
  hidden(true); now+=60000; run("meCheck(false)"); assert.equal(geo.watches.length,4,"no restart while hidden");
  console.log("Harness passed");
}catch(err){ console.error(err); process.exitCode=1; } finally{ w.close(); } },300);
