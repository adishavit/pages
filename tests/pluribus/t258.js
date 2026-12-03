// v258: direction chevrons are drawn below the delay badges (they covered "+7 min" on 154, 3 Dec); with the Worker's
// picture the app re-reads every minute even with no bus on the road (187's first bus showed up after 3 min).
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=187",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
try{
  // the map needs Leaflet (not in this harness): read the panes' stacking from the page source
  const z=p=>+(html.match(new RegExp(`createPane\\("${p}"\\)(?:;\\s*\\w+)?\\.style\\.zIndex=(\\d+)`))||[])[1];
  assert.ok(z("chevPane")<z("warnPane"),"chevrons below delay badges: "+z("chevPane")+" vs "+z("warnPane"));
  assert.ok(z("chevPane")>400,"still above the route lines");
  run(`lastModel=[]; okCount=1; MY_STOP=""; snapshotBase="https://snap.test/v1";`);
  assert.equal(run("pollInterval()"),60000,"Worker picture, no bus: every minute");
  run(`snapshotBase="";`);
  assert.equal(run("pollInterval()"),180000,"producing here, no bus: the slow poll saves Stride requests");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); }
