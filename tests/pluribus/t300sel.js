// v300: selecting a bus opens no card; the bottom leads with the clock time at my stop; every countdown (headline, bus
// labels, tooltip, details) is about the same stop and uses one minute rule; riding switches the headline to my
// getting-off stop. Fails on v299 (no #heroWhen, labels counted to the bus's own next stop, the card opened).
const assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
const html=require("../../tools/pluribus-page.js")().split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true});
const w=dom.window,run=c=>w.eval(c),txt=id=>w.document.getElementById(id).textContent.replace(/\s+/g," ").trim();
try{
  run(`setRoute([[32,35],[32.1,35]]);
    // N: the bus's next stop; K: my stop (boarding); H: where I get off
    stops=[{code:"A",name:"A",along:0,off:0},{code:"N",name:"Next",along:4300,off:500},{code:"K",name:"Karlebach",along:6000,off:700},
           {code:"M",name:"Middle",along:8000,off:900},{code:"H",name:"Harel",along:10500,off:1300}];
    window.now=Date.parse("2026-12-15T17:10:50+02:00"); Date.now=()=>now;
    MY_STOP="K"; TO_STOP="H"; snapshotBase=null; rides=[];
    window.fix=(t,a)=>({recorded_at_time:new Date(t).toISOString(),lat:32+a/111195,lon:35,_sn:{along:a,d:3}});
    // operator ETAs: 17:11:20 at its next stop, 17:12:40 at mine, 17:30:10 where I get off
    window.b={ref:"v",off:3,along:4000,sp:null,start:Date.parse("2026-12-15T17:00:00+02:00"),live:true,stale:false,delay:0,
      etas:[{code:"N",eta:now+30000},{code:"K",eta:now+110000},{code:"M",eta:now+900000},{code:"H",eta:now+1160000}]};
    b.r=fix(now-50000,4000); b.fx=[b.r];
    window.c={...b,ref:"w",along:7000,start:Date.parse("2026-12-15T16:50:00+02:00"),etas:[{code:"H",eta:now+800000}]};   // already past my stop
    c.r=fix(now-40000,7000); c.fx=[c.r];
    lastModel=[b,c];
    render=()=>{ renderHero(lastModel); renderBusDetails(lastModel); };`);

  // 1. One minute rule: the countdown agrees with the clock time beside it (17:12:40 at 17:10:50: "17:12", 2 min)
  assert.equal(run("minsTo(now+110000)"),2);
  assert.equal(run("inTxt(now+110000)"),"in 2 min");
  assert.equal(run("hm(now+110000)"),"17:12");

  // 2. Bus labels count down to my stop, not to the bus's own next stop
  assert.deepEqual(JSON.parse(run("JSON.stringify(busTag(b))")),{big:"2′",small:"17:12"},"label: minutes and clock time at my stop");
  assert.match(run("busTipHtml(b)"),/17:12.*in 2 min.*Karlebach/);
  // a bus past my stop shows no countdown, only its departure time
  assert.deepEqual(JSON.parse(run("JSON.stringify(busTag(c))")),{big:"16:50",small:""});

  // 3. No bus selected: the headline is the next bus at my stop, clock time large
  run("render()");
  assert.equal(txt("heroTxt"),"Karlebach"); assert.equal(txt("heroMin"),"17:12");
  assert.equal(txt("heroWhen"),"in 2 min");
  assert.match(txt("heroStop"),/^484 17:00 · GPS <1 min ago/,"evidence line: bus and GPS age");
  assert.doesNotMatch(txt("heroStop"),/on time/,"no schedule verdict beside the traffic delay");
  assert.equal(txt("heroAt"),"~17:30","my getting-off stop at the right");

  // 4. Selecting a bus opens no card; the bottom switches to that bus, with a Details button
  assert.equal(w.document.getElementById("busCard"),null,"there is no card any more");
  run("selectBus('v')");
  assert.equal(run("SEL_BUS"),"v");
  assert.equal(txt("heroMin"),"17:12"); assert.equal(txt("heroTxt"),"Karlebach");
  assert.ok(w.document.getElementById("s-bus").hidden,"details stay closed until asked for");
  assert.equal(txt("heroNext"),"Details");
  { const b0=w.document.getElementById("detBtn"); run("render()"); assert.equal(w.document.getElementById("detBtn"),b0,"a redraw keeps the same Details button, so a tap during it still lands"); }

  // 5. Details: my stops first (boarding, getting off), then the bus's next stops; one time per stop
  w.document.getElementById("detBtn").click();
  assert.equal(w.document.getElementById("s-bus").hidden,false);
  const rows=[...w.document.querySelectorAll("#busStops tr:not(.sep)")].map(r=>[...r.cells].map(c=>c.textContent.replace(/\s+/g," ").trim()).join(" | "));
  assert.match(rows[0],/^Karlebach · your stop \| 17:12 in 2 min$/);
  assert.match(rows[1],/^Harel · get off \| 17:30 in 20 min$/);
  assert.match(rows[2],/^Next \| 17:11 in 1 min$/);
  assert.ok(!rows.some(r=>/<1%|op\./.test(r)),"no low-probability lines or second source");
  assert.equal(txt("heroNext"),"Hide details");

  // 6. Riding: my location moves with the selected bus -> the headline is my arrival where I get off
  run(`window.now0=now; now-=90000; ME={lat:32+3600/111195,lon:35,acc:10,t:now}; rideCheck(); now=now0;
       ME={lat:32+4050/111195,lon:35,acc:10,t:now}; window.started=rideCheck(); render();`);
  assert.equal(run("started"),true,"moved 450 m in 90 s within 50 m of the bus");
  assert.equal(txt("heroTxt"),"Harel"); assert.equal(txt("heroMin"),"17:30");
  assert.equal(txt("heroWhen"),"in 20 min");
  assert.equal(w.document.getElementById("heroDot").className,"to");
  assert.deepEqual(JSON.parse(run("JSON.stringify(busTag(b))")),{big:"20′",small:"17:30"},"the ridden bus counts down to where I get off");
  assert.deepEqual(JSON.parse(run("JSON.stringify(busTag({...b,ref:'x'}))")),{big:"2′",small:"17:12"},"other buses still count to my stop");

  // 7. Not riding: standing at my stop while the bus is near is not riding
  run(`selectBus(null); selectBus('v'); meTrail.length=0;
       now-=60000; ME={lat:32+6000/111195,lon:35,acc:10,t:now}; rideCheck(); now=now0; ME={...ME,t:now}; window.started=rideCheck(); render();`);
  assert.equal(run("started"),false);
  assert.equal(txt("heroTxt"),"Karlebach");

  // 8. The selected bus passes my stop: riding as well (headline: where I get off)
  run("b.along=6100; render()");
  assert.equal(txt("heroTxt"),"Harel");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; }finally{w.close()}
