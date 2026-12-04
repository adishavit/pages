// v257: the Ministry timetable files (tools/timetable/build.py) answer Find and loading a line without Stride;
// without a file the app asks Stride as before.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/pages/pluribus/?line=480",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  run(`window.calls=[]; window.D=todayIL();
    const R=(ref,dir)=>({route:{line_ref:ref,route_short_name:"480",route_long_name:"תחנה א-תל אביב יפו<->תחנה ב-ירושלים-"+dir+"#",route_mkt:"10480",route_direction:String(dir),route_alternative:"#",agency_name:"אגד",route_type:"3"},
      stops:[[1,"20740","ת.רכבת","תל אביב יפו",32.08,34.79,0,0,1],[2,"25069","קיבוץ גלויות","תל אביב יפו",32.04,34.78,311,0,0],[3,"9999","מרכזית","ירושלים",31.79,35.2,3600,1,0]],
      tables:[[[21600,3900,1401],[23400,3900,1402]]],days:{[D]:0}});
    window.FILE={line:"480",routes:[R(7020,1),R(7023,2)]};
    getJSON=async(label,url)=>{ calls.push(url); if(url.includes("/tt/l/480.json")) return FILE; throw Error("no network: "+label); };`);
  // Find: one timetable file, no Stride
  run(`openPicker(true); $("lineIn").value="480"; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(run(`$("lineOpts").querySelectorAll(".opt").length`),2,run(`$("lineOpts").textContent`));
  assert.equal(run("calls.length"),1,"one request: "+run("JSON.stringify(calls)"));
  assert.match(run("calls[0]"),/\/pages\/pluribus\/tt\/l\/480\.json$/,"next to the page");
  // loading the line: directions, trips and stops from the same file
  run(`useBuiltin(); LINE="480";`);
  assert.equal(await run("loadLine(7020)"),true,run("LOG.slice(-5).join(' | ')"));
  assert.equal(run("REF"),7020); assert.equal(run("rides.length"),2);
  assert.equal(run("stops.map(s=>s.code+':'+s.off).join(',')"),"20740:0,25069:311,9999:3600");
  assert.equal(run("stops[2].pu"),1,"no boarding at the last stop, as published");
  const start=run("Date.parse(rides[0].start_time)"), want=run("ilMidnight(D)")+21600000;
  assert.equal(start,want,"06:00 Israel time");
  assert.equal(run("new Date(rides[0].start_time).toLocaleString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:TZ})"),"06:00");
  assert.equal(run("jnum(rides[1].journey_ref)"),"1402","trip number matches the live feed's journey ref");
  assert.equal(run("calls.filter(u=>!u.includes('/tt/')).length"),0,"no Stride call");
  // a line without a file: Stride, as before
  run(`calls.length=0; getJSON=async(label,url)=>{ calls.push(url); if(url.includes("/tt/")) throw Error("404"); return []; };
    $("lineIn").value="9998"; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.ok(run("calls.some(u=>u.includes('gtfs_routes/list?route_short_name=9998'))"),"asked Stride");
  // a failed file fetch is asked again next time, not remembered for the session
  run(`window.failTT=true; calls.length=0; getJSON=async(label,url)=>{ calls.push(url); if(url.includes("/tt/l/72.json")){ if(failTT) throw Error("timeout");
      return {line:"72",routes:[{...FILE.routes[0],route:{...FILE.routes[0].route,line_ref:7272,route_short_name:"72"}}]}; } return []; };
    $("lineIn").value="72"; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.match(run(`$("lineOpts").textContent`),/No line 72/,"file down and Stride empty");
  run(`failTT=false; calls.length=0; $("lineForm").dispatchEvent(new Event("submit",{cancelable:true}));`);
  await new Promise(r=>setTimeout(r,50));
  assert.ok(run("calls.some(u=>u.includes('/tt/l/72.json'))"),"asked for the file again: "+run("JSON.stringify(calls)"));
  assert.equal(run(`$("lineOpts").querySelectorAll(".opt").length`),1,"and used it");
  assert.ok(!run("calls.some(u=>u.includes('gtfs_routes'))"),"not Stride");
  // a day the file does not cover (it starts on the day it was built): Stride, e.g. yesterday's directions
  run(`calls.length=0; window.FILE2={line:"55",first:todayIL(),last:todayIL(),routes:[]};
    getJSON=async(label,url)=>{ calls.push(url); if(url.includes("/tt/l/55.json")) return FILE2; return []; };`);
  await run(`getPages("routes-y",routesUrl(dayIL(-1),"55"))`);
  assert.ok(run("calls.some(u=>u.includes('gtfs_routes/list?route_short_name=55'))"),"yesterday from Stride: "+run("JSON.stringify(calls)"));
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
