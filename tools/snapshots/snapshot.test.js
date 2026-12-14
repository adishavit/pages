const assert=require("node:assert/strict");
const test=require("node:test");
const fs=require("node:fs");
const path=require("node:path");
const {JSDOM}=require("jsdom");
const {createService}=require("./service");
const {createModel}=require("./model.generated.cjs");
test("100 readers share each paginated position read, get one first answer, then the full picture",async()=>{
  const now=Date.now(), iso=ms=>new Date(ms).toISOString(), offsets=[], windows=new Map();
  const stops=[0,1,2].map(i=>({stop_sequence:i+1,gtfs_stop__code:100+i,gtfs_stop__name:"Stop "+i,
    gtfs_stop__city:"Test",gtfs_stop__lat:32,gtfs_stop__lon:34+.01*i,arrival_time:iso(now+i*120000)}));
  async function upstream(url){
    const u=new URL(url);
    let rows=[];
    if(u.pathname.includes("gtfs_routes/list")) rows=[{id:1,line_ref:19094,route_short_name:"484",route_long_name:"A-X<->B-X-1"}];
    else if(u.pathname.includes("gtfs_rides/list")) rows=[{id:2,start_time:iso(now-300000)}];
    else if(u.pathname.includes("gtfs_ride_stops")) rows=stops;
    else if(u.pathname.includes("osrm")) rows={code:"Ok",routes:[{distance:2000,geometry:{coordinates:stops.map(s=>[s.gtfs_stop__lon,s.gtfs_stop__lat])}}]};
    else if(u.searchParams.has("siri_routes__line_ref")){
      const offset=Number(u.searchParams.get("offset")); offsets.push(offset);
      const w=u.searchParams.get("recorded_at_time_from"); windows.set(w,[...(windows.get(w)||[]),offset]);
      rows=Array.from({length:offset?1:500},(_,i)=>({id:offset+i,lat:32,lon:34+.004*(offset+i)/500,
        siri_ride__vehicle_ref:"42",siri_ride__scheduled_start_time:iso(now-300000),
        recorded_at_time:iso(now-180000+(offset+i)*310)}));
    }else if(u.searchParams.has("lat__greater_or_equal")){
      assert.ok(Number(u.searchParams.get("lat__lower_or_equal"))<32.01);
      assert.ok(Number(u.searchParams.get("lon__greater_or_equal"))>33.99);
    }else if(/^\/\d+$/.test(u.pathname)) rows={timestamp:iso(now),visits:{}};
    return Response.json(rows);
  }
  const service=createService((line,ref)=>createModel(line,ref,upstream));
  try{
    const snapshots=await Promise.all(Array.from({length:100},()=>service.read("484","19094")));
    assert.equal(new Set(snapshots.map(s=>s.id)).size,1);        // one shared first answer
    assert.equal(snapshots[0].stage,"buses");
    assert.equal(snapshots[0].rows.length,501);
    await new Promise(r=>setTimeout(r,100));                       // traffic + predictions follow
    const full=await service.read("484","19094");
    assert.equal(full.stage,"full");
    // the last 30 minutes, then the older history: each read once for all 100 readers, both paginated
    assert.equal(windows.size,2);
    for(const pages of windows.values()) assert.deepEqual(pages,[0,500]);
    const payload=JSON.stringify(full);
    assert.equal(JSON.parse(payload).rows.length,501);
    assert.match(JSON.parse(payload).probeInfo,/0 failed/);
    const app=require("../pluribus-page.js")();
    const html=app.slice(0,app.lastIndexOf("// ---------- start ----------"))
      .replace('name="pluribus-snapshots" content=""','name="pluribus-snapshots" content="/snapshot/v1"')+"</script>";
    const clocks=[];
    for(const learned of [false,true]){
      const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously"});
      try{
        dom.window.payload=JSON.parse(payload);
        dom.window.eval('drawStops=layoutRoute;stops=[0,1,2].map(i=>({code:String(100+i),lat:32,lon:34+.01*i,off:i*120}));applySnapshot(payload)');
        if(learned) dom.window.eval('methodRank=()=>{throw Error("client reranked published ETA")}');
        const prediction=dom.window.eval('rankedPrediction({ref:"42"},stops[2])');
        assert.ok(Number.isFinite(prediction.t)); clocks.push(prediction.t);
      }finally{dom.window.close();}
    }
    assert.equal(clocks[0],clocks[1]);
  }finally{service.close();}
});
test("a cold route returns real road geometry before GPS, then publishes GPS while the live ETA feed is pending",{timeout:5000},async()=>{
  let releasePositions,releaseLive;
  const positions=new Promise(r=>{releasePositions=r;}), live=new Promise(r=>{releaseLive=r;});
  const now=Date.now(), iso=t=>new Date(t).toISOString();
  const coords=[[34,32],[34.005,32.003],[34.01,32]];
  const stops=[0,2].map((j,i)=>({stop_sequence:i+1,gtfs_stop__code:100+i,gtfs_stop__name:"S"+i,gtfs_stop__city:"Test",
    gtfs_stop__lat:32,gtfs_stop__lon:coords[j][0],arrival_time:iso(now+i*120000)}));
  async function upstream(url){
    const u=new URL(url);
    if(u.pathname.includes("gtfs_routes/list")) return Response.json([{id:1,line_ref:19094,route_short_name:"484"}]);
    if(u.pathname.includes("gtfs_rides/list")) return Response.json([{id:2,start_time:iso(now)}]);
    if(u.pathname.includes("gtfs_ride_stops")) return Response.json(stops);
    if(u.pathname.includes("osrm")) return Response.json({code:"Ok",routes:[{distance:1250,geometry:{coordinates:coords}}]});
    if(u.searchParams.has("siri_routes__line_ref")) return Response.json(await positions);
    if(u.pathname === "/"+Number(u.pathname.slice(1))) return Response.json(await live);
    return Response.json([]);
  }
  const model=createModel("484","19094",upstream);
  let stage; const first=new Promise(r=>{stage=r;});
  let buses; const second=new Promise(r=>{buses=r;});
  const done=model.read(s=>{if(s.stage==="route") stage(s); if(s.stage==="buses") buses(s);});
  try{
    const route=await first;
    assert.deepEqual(route.road,coords.map(([x,y])=>[y,x]));
    releasePositions([{id:1,lat:32,lon:34,recorded_at_time:iso(now),siri_ride__vehicle_ref:"42"}]);
    assert.equal((await second).rows.length,1);
  }finally{releasePositions([]);releaseLive({visits:{}});await done;model.close();}
});
test("failed refresh preserves original timestamps, backs off, and turns stale",async()=>{
  let time=1000000, calls=0, closed=0;
  const service=createService(()=>({async read(){if(++calls>1) throw Error("offline");return {asOf:time};},close(){closed++;}}),()=>time);
  await service.read("1","2"); time+=61000;
  assert.equal((await service.read("1","2")).asOf,1000000);
  await service.read("1","2"); assert.equal(calls,2);
  time+=120000;                                              // past MAX_AGE, refresh failing: the old picture, marked stale
  const stale=await service.read("1","2"); assert.equal(stale.stage,"stale"); assert.equal(stale.asOf,1000000);
  time+=610000; service.sweep(); assert.equal(closed,1);
});

