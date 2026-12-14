// Share observations. Road matching, heading and congestion remain route-specific.
const PAGE_SIZE=1000, WINDOW_MS=300000, REUSE_MS=60000, MAX_READS=8;
// A line's congestion waits at most WAIT_MS for its area reads: the areas read by then make the picture, the rest finish
// in the background (kept for the next refresh) and count as failed, so the next refresh asks for them again. 947 on
// 14 Dec 2026 had no traffic 35 s after opening; a later refresh of the same 26 areas took 3 s. A page that hangs is
// given up after PAGE_TIMEOUT_MS (it held a read slot for 30 s before).
const WAIT_MS=10000, PAGE_TIMEOUT_MS=15000;
const area=([south,west,north,east])=>(north-south)*(east-west);
const contains=(a,b)=>a[0]<=b[0] && a[1]<=b[1] && a[2]>=b[2] && a[3]>=b[3];
const inside=(p,b)=>p.lat>=b[0] && p.lon>=b[1] && p.lat<=b[2] && p.lon<=b[3];

function planAreas(routes){
  const groups=[];
  for(const [route,boxes] of [...routes].sort(([a],[b])=>a.localeCompare(b))){
    for(const box of boxes){
      let best=null, bestGain=-1, bestBox;
      for(const group of groups){
        if(group.routes.size===1 && group.routes.has(route)) continue;
        const a=group.box;
        if(a[0]>box[2] || a[1]>box[3] || box[0]>a[2] || box[1]>a[3]) continue;
        const union=[Math.min(a[0],box[0]),Math.min(a[1],box[1]),Math.max(a[2],box[2]),Math.max(a[3],box[3])];
        const gain=area(a)+area(box)-area(union);
        if(gain>=0 && gain>bestGain && union[2]-union[0]<=0.1 && union[3]-union[1]<=0.1){
          best=group; bestBox=union; bestGain=gain;
        }
      }
      if(best){best.box=bestBox; best.routes.add(route); best.members.push({route,box});}
      else groups.push({box,routes:new Set([route]),members:[{route,box}]});
    }
  }
  return groups;
}

async function readArea(box,window,upstream){
  const params=new URLSearchParams({
    lat__greater_or_equal:box[0],lon__greater_or_equal:box[1],lat__lower_or_equal:box[2],lon__lower_or_equal:box[3],
    recorded_at_time_from:new Date(window.from).toISOString(),recorded_at_time_to:new Date(window.to).toISOString(),
    order_by:"id asc",limit:PAGE_SIZE
  });
  const rows=[]; let pages=0, bytes=0;
  for(let offset=0;;offset+=PAGE_SIZE){
    params.set("offset",offset);
    const response=await upstream("https://open-bus-stride-api.hasadna.org.il/siri_vehicle_locations/list?"+params,{signal:AbortSignal.timeout(PAGE_TIMEOUT_MS)});
    if(!response.ok) throw Error("Traffic query HTTP "+response.status);
    const body=await response.text(), page=JSON.parse(body);
    if(!Array.isArray(page) || page.length>PAGE_SIZE) throw Error("Invalid traffic page");
    pages++; bytes+=new TextEncoder().encode(body).byteLength;
    for(const row of page){
      if(!Number.isSafeInteger(row.id) || (rows.length && row.id<=rows[rows.length-1].id)) throw Error("Unordered traffic page");
      if(!inside(row,box)) throw Error("Traffic query returned an outside position");
      const {id,lat,lon,recorded_at_time,bearing,distance_from_siri_ride_stop_meters,siri_ride__vehicle_ref,siri_ride__id}=row;
      rows.push({id,lat,lon,recorded_at_time,bearing,distance_from_siri_ride_stop_meters,siri_ride__vehicle_ref,siri_ride__id});
    }
    if(page.length<PAGE_SIZE) break;
  }
  return {rows,pages,bytes};
}

