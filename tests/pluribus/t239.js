// v239: congestion is aged against the traffic data (Stride lags the clock by minutes), robust to a fast bus clock,
// and still fades when positions stop arriving.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  // a stopped queue of 3 buses, observed 13-17 min ago (Stride lag seen 2026-11-30), plus one bus whose clock runs 3 min fast
  run(`setRoute([[32,34],[32,34.05]]); stops=[{along:0,off:0},{along:routeLen(),off:400}]; vehicles.clear();
    window.T=Date.now();
    probeRows=[0,1,2].flatMap(i=>[0,1,2,3,4].map(j=>({lat:32,lon:34.015+i*.0003,
      recorded_at_time:new Date(T-13*60000-(4-j)*60000).toISOString(),bearing:90,siri_ride__vehicle_ref:String(i)})))
      .concat([{lat:32,lon:34.04,recorded_at_time:new Date(T+3*60000).toISOString(),bearing:90,siri_ride__vehicle_ref:"skew"}]);
    window.jam=()=>prof&&prof.conf.some((_,k)=>cellLevel(k)===2);`);
  for(const m of [0,2,5,8,10]){ run(`buildProfile(T+${m}*60000)`); assert.ok(run("jam()"),"jam gone "+m+" min after the read (lagging data aged by the clock)"); }
  run("buildProfile(T+40*60000)"); assert.equal(run("haveTraffic()"),false,"no new positions for 40 min: the picture must fade");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