test("overlapping routes share pagination but keep their own exact positions",async()=>{
  const {createTrafficStore}=require("./traffic");
  const calls=[];
  const points=Array.from({length:1003},(_,i)=>({id:i+1,lat:32,lon:i===0?34:i===1002?34.03:34.015}));
  let now=1800000000000;
  const store=createTrafficStore(async url=>{
    const q=new URL(url).searchParams, offset=Number(q.get("offset"));
    calls.push(offset);
    const visible=points.filter(p=>p.lon>=Number(q.get("lon__greater_or_equal")) && p.lon<=Number(q.get("lon__lower_or_equal")));
    return Response.json(visible.slice(offset,offset+1000));
  },()=>now);
  const a=[[31.99,34,32.01,34.02]], b=[[31.99,34.01,32.01,34.03]];
  const win=()=>({from:now-900000,to:now+300000});
  await store.collect("484",a,win());
  await store.collect("480",b,win());
  now+=300000; calls.length=0;
  const [first,second]=await Promise.all([store.collect("484",a,win()),store.collect("480",b,win())]);
  assert.deepEqual(calls,[0,1000]);
  assert.deepEqual(first.rows.map(p=>p.id),points.slice(0,-1).map(p=>p.id));
  assert.deepEqual(second.rows.map(p=>p.id),points.slice(1).map(p=>p.id));
  assert.equal(first.failed+second.failed,0);
});
test("a failed second page never publishes a partial area",async()=>{
  const {createTrafficStore}=require("./traffic");
  const points=Array.from({length:1000},(_,i)=>({id:i,lat:32,lon:34}));
  const store=createTrafficStore(async url=>new URL(url).searchParams.get("offset")==="0"
    ?Response.json(points):new Response(null,{status:503}));
  const result=await store.collect("484",[[31.99,33.99,32.01,34.01]],{from:Date.now()-900000,to:Date.now()+300000});
  assert.equal(result.failed,1);
  assert.deepEqual(result.rows,[]);
});