function createTrafficStore(upstream=fetch,clock=Date.now,storage,waitMs=WAIT_MS){
  const routes=new Map(storage?.get("active-routes",clock()) || []), cache=new Map(), waiting=[]; let seq=0;   // seq: which collect began a read (the rest are reused)
  let running=0;
  // Area reads at once, for all routes of this Worker. 3 made a new line's congestion wait 40-90 s: 16 areas of line 601
  // (19 pages, 10k positions) took 54 s three at a time and 3 s all at once from a browser on 3 Dec 2026.
  async function limitedRead(box,window){
    const queued=clock();
    if(running===MAX_READS) await new Promise(resolve=>waiting.push(resolve));
    else running++;
    const started=clock();
    try{ const data=await readArea(box,window,upstream); data.waitMs=started-queued; data.readMs=clock()-started; return data; }
    finally{if(waiting.length) waiting.shift()(); else running--;}
  }
  function read(box,window){
    // Another route reading within the last minute shares the rows (an enclosing rectangle too); an older read is
    // not reused: positions keep arriving during the window and a late reader must not get an early picture.
    const now=clock(), recent=at=>now-at<REUSE_MS;
    for(const entry of cache.values())
      if(entry.from===window.from && entry.to===window.to && contains(entry.box,box) && recent(entry.at)) return entry.result;
    const key=[window.from,window.to,...box].join("/");
    const persisted=storage?.get("area/"+key,now);
    if(persisted && recent(persisted.at||0)) return Promise.resolve(persisted);
    const entry={box,...window,at:now};
    entry.result=limitedRead(box,window).then(data=>{
      data.at=now;
      console.log(JSON.stringify({trafficBox:box,window:window.to,pages:data.pages,bytes:data.bytes}));
      storage?.put("area/"+key,data,window.to+WINDOW_MS);
      return data;
    }).catch(error=>{cache.delete(key); throw error;});
    entry.result.born=seq;
    cache.set(key,entry);
    return entry.result;
  }
  function sweep(){
    const now=clock();
    for(const [k,v] of routes) if(now-v.used>2*WINDOW_MS) routes.delete(k);
    for(const [k,v] of cache) if(v.to<=now-WINDOW_MS) cache.delete(k);
  }
  return {sweep,async collect(route,boxes,window){
    sweep();
    const now=clock();
    routes.set(route,{boxes:boxes.map(b=>Array.from(b,n=>Number(n.toFixed(5)))),used:now});
    storage?.put("active-routes",[...routes],now+2*WINDOW_MS);
    const plan=planAreas([...routes].map(([key,v])=>[key,v.boxes])).filter(g=>g.routes.has(route));
    const mine=++seq, reads=plan.map(g=>read(g.box,window)), fresh=reads.map(p=>p.born===mine);
    let timer; const late=new Promise(resolve=>{ timer=setTimeout(resolve,waitMs); });
    const results=await Promise.all(reads.map(p=>Promise.race([
      p.then(value=>({status:"fulfilled",value}),reason=>({status:"rejected",reason})),
      late.then(()=>({status:"rejected",late:true}))])));
    clearTimeout(timer);
    const rows=new Map(); let failed=0, pending=0;
    results.forEach((result,i)=>{
      if(result.status==="rejected"){failed++; if(result.late) pending++; return;}
      const boxes=plan[i].members.filter(m=>m.route===route).map(m=>m.box);
      for(const row of result.value.rows) if(boxes.some(b=>inside(row,b))) rows.set(row.id,row);
    });
    // timing, published in the snapshot: why a line's congestion was slow (waiting for a read slot, or Stride itself)
    const ok=results.map((r,i)=>r.status==="fulfilled"&&fresh[i]?r.value:null).filter(Boolean);
    const timing={ms:clock()-now,areas:plan.length,read:ok.length,pages:ok.reduce((n,d)=>n+d.pages,0),
      maxWaitMs:Math.max(0,...ok.map(d=>d.waitMs||0)),maxReadMs:Math.max(0,...ok.map(d=>d.readMs||0)),late:pending,busy:running,queued:waiting.length};
    return {rows:[...rows.values()].sort((a,b)=>a.id-b.id),failed,areas:plan.length,timing};
  }};
}
module.exports={createTrafficStore,planAreas};
