// v256: Find shows a line even when today's timetable is not published yet (Stride loads a day's GTFS late: at
// 00:10 on 3 Dec, 480 had 0 routes for 3 Dec and 8 for 2 Dec) or the line does not run today. It falls back to
// yesterday, then the same weekday a week ago, and says so; while it searches, it says "Searching…".
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=19",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`window.asked=[]; window.release=null; window.routes={};
    window.mkRoute=(d,ref)=>({id:ref*10,line_ref:ref,route_short_name:"480",route_long_name:"תחנה-ירושלים<->תחנה-תל אביב יפו-1#",route_mkt:"1",route_direction:"1",route_alternative:"#",agency_name:"אגד",date:d});
    routes[dayIL(-1)]=[mkRoute(dayIL(-1),7020),mkRoute(dayIL(-1),7023)];
    getPages=async(label,url)=>{ const d=(url.match(/date_from=([0-9-]+)/)||[])[1]; asked.push(d);
      if(d===todayIL()) await new Promise(r=>window.release=r);   // today's answer is slow, then empty
      return routes[d]||[]; };
    openPicker(true); $("lineIn").value="480"; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,20));
  assert.match(run(`$("lineOpts").textContent`),/Searching/,"says it is searching while the answer is slow");
  run(`release()`); await new Promise(r=>setTimeout(r,50));
  const txt=run(`$("lineOpts").textContent`), n=run(`$("lineOpts").querySelectorAll(".opt").length`);
  assert.equal(n,2,"both directions shown from yesterday's timetable: "+txt);
  assert.match(txt,/timetable/i,"says today's timetable is not published yet");
  assert.equal(run("JSON.stringify(asked)"),JSON.stringify([run("todayIL()"),run("dayIL(-1)")]),"today, then yesterday: "+run("JSON.stringify(asked)"));
  // not on yesterday either (e.g. a weekday line on Sunday): the same weekday a week ago
  run(`asked.length=0; delete routes[dayIL(-1)]; routes[dayIL(-7)]=[mkRoute(dayIL(-7),7020)]; getPages=async(l,url)=>{ const d=url.match(/date_from=([0-9-]+)/)[1]; asked.push(d); return routes[d]||[]; };
    $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(run(`$("lineOpts").querySelectorAll(".opt").length`),1,"found a week back");
  // a line that does not exist at all still says so
  run(`asked.length=0; routes={}; $("lineIn").value="9999"; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(run(`$("lineOpts").querySelectorAll(".opt").length`),0);
  assert.match(run(`$("lineOpts").textContent`),/No line 9999/);
  // loading the line in daytime with today's timetable still missing: yesterday's directions, the same weekday's
  // trips shifted to today (not yesterday's, which are all in the past)
  run(`useBuiltin(); window.RealDate=Date; window.Date=class extends RealDate{ constructor(...a){super(...(a.length?a:["2026-12-03T08:00:00Z"]));} static now(){return RealDate.parse("2026-12-03T08:00:00Z");} };
    window.wk=new Date("2026-11-26T09:00:00Z").toISOString();
    getPages=async label=>label==="routes-2026-12-02"?[{id:2,line_ref:19095}]:label==="routes-2026-11-26"?[{id:7,line_ref:19095}]:
      label==="rides"?[{id:4,start_time:"2026-12-02T09:00:00Z"}]:label==="rides-2026-11-26"?[{id:9,start_time:wk}]:
      label==="stops"?[0,1].map(i=>({stop_sequence:i+1,gtfs_stop__code:2454+i,gtfs_stop__lat:32+i*.01,gtfs_stop__lon:35,arrival_time:new Date(100000*i).toISOString()})):[];`);
  assert.equal(await run("loadLine(19095)"),true,"loads from yesterday's directions");
  assert.equal(run("rides[0].start_time"),"2026-12-03T09:00:00.000Z","the same weekday's trip, shifted to today");
  run("window.Date=RealDate; clearTimeout(lineRetryT);");
  // overnight (00:55, 3 Dec, as Stride was): no routes for today, yesterday's trips have no times: the same weekday a
  // week back, shifted (before, the line failed with "No published departure times" until morning)
  run(`window.Date=class extends RealDate{ constructor(...a){super(...(a.length?a:["2026-12-02T22:55:00Z"]));} static now(){return RealDate.parse("2026-12-02T22:55:00Z");} };
    getPages=async label=>label==="routes-2026-12-02"?[{id:2,line_ref:19095}]:label==="routes-2026-11-26"?[{id:7,line_ref:19095}]:
      label==="rides"?[]:label==="rides-2026-11-26"?[{id:9,start_time:"2026-11-26T22:30:00Z"}]:
      label==="stops"?[0,1].map(i=>({stop_sequence:i+1,gtfs_stop__code:2454+i,gtfs_stop__lat:32+i*.01,gtfs_stop__lon:35,arrival_time:new Date(100000*i).toISOString()})):[];`);
  assert.equal(await run("loadLine(19095)"),true,"overnight without yesterday's times: "+run("LINE_FAIL"));
  assert.equal(run("rides[0].start_time"),"2026-12-03T22:30:00.000Z");
  run("window.Date=RealDate; clearTimeout(lineRetryT);");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
