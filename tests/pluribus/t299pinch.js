// v299: during a pinch-zoom, Leaflet stretches the vector layer that was drawn at the zoom where the gesture began.
// A line added or redrawn mid-gesture (a new snapshot redraws the traffic colours) was projected at the gesture's
// current zoom and then stretched again, so it sat on the wrong streets until the gesture ended (Adi, line 484,
// 15 Dec 2026: the orange and green traffic line drifted off the blue route while zooming).
// A line drawn mid-gesture must land in the same coordinates as the lines drawn before it, and all lines must
// move to the new zoom together when the gesture ends.
const assert=require("node:assert/strict"),fs=require("fs"),{JSDOM}=require("jsdom");
let html=require("../../tools/pluribus-page.js")();
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
html=html.replace(/<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*><\/script>/,()=>"<script>"+leaflet+"</script>");
const dom=new JSDOM(html,{url:"https://videocortex.io/pages/pluribus/",runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
  try{ w.localStorage.setItem("mapstyle3","osmL"); }catch(_){}
  w.SVGSVGElement.prototype.createSVGRect=()=>({});
  w.fetch=(u,o={})=>{ const ok=d=>Promise.resolve({ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>d});
    if(u.includes("version.json")) return ok({version:"v42"});
    return new Promise((res,rej)=>{ if(o.signal) o.signal.addEventListener("abort",()=>rej(Object.assign(new Error("aborted"),{name:"AbortError"}))); }); };
}});
const w=dom.window, run=c=>w.eval(c);
setTimeout(async()=>{ try{
  run(`map.setView([32.0855,34.7980],14,{animate:false});
    var P=[[32.0900,34.7950],[32.0850,34.8000],[32.0800,34.8030]];
    var before=new RoadStroke(P,{weight:5}).addTo(map);`);
  const ring=name=>run(`${name}._rings[0].map(p=>[p.x,p.y])`);
  const atStart=ring("before");
  // Pinch: Leaflet's touch zoom moves the map to a fractional zoom each frame and fires "zoom", not "zoomend".
  run(`map._moveStart(true,false); map._move(map.getCenter(),15.3,{pinch:true,round:false});
    var during=new RoadStroke(P,{weight:5}).addTo(map); before.redraw();`);
  assert.deepEqual(ring("during"),atStart,"a line added mid-pinch is drawn in the frame the layer is being stretched from");
  assert.deepEqual(ring("before"),atStart,"a line redrawn mid-pinch stays in that frame");
  const scale=run("map.getZoomScale(15.3,14)");
  assert.equal(run("during._path.style.strokeWidth"),(5/scale)+"px","a line added mid-pinch keeps its width while stretched");
  // A second pinch frame, then the gesture ends (zoomend, moveend): every line moves to the new zoom.
  run(`map._move(map.getCenter(),15.5,{pinch:true,round:false}); map._moveEnd(true);`);
  const fresh=run(`P.map(ll=>{const p=map.latLngToLayerPoint(ll);return [p.x,p.y];})`);
  assert.deepEqual(ring("during"),fresh,"after the gesture the line is at the new zoom");
  assert.deepEqual(ring("before"),fresh,"after the gesture the older line is at the new zoom too");
  assert.equal(run("during._path.style.strokeWidth"),"","back to the normal width");
  // Outside a gesture nothing changes: a new line is projected at the map's zoom.
  run(`var after=new RoadStroke(P,{weight:5}).addTo(map);`);
  assert.deepEqual(ring("after"),fresh);
  await new Promise(r=>setTimeout(r,50));   // let the zoomend handlers finish before the window closes
  console.log("Harness passed");
}catch(err){ console.error(err); process.exitCode=1; } finally{ w.close(); } },300);
