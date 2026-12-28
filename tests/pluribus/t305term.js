// v305: the first 1000 m out of the first station run at the timetable's pace, not the measured one (buses manoeuvring
// at a terminal read as a ~12 km/h jam on 480). Beyond it the measured pace applies; the stop dwell is kept.
const assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
const html=require("../../tools/pluribus-page.js")().split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=480&ref=7020",runScripts:"dangerously",pretendToBeVisual:true});
const w=dom.window,run=c=>w.eval(c);
try{
  run(`setRoute([[32,35],[32.05,35]]);
    stops=[{code:"A",name:"A",along:0,off:0},{code:"B",name:"B",along:4000,off:400},{code:"C",name:"C",along:5000,off:500}];
    const n=50; prof={C:100,n,pace:Array(n).fill(0.3),conf:Array(n).fill(1),plan:Array(n).fill(0.1),nv:Array(n).fill(9)};   // measured 12 km/h everywhere`);
  const plan=run("planPace(500)"), meas=0.3;
  assert.ok(Math.abs(run("travelTime(0,1000).t")-1000*plan)<1e-6,"first km at the timetable pace");
  assert.ok(Math.abs(run("travelTime(1000,2000).t")-1000*meas)<1e-6,"measured pace beyond it");
  assert.ok(Math.abs(run("travelTime(500,1500).t")-(500*plan+500*meas))<1e-6,"a stretch across the boundary is split");
  assert.equal(run("travelTime(0,1000).probe"),true,"still counts as measured data (no fallback to the timetable)");
  assert.ok(Math.abs(run("advance(0,1000*planPace(500))")-1000)<1e-6,"estimated positions use the same pace");
  console.log("Harness passed");
}finally{w.close()}
