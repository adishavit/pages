// v281: a quiet (stale) bus that has not passed my stop keeps a labeled row,
// and a bus last reported at my stop shows even when that report is old.
// ROADMAP: never interpret missing vehicles as proof the bus passed.
const assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
const html=require("../../tools/pluribus-page.js")().split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true});
const w=dom.window,run=c=>w.eval(c);
try{
  run(`setRoute([[32,35],[32.1,35]]);
    stops=[{code:"A",name:"A",along:0,off:0},{code:"B",name:"B",along:3000,off:400},{code:"C",name:"C",along:9000,off:1200}];
    window.now=Date.now();Date.now=()=>now;MY_STOP="B";TO_STOP="";tomorrow={none:true};   // no next-day lookup (async, after the window closes)
    window.fix=(t,a)=>({recorded_at_time:new Date(t).toISOString(),lat:32,lon:35,_sn:{along:a,d:3}});
    window.bus=(ref,a,age,start,extra)=>{const r=fix(now-age,a);return {ref,r,fx:[r],off:3,along:a,start,etas:[],delay:null,live:false,stale:false,...extra};};
    rides=[{id:1,start_time:new Date(now-300000).toISOString()},{id:2,start_time:new Date(now+1800000).toISOString()}];`);
  // 1. Quiet bus 1000 m before my stop, 2 min late when last seen 8 min ago.
  run(`lastModel=[bus("q",1000,480000,now-300000,{stale:true,delay:2})];`);
  const p=JSON.parse(run("JSON.stringify(myStopPredictions(lastModel))"));
  const q=p.find(x=>x.ref==="q");
  assert.ok(q,"the quiet bus keeps its row: "+JSON.stringify(p));
  assert.equal(q.stale,true);
  assert.equal(q.src,"sched");
  assert.equal(q.t,run("now")-300000+400000+120000,"timetable shifted by the delay when last seen");
  assert.ok(!p.some(x=>x.src==="tt"&&Math.abs(x.t-q.t)<1000),"no second, unlabeled row for the same trip");
  run("renderHero(lastModel)");
  assert.match(w.document.getElementById("heroStop").textContent,/No live data since/,"the headline labels it");
  run("SEL_BUS='other';renderBoard(lastModel);SEL_BUS=null");   // the board lists the headline bus too
  const board=w.document.getElementById("board").textContent;
  assert.match(board,/no live data since.*was 1 stop away/i,"the board labels it: "+board);
  // 5. A bus reported 20 m before my stop 5 min ago: not coming, not passed.
  run(`lastModel=[bus("h",2980,300000,now-900000)];`);
  assert.deepEqual(JSON.parse(run("JSON.stringify(atMyStop(lastModel).map(b=>b.ref))")),["h"]);
  run("renderBoard(lastModel)");
  assert.match(w.document.getElementById("board").textContent,/At your stop when last seen.*5 min ago/);
  // A fresh report there is still "now"; one past the stop is not "at" it.
  run(`lastModel=[bus("f",3020,60000,now-900000),bus("p",3035,300000,now-900000)];`);
  assert.deepEqual(JSON.parse(run("JSON.stringify(atMyStop(lastModel).map(b=>b.ref))")),["f"]);
  run("renderBoard(lastModel)");
  assert.match(w.document.getElementById("board").textContent,/At your stop now/);
  console.log("Harness passed");
}finally{w.close()}