test("staged refresh: first stage answered before the full picture; a running refresh never delays a recent one",async()=>{
  let time=1000000, release;
  const model={async read(publish){
    publish({asOf:time,stage:"buses",id:"b"+time});
    await new Promise(r=>release=r);
    return {asOf:time,stage:"full",id:"f"+time};
  },close(){}};
  const service=createService(()=>model,()=>time);
  const first=await service.read("1","2");
  assert.equal(first.stage,"buses");                       // answered without waiting for traffic
  release(); await new Promise(r=>setImmediate(r));
  assert.equal((await service.read("1","2")).stage,"full");
  time+=61000;                                              // stale: a new refresh starts and hangs
  const model2read=model.read; let hung=false;
  model.read=async()=>{ hung=true; await new Promise(()=>{}); };
  const t0=Date.now(), old=await service.read("1","2");
  assert.ok(hung); assert.equal(old.id,"f1000000");         // the recent picture, at once
  assert.ok(Date.now()-t0<100);
  model.read=model2read; service.close();
});

test("a line's setup survives eviction: a new instance with the same storage refetches no timetable or road",async()=>{
  const now=Date.now(), iso=ms=>new Date(ms).toISOString(), seen=[];
  const stops=[0,1,2].map(i=>({stop_sequence:i+1,gtfs_stop__code:100+i,gtfs_stop__name:"Stop "+i,
    gtfs_stop__city:"Test",gtfs_stop__lat:32,gtfs_stop__lon:34+.01*i,arrival_time:iso(now+i*120000)}));
  async function upstream(url){
    const u=new URL(url); seen.push(u.pathname.replace(/\/osrm\/.*/,"/osrm"));
    let rows=[];
    if(u.pathname.includes("gtfs_routes/list")) rows=[{id:1,line_ref:19094,route_short_name:"484",route_long_name:"A-X<->B-X-1"}];
    else if(u.pathname.includes("gtfs_rides/list")) rows=[{id:2,start_time:iso(now-300000)}];
    else if(u.pathname.includes("gtfs_ride_stops")) rows=stops;
    else if(u.pathname.includes("osrm")) rows={code:"Ok",routes:[{distance:2000,geometry:{coordinates:stops.map(s=>[s.gtfs_stop__lon,s.gtfs_stop__lat])}}]};
    else if(u.pathname.includes("gtfs_stops/list")) rows=[{lat:32,lon:34.005}];
    else if(/^\/\d+$/.test(u.pathname)) rows={timestamp:iso(now),visits:{}};
    return Response.json(rows);
  }
  const db=new Map(), kv={get:(k,t)=>{const e=db.get(k); return e&&e.x>t?JSON.parse(e.v):null;},put:(k,v,x)=>db.set(k,{v:JSON.stringify(v),x})};
  const a=createModel("484","19094",upstream,undefined,kv); await a.read(); await new Promise(r=>setTimeout(r,50)); a.close();   // background: stop zones
  const setup=p=>/gtfs_|osrm/.test(p);
  assert.ok(seen.some(setup));
  seen.length=0;
  const b=createModel("484","19094",upstream,undefined,kv); const snap=await b.read(); b.close();
  assert.deepEqual(seen.filter(setup),[]);                  // timetable and road from storage
  assert.equal(snap.road.length,3);
});

