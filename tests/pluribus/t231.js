// v231 fixes: direction switch picks the variant that runs back; a first-stage snapshot keeps congestion + shimmer;
// a hanging Stride never holds the first stage (live ETAs go out after POS_WAIT_MS).
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8")
  .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="https://snap.test/v1"');
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=19",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  // 1) line 19's variants (Stride, 2026-11-30): never the 12-stop short variant, never the same direction
  w.R=JSON.stringify([[10802,"1","א","כניסה ראשית/הדסה עין כרם-ירושלים<->מסוף הר הצופים/מרטין בובר-ירושלים-1א"],[10803,"1","ד","דולצ'ין/קוליץ-ירושלים<->מסוף הר הצופים/מרטין בובר-ירושלים-1ד"],[10804,"2","#","מסוף הר הצופים/בנימין מזר-ירושלים<->כניסה ראשית/הדסה עין כרם-ירושלים-2#"],[10806,"2","ב","מסוף גילה/המרגלית-ירושלים<->כניסה ראשית/הדסה עין כרם-ירושלים-2ב"],[10807,"2","ד","צומת פת/גולומב-ירושלים<->כניסה ראשית/הדסה עין כרם-ירושלים-2ד"]]);
  run(`routeOpts=JSON.parse(R).map(([line_ref,route_direction,route_alternative,route_long_name])=>({line_ref,route_direction,route_alternative,route_long_name,route_mkt:"15019",agency_name:"A"})); TWINS=[];
    window.pick=ref=>{ route=routeOpts.find(r=>r.line_ref===ref); REF=ref; return dirPick().line_ref; };`);
  assert.equal(run("pick(10803)"),10804); assert.equal(run("pick(10802)"),10804); assert.equal(run("pick(10804)"),10802);
  assert.equal(run("pick(10807)"),10802);

  // 2) a first-stage snapshot (no traffic) keeps the congestion shown and the loading shimmer's state
  run(`useBuiltin(); layoutRoute(); render=()=>{};
    prof={C:100,n:2,pace:[.1,.1],conf:[1,1],plan:[.1,.1],nv:[3,3],mt:[Date.now(),Date.now()],tRef:Date.now()}; probeAt=0; probeState="off";
    window.snap=(stage,id,profile)=>({schema:1,stage,line:String(LINE),ref:String(REF),asOf:Date.now(),id,rows:[],arrivals:[],live:[],
      road:routePts.map(p=>[...p]),probeState:profile?"ok":"off",probeInfo:"",liveState:"ok",profile});
    applySnapshot(snap("buses","b1",null));`);
  assert.ok(run("prof&&prof.n===2"),"first stage erased the congestion");
  assert.equal(run("probeAt"),0,"first stage stopped the loading shimmer");
  run(`applySnapshot(snap("full","f1",{C:100,n:3,pace:[.1,.1,.1],conf:[1,1,1],plan:[.1,.1,.1],nv:[3,3,3],mt:[1,1,1],tRef:Date.now()}))`);
  assert.equal(run("prof.n"),3); assert.ok(run("probeAt>0"));

  // 3) Stride hangs: the first stage goes out with the live ETAs after POS_WAIT_MS; positions join later
  run(`snapshotBase=""; sharedRoute=null; vehicles.clear(); liveEta.clear(); road=[[32,35],[32.01,35.01]];
    window.stages=[]; window.releaseStride=null;
    fetchStride=()=>new Promise(r=>releaseStride=r);
    fetchLive=async()=>{ liveEta.set("bus7",new Map([["100",Date.now()+60000]])); return []; };
    readTraffic=async()=>({rows:[],failed:0,areas:0}); loadStopZones=async()=>{}; loadTracedRoad=async()=>{}; strideGet=async()=>[];
    window.stepDone=produceStep(s=>stages.push([s,Date.now()]));`);
  const t0=Date.now();
  while(!run("stages.some(s=>s[0]==='buses')")&&Date.now()-t0<12000) await new Promise(r=>setTimeout(r,100));
  const waited=Date.now()-t0;
  assert.ok(run("stages.some(s=>s[0]==='buses')"),"no first stage while Stride hangs");
  assert.ok(waited>=5000&&waited<9000,"first stage after "+waited+" ms");
  assert.ok(!run("stages.some(s=>s[0]==='full')"));
  run("releaseStride([])"); await run("stepDone");
  assert.ok(run("stages.some(s=>s[0]==='full')"));
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
