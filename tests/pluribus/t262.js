// v262: a line that does not run today (484 on Fridays) is not "Timetable unavailable. Retrying…": its stops from the
// next day it runs, "No 484 service today" and the first bus of that day.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/pages/pluribus/?line=484",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`window.T=todayIL(); window.N=dayIL(2);
    const R=(ref,dir)=>({route:{line_ref:ref,route_short_name:"484",route_long_name:"א-תל אביב יפו<->ב-מבשרת ציון-"+dir+"#",route_mkt:"11484",route_direction:String(dir),route_alternative:"#",agency_name:"אקסטרה",route_type:"3"},
      stops:[[1,"20740","א","תל אביב יפו",32.08,34.79,0,0,1],[2,"2454","ב","מבשרת ציון",31.8,35.15,2700,1,0]],tables:[[[23400,2700,77]]],days:{[N]:0}});
    window.FILE={line:"484",first:T,last:dayIL(13),routes:[R(19094,2),R(19095,1)]};
    getJSON=async(label,url)=>{ if(url.includes("/tt/l/484.json")) return FILE; return []; };   // Stride: nothing either
    useBuiltin(); LINE="484";`);
  assert.equal(await run("loadLine(19094)"),true,"loads: "+run("LINE_FAIL")+" | "+run("LOG.slice(-4).join(' | ')"));
  assert.equal(run("rides.length"),0,"no trips today"); assert.equal(run("NO_SERVICE"),run("N"));
  assert.equal(run("stops.length"),2,"stops from the next day it runs");
  run("lastModel=[]; renderHero()");
  const txt=run(`document.getElementById("hero").textContent`);
  assert.match(txt,/No 484 service today/,txt); assert.doesNotMatch(txt,/unavailable|Loading/);
  await new Promise(r=>setTimeout(r,50)); run("renderHero(lastModel)");   // the next day's first bus (looked up in the background)
  assert.match(run(`document.getElementById("hero").textContent`),/First bus on \w+: 06:30/);
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
