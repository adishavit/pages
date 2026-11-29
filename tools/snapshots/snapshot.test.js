const assert=require("node:assert/strict");
const test=require("node:test");
const fs=require("node:fs");
const path=require("node:path");
const {JSDOM}=require("jsdom");
const {createService}=require("./server");
const {createModel}=require("./model");
test("100 readers share one paginated position read and the published stop ETA",async()=>{
  const now=Date.now(), iso=ms=>new Date(ms).toISOString(), offsets=[];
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
      rows=Array.from({length:offset?1:500},(_,i)=>({id:offset+i,lat:32,lon:34+.004*(offset+i)/500,
        siri_ride__vehicle_ref:"42",siri_ride__scheduled_start_time:iso(now-300000),
        recorded_at_time:iso(now-180000+(offset+i)*310)}));
    }else if(/^\/\d+$/.test(u.pathname)) rows={timestamp:iso(now),visits:{}};
    return Response.json(rows);
  }
  const service=createService((line,ref)=>createModel(line,ref,upstream));
  try{
    const snapshots=await Promise.all(Array.from({length:100},()=>service.read("484","19094")));
    assert.deepEqual(offsets,[0,500]);
    assert.equal(new Set(snapshots.map(s=>s.id)).size,1);
    const payload=JSON.stringify(snapshots[0]);
    assert.equal(JSON.parse(payload).rows.length,501);
    const app=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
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
test("failed refresh preserves original timestamps, backs off, and expires",async()=>{
  let time=1000000, calls=0, closed=0;
  const service=createService(()=>({async read(){if(++calls>1) throw Error("offline");return {asOf:time};},close(){closed++;}}),()=>time);
  await service.read("1","2"); time+=61000;
  assert.equal((await service.read("1","2")).asOf,1000000);
  await service.read("1","2"); assert.equal(calls,2);
  time+=120000; await assert.rejects(service.read("1","2"));
  time+=610000; service.sweep(); assert.equal(closed,1);
});