test("after a deploy, a fresh snapshot of the previous version is served at once but refreshed",async()=>{
  let time=5000000, reads=0;
  const make=()=>({async read(publish){ reads++; const v={asOf:time,stage:"full",id:"v2/1/"+time}; publish(v); return v; },close(){}});
  make.version="v2";
  const stored=new Map([["route/1/2",{asOf:time-1000,stage:"full",id:"v1/1/x"}]]);
  const service=createService(make,()=>time,{get:k=>stored.get(k)||null,put:(k,v)=>stored.set(k,v)});
  const first=await service.read("1","2");
  assert.equal(first.id,"v1/1/x");            // no wait for the new version
  await new Promise(r=>setImmediate(r));
  assert.equal(reads,1);
  assert.equal((await service.read("1","2")).id,"v2/1/"+time);
  service.close();
});

test("a traffic read is shared for a minute, not for the rest of its 5-min window",async()=>{
  const {createTrafficStore}=require("./traffic");
  let time=Date.UTC(2026,10,30,10,0,10), reads=0;
  const upstream=async()=>{ reads++; return Response.json([]); };
  const store=createTrafficStore(upstream,()=>time);
  const window={from:time-15*60000,to:time+290000}, box=[31.7,35.1,31.8,35.2];
  await store.collect("a",[box],window);
  time+=30000; await store.collect("b",[box],window);
  assert.equal(reads,1);                                   // second route within a minute: shared
  time+=60000; await store.collect("c",[box],window);
  assert.equal(reads,2);                                   // later in the window: read again
});
test("a new line's areas are read up to 8 at a time (3 at a time made congestion wait 40-90 s)",async()=>{
  const {createTrafficStore}=require("./traffic");
  let open=0, most=0;
  const store=createTrafficStore(async()=>{ open++; most=Math.max(most,open); await new Promise(r=>setTimeout(r,20)); open--; return Response.json([]); },()=>1800000000000);
  const boxes=Array.from({length:16},(_,i)=>[31+i*0.2,34,31.05+i*0.2,34.05]);   // 16 separate areas, like line 601
  const r=await store.collect("601",boxes,{from:1800000000000-1800000,to:1800000000000});
  assert.equal(r.areas,16); assert.equal(r.failed,0);
  assert.equal(most,8);
});
test("collect reports its timing: areas read, pages, the longest wait for a slot and the slowest read",async()=>{
  const {createTrafficStore}=require("./traffic");
  let t=1800000000000;
  const store=createTrafficStore(async()=>{ await new Promise(r=>setTimeout(r,5)); return Response.json([]); },()=>t);
  const boxes=Array.from({length:10},(_,i)=>[31+i*0.2,34,31.05+i*0.2,34.05]);
  const r=await store.collect("x",boxes,{from:t-1800000,to:t});
  assert.equal(r.timing.areas,10); assert.equal(r.timing.read,10); assert.equal(r.timing.pages,10);
  assert.ok(r.timing.maxWaitMs>=0&&r.timing.maxReadMs>=0);
  const again=await store.collect("x",boxes,{from:t-1800000,to:t});
  assert.equal(again.timing.read,0,"reused within a minute: nothing read");
});
test("a slow area does not hold up a line's congestion: answered areas make the picture, the late one is read again",async()=>{
  const {createTrafficStore}=require("./traffic");
  let t=1800000000000, hang=true, reads=0;
  const slow=[31.9,34,31.95,34.05], quick=[31,34,31.05,34.05];
  const store=createTrafficStore(async url=>{ reads++;
    const q=new URL(url).searchParams, south=Number(q.get("lat__greater_or_equal"));
    if(south===slow[0]&&hang){ await new Promise(r=>setTimeout(r,300)); }
    return Response.json([{id:south===slow[0]?2:1,lat:south+0.01,lon:34.01}]);
  },()=>t,null,50);
  const window={from:t-1800000,to:t};
  const first=await store.collect("947",[quick,slow],window);
  assert.equal(first.failed,1); assert.equal(first.timing.late,1);
  assert.deepEqual(first.rows.map(r=>r.id),[1]);           // published without the slow area
  await new Promise(r=>setTimeout(r,350));                 // the slow read finishes in the background
  const before=reads; hang=false;
  const second=await store.collect("947",[quick,slow],window);
  assert.equal(second.failed,0);
  assert.deepEqual(second.rows.map(r=>r.id),[1,2]);
  assert.equal(reads,before,"both areas reused from the first refresh");
});
test("positions come from the raw minute feed, ~1 min old, not Stride's (10-13 min behind on weekdays)",async()=>{
  const zlib=require("node:zlib"), {createRawFeed}=require("./rawfeed");
  let now=Date.parse("2026-12-03T10:00:40Z"); const asked=[];
  const minute=(m,veh,lat,next)=>zlib.brotliCompressSync(Buffer.from(JSON.stringify({Siri:{ServiceDelivery:{StopMonitoringDelivery:[{MonitoredStopVisit:[
    {RecordedAtTime:new Date(m+10000).toISOString(),MonitoredVehicleJourney:{LineRef:19094,VehicleRef:veh,OriginAimedDepartureTime:"2026-12-03T09:40:00+02:00",
      VehicleLocation:{Latitude:lat,Longitude:35.1},MonitoredCall:{StopPointRef:next,DistanceFromStop:120}}},
    {RecordedAtTime:new Date(m+10000).toISOString(),MonitoredVehicleJourney:{LineRef:999,VehicleRef:"x",VehicleLocation:{Latitude:31,Longitude:35}}}]}]}}})));
  const feed=createRawFeed(async url=>{ asked.push(url); const m=Date.parse(url.replace(/^.*\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)\.br$/,"$1-$2-$3T$4:$5:00Z"));
    return m===Date.parse("2026-12-03T10:00:00Z")?new Response(minute(m,"b1",31.8,"2454")):new Response(null,{status:404}); },()=>now);
  const rows=await feed.rows([19094]);
  assert.equal(asked.length,1,"one file for every line"); assert.match(asked[0],/\/2026\/12\/03\/10\/00\.br$/);
  assert.equal(rows.length,1); assert.equal(rows[0].siri_ride__vehicle_ref,"b1"); assert.equal(rows[0].next_stop_code,"2454");
  assert.equal(rows[0].recorded_at_time,"2026-12-03T10:00:10.000Z");
  assert.equal((await feed.rows([999])).length,1,"other lines from the same file, no new read"); assert.equal(asked.length,1);
  now+=10*60000;   // nothing newer online for 10 min: not usable (the model falls back to Stride)
  assert.equal(await feed.rows([19094]),null);
});
test("the model takes positions from the raw feed; Stride only for the first half hour of trail; Stride again when the feed is down",async()=>{
  const now=Date.now(), iso=ms=>new Date(ms).toISOString(); let strideReads=0;
  const stops=[0,1,2].map(i=>({stop_sequence:i+1,gtfs_stop__code:100+i,gtfs_stop__name:"Stop "+i,gtfs_stop__city:"Test",gtfs_stop__lat:32,gtfs_stop__lon:34+.01*i,arrival_time:iso(now+i*120000)}));
  async function upstream(url){
    const u=new URL(url); let rows=[];
    if(u.pathname.includes("/tt/")) return new Response(null,{status:404});
    if(u.pathname.includes("gtfs_routes/list")) rows=[{id:1,line_ref:19094,route_short_name:"484",route_long_name:"A-X<->B-X-1"}];
    else if(u.pathname.includes("gtfs_rides/list")) rows=[{id:2,start_time:iso(now-300000)}];
    else if(u.pathname.includes("gtfs_ride_stops")) rows=stops;
    else if(u.pathname.includes("osrm")) rows={code:"Ok",routes:[{distance:2000,geometry:{coordinates:stops.map(s=>[s.gtfs_stop__lon,s.gtfs_stop__lat])}}]};
    else if(u.searchParams.has("siri_routes__line_ref")){ strideReads++;
      rows=[{id:7,lat:32,lon:34.001,siri_ride__vehicle_ref:"old",siri_ride__scheduled_start_time:iso(now-1200000),recorded_at_time:iso(now-720000)}]; }
    else if(/^\/\d+$/.test(u.pathname)) rows={timestamp:iso(now),visits:{}};
    return Response.json(rows);
  }
  let up=true;
  const raw={async rows(){ return up?[{id:"R:b1:"+(now-40000),recorded_at_time:iso(now-40000),lat:32,lon:34.012,siri_ride__vehicle_ref:"b1",
    siri_ride__scheduled_start_time:iso(now-300000),next_stop_code:"102"},{id:"R:b2:"+(now-30000),recorded_at_time:iso(now-30000),lat:32,lon:34.0001,
    siri_ride__vehicle_ref:"b2",siri_ride__scheduled_start_time:iso(now+60000),next_stop_code:"100"}]:null; }};
  const model=createModel("484","19094",upstream,undefined,null,raw);
  const snap=await model.read(); await new Promise(r=>setTimeout(r,30));
  const ids=new Set(snap.rows.map(r=>r.id));
  assert.ok(ids.has("R:b1:"+(now-40000)),"the raw feed's fresh position is in the picture");
  assert.equal(snap.rows.find(r=>r.siri_ride__vehicle_ref==="b2").next_stop_code,"100","the feed's next stop is kept (the first stop: not departed)");
  assert.ok(strideReads<=2,"Stride only in the background: the half-hour trail and the older history ("+strideReads+")");
  const inputs=model.shadowInputs(snap.asOf);
  assert.ok(inputs.length);
  assert.ok(inputs[0].input().legs.length);
  assert.ok(inputs[0].input().fixes.length);
  up=false; const before=strideReads; await model.read();
  assert.ok(strideReads>before,"feed down: Stride");
  model.close();
});
test("a raw publication deadline wakes a warm route once across readers",async()=>{
  let now=1000000,reads=0;
  const service=createService(()=>({async read(){reads++;return {asOf:now,stage:"full",refreshAt:now+9000};},close(){}}),()=>now);
  await service.read("484","19094");await new Promise(setImmediate);
  now+=8999;await service.read("484","19094");assert.equal(reads,1);
  now++;await Promise.all(Array.from({length:50},()=>service.read("484","19094")));
  await new Promise(setImmediate);assert.equal(reads,2);service.close();
});
test("shadow pairs estimates only with later bracketing observations and exposes aggregates",()=>{
  const {createShadow}=require("./shadow");
  const jam=require("../../pluribus/jam.json"),store=new Map();
  const cache={get:k=>store.get(k),put:(k,v)=>store.set(k,v)};
  const shadow=createShadow(cache),at=jam.start+28*60000;
  const sample=(t,fx)=>shadow.sample({ref:jam.ref,asOf:t,arrivals:[["private",[["20750",{t:at+600000}]]]]},
    ()=>[{key:"private/start",classic:2500,fixes:fx,input:()=>({...jam,at:t,fixes:fx})}]);
  const initial=jam.fixes.filter(f=>f.available<=at).map(f=>({...f,off:0}));
  sample(at,initial);sample(at,initial);
  assert.equal(shadow.report(jam.ref,at)[0].samples,1);
  sample(at+1800000,jam.fixes.map(f=>({...f,off:0})));
  const report=shadow.report(jam.ref,at);
  assert.equal(report[0].positions,1);assert.equal(report[0].arrivals,1);
  assert.ok(!JSON.stringify(report).includes("private"));
});
