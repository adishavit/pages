// v253: a late bus that has not started its trip stays at the start (484, Mevaseret, 2 Dec 2026: the 06:40 bus drove in
// along Hwy 1 past the line's road, came back to the first stop and left 06:57; with Stride 5 min behind the app drew it
// 3-5 km down the road). "Not started": Stride's distance_from_journey_start is 0 (the feed names the first stop as next),
// or its fixes go backward along the route. Released once a fix shows it moved away from the first stop.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`setRoute([[31.8,35.10],[31.8,35.15]]);
    stops=[0,500,3000,4500].map((a,i)=>{ const [lat,lon]=pointAt(a); return {code:"S"+i,name:"s"+i,lat,lon,along:a,off:i*120}; });
    window.T=Date.now(); window.S=T-20*60000; window.at=(a,min,dfs,veh="B")=>{ const [lat,lon]=pointAt(a);
      return {id:veh+min,recorded_at_time:new Date(T-min*60000).toISOString(),lat,lon,bearing:null,velocity:null,siri_ride__vehicle_ref:veh,
        siri_ride__scheduled_start_time:new Date(S).toISOString(),distance_from_journey_start:dfs}; };
    window.view=rows=>{ vehicles.clear(); merge(rows); const M=buildModel(), b=M.find(x=>x.ref==="B"); return {b,now:busNowAlong(b),M}; };`);
  // driving in on the line's road, feed still names the first stop: held at the start, not projected
  let v=run(`view([at(1700,8,0),at(2200,7,0)])`);
  assert.ok(v.b.nd,"flagged fixes: not started"); assert.equal(v.now,0,"drawn at the first stop, not down the road");
  assert.ok(run(`goT(view([at(1700,8,0),at(2200,7,0)]).b)>=T-1000`),"not moving before it leaves");
  run(`MY_STOP="S0"`);
  const p=run(`myStopPredictions(view([at(1700,8,0),at(2200,7,0)]).M).find(x=>x.ref==="B")`);
  assert.ok(p&&p.src==="dep"&&p.t>=w.T-1000,"the first stop gets its departure, not 'passed'");
  // flag already off, but going backward along the route: still coming in
  v=run(`view([at(1700,8,0),at(2200,7,0),at(1100,6,1217),at(500,5,1387)])`);
  assert.ok(v.b.nd,"backward along the route: not started"); assert.ok(v.now<=600,"not projected ahead: "+v.now);
  // at the first stop, then a fix 900 m on: it left, normal projection
  v=run(`view([at(2200,7,0),at(1100,6,1217),at(40,4,0),at(900,2,886)])`);
  assert.equal(v.b.nd,null,"moved away from the first stop: departed"); assert.ok(v.now>900,"moving again");
  // the raw minute feed (v261) names the next stop instead of Stride's distance 0: the first stop as next = not started
  v=run(`view([{...at(1700,8,null),next_stop_code:"S0"},{...at(2200,7,null),next_stop_code:"S0"}])`);
  assert.ok(v.b.nd,"raw feed: next stop is the first stop"); assert.equal(v.now,0);
  v=run(`view([{...at(2000,3,null),next_stop_code:"S2"},{...at(2400,2,null),next_stop_code:"S2"}])`);
  assert.equal(v.b.nd,null,"raw feed: next stop further on: running");
  // an ordinary bus mid-route is untouched
  v=run(`view([at(2000,3,1950),at(2400,2,2380)])`);
  assert.equal(v.b.nd,null,"ordinary running bus: unchanged");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
