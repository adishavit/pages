// Browser integration: opt-in, stale replies, corrected reports, independent
// layer controls, persisted preferences and fallback without Web Workers.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{JSDOM}=require("jsdom");
const {predict}=require("../../pluribus/bayes.js");
const html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8").split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true});
const w=dom.window,run=c=>w.eval(c),sent=[];
let worker;
w.Worker=class{
  constructor(){worker=this}
  postMessage(data){sent.push(data)}
  terminate(){this.closed=true}
};
function change(id,value){
  const el=w.document.getElementById(id);
  if(typeof value==="boolean") el.checked=value;else el.value=value;
  el.dispatchEvent(new w.Event("change"));
}
try{
  run(`setRoute([[32,35],[32.1,35]]);
    stops=[{code:"A",name:"A",along:0,off:0},{code:"B",name:"B",along:3000,off:400},{code:"C",name:"C",along:9000,off:1200}];
    window.now=Date.now();Date.now=()=>now;
    window.fix=(t,a)=>({recorded_at_time:new Date(t).toISOString(),_sn:{along:a,d:3},next_stop_code:"A",stop_order:1});
    window.b={ref:"v",off:3,along:1500,start:now-300000,fx:[fix(now-120000,1000),fix(now-60000,1500)],etas:[]};
    b.r=b.fx.at(-1);SEL_BUS=b.ref;MY_STOP="B";TO_STOP="C";lastModel=[b];
    render=()=>tracking.sync(lastModel);render();`);
  assert.equal(sent.length,0);
  change("trackingMode","bayes");
  assert.equal(sent.length,1);
  assert.equal(sent[0].fixes[1].order,1);
  run("render();render()");
  assert.equal(sent.length,1);
  run("b.r=fix(now,1510);b.fx.push(b.r);b.along=1510;render()");
  const answer=job=>worker.onmessage({data:{id:job.id,result:predict(job)}});
  answer(sent[0]);
  assert.equal(run("tracking.position(b)"),null,"obsolete reply ignored");
  assert.equal(sent.length,2);
  answer(sent[1]);
  assert.ok(Math.abs(run("tracking.position(b)")-1510)<100);
  assert.equal(run("rankedPrediction(b,myStop()).src"),"bayes");
  // Rank by smooth density, count original mass, retain tied remote peaks.
  const levels=run("positionLevels({values:[6,2,0,6,4,1],mass:[27,14,0,27,29,3]})");
  assert.deepEqual(Array.from(levels),[5,3,1.5]);
  assert.deepEqual(Array.from(run("positionLevels({values:[1],mass:[1]})")),[.5,.5,.5]);
  // Every contour has a rear and front edge. Keep disjoint peaks separate
  // and clip both ends to the route, even when the median lies in the gap.
  const intervals=run("contourIntervals({first:0,width:10,values:[1,0,0,1]},.5,37)");
  assert.equal(JSON.stringify(intervals),"[[0,10],[30,37]]");
  const asymmetric=run("contourIntervals({first:2,width:10,values:[0,1,.75,0]},.5,100)");
  assert.equal(asymmetric[0][0],30);
  assert.ok(Math.abs(asymmetric[0][1]-48.333333)<1e-5);
  assert.match(run("tracking.key(b)"),/50%.*80%.*95%/);
  for(const frame of predict(sent[1]).frames){
    w.frame=frame;
    const cuts=run("positionLevels(window.frame)");
    assert.ok(cuts[0]>=cuts[1]&&cuts[1]>=cuts[2]&&cuts[2]>0);
    cuts.forEach((cut,i)=>{
      const included=frame.mass.reduce((sum,m,j)=>sum+(frame.values[j]>=cut?m:0),0);
      assert.ok(included+1e-6>=[.5,.8,.95][i]);
    });
  }
  run("renderHero(lastModel)");
  assert.match(w.document.getElementById("heroNext").textContent,/80% range/);
  change("trackingBands","off");change("trackingFixes",false);
  assert.equal(run("tracking.key(b)"),"");
  assert.equal(run("tracking.showFix(b)"),false);
  assert.equal(run("tracking.prediction(b,myStop()).src"),"bayes");
  assert.equal(w.localStorage.getItem("trackingBands"),"off");
  assert.equal(sent.length,2);
  run("DIR_GEN++");
  assert.equal(run("tracking.position(b)"),null);
  change("trackingMode","classic");
  assert.ok(worker.closed);
  w.Worker=undefined;
  change("trackingMode","bayes");
  assert.match(w.document.getElementById("trackingStatus").textContent,/Using Classic/);
  console.log("Harness passed");
}finally{w.close()}
