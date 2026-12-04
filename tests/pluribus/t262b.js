// v262: a recorded trip that detoured (around a block and back) does not become the line's road: 4 of 10 recorded
// trips of 484 on 3 Dec added 0.55-1.2 km loops near Karlibach; the router's stretch is used there.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
try{
  const r=JSON.parse(run(`(()=>{
    const P=(x,y)=>[32+y/110540,34.78+x/94400];
    const router=[0,500,1000,1500,2000].map(x=>P(x,0));                                   // straight, 2 km
    const stations=[0,1000,2000].map((x,i)=>{ const [lat,lon]=P(x,0); return {lat,lon,code:"s"+i}; });
    // trace: first stretch the same road; second stretch goes 400 m up a side street and back before going on
    const pts=[...[0,250,500,750,1000].map(x=>P(x,0)),P(1100,0),P(1100,200),P(1100,400),P(1100,200),P(1100,0),P(1300,0),P(1600,0),P(2000,0)];
    const merged=mergeRoadTrace({points:pts,paces:pts.map(()=>0)},router,stations);
    const c=polyCum(merged.points); return JSON.stringify({cov:merged.cov,len:Math.round(c.at(-1))}); })()`));
  assert.equal(r.cov,1,"the straight stretch from the trip, the detour one from the router");
  assert.ok(Math.abs(r.len-2000)<20,"no loop: "+r.len+" m");
  assert.match(html,/const tracedKey=\(\)=>"road7:"/,"traced roads cached before (with loops) are not reused");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); }
