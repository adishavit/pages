// The raw SIRI feed, as Hasadna's siri-requester publishes it: one brotli file per minute with every bus in the country
// (~270 KB, ~9,600 vehicles), online ~25 s after its minute starts (3 Dec 2026). Stride serves the same positions
// 10-13 min later on weekdays; replaying 32 directions on 30 Nov-1 Dec with positions from these files instead put the
// drawn bus within 300 m of the real one 83% of the time instead of 29%. One file per minute serves every line.
const zlib=require("node:zlib");
const BASE="https://open-bus-siri-requester.hasadna.org.il";
const READY_MS=25000, KEEP_MIN=30, STALE_MS=180000;

const iso=s=>{ const t=Date.parse(s); return Number.isFinite(t)?new Date(t).toISOString():null; };
// one minute's file -> Map(lineRef -> rows shaped like Stride's siri_vehicle_locations)
function parseMinute(buffer){
  const data=JSON.parse(new TextDecoder().decode(zlib.brotliDecompressSync(buffer))), byLine=new Map();
  for(const delivery of data?.Siri?.ServiceDelivery?.StopMonitoringDelivery||[])
    for(const visit of delivery.MonitoredStopVisit||[]){
      const j=visit.MonitoredVehicleJourney||{}, loc=j.VehicleLocation||{}, call=j.MonitoredCall||{};
      const lat=Number(loc.Latitude), lon=Number(loc.Longitude), rec=iso(visit.RecordedAtTime), veh=j.VehicleRef;
      if(!j.LineRef||!veh||!rec||!Number.isFinite(lat)||!Number.isFinite(lon)) continue;
      const line=String(j.LineRef);
      if(!byLine.has(line)) byLine.set(line,[]);
      byLine.get(line).push({id:`R:${veh}:${Date.parse(rec)}`,recorded_at_time:rec,lat,lon,
        bearing:j.Bearing!=null?Number(j.Bearing):null,velocity:j.Velocity!=null?Number(j.Velocity):null,
        siri_ride__vehicle_ref:String(veh),siri_ride__scheduled_start_time:iso(j.OriginAimedDepartureTime),
        siri_ride__journey_ref:j.FramedVehicleJourneyRef?.DatedVehicleJourneyRef?`${j.FramedVehicleJourneyRef.DatedVehicleJourneyRef}_raw`:null,
        distance_from_siri_ride_stop_meters:call.DistanceFromStop!=null?Number(call.DistanceFromStop):null,stop_order:call.Order!=null?Number(call.Order):null,next_stop_code:call.StopPointRef!=null?String(call.StopPointRef):null});
    }
  return byLine;
}
function createRawFeed(upstream=fetch,clock=Date.now){
  const minutes=new Map();   // minute start (ms) -> Map(lineRef -> rows), the last KEEP_MIN minutes
  let loading=null, failedAt=0, retryAt=0;
  const url=m=>{ const d=new Date(m); const p=n=>String(n).padStart(2,"0");
    return `${BASE}/${d.getUTCFullYear()}/${p(d.getUTCMonth()+1)}/${p(d.getUTCDate())}/${p(d.getUTCHours())}/${p(d.getUTCMinutes())}.br`; };
  async function fetchMinute(m){
    const r=await upstream(url(m),{signal:AbortSignal.timeout(15000)});
    if(r.status===404) return null;
    if(!r.ok) throw Error("raw feed: HTTP "+r.status);
    return parseMinute(new Uint8Array(await r.arrayBuffer()));
  }
  // the newest minute online (and the one before it, when missing): read once, shared by every route
  async function refresh(){
    if(clock()<retryAt)return;
    const newest=Math.floor((clock()-READY_MS)/60000)*60000;
    for(const m of [newest,newest-60000]){
      if(minutes.has(m)) return;
      const lines=await fetchMinute(m);
      if(!lines&&m===newest)retryAt=clock()+15000;
      if(lines){ minutes.set(m,lines); for(const k of minutes.keys()) if(k<newest-KEEP_MIN*60000) minutes.delete(k); return; }
    }
  }
  return {
    nextRead(){
      const minute=Math.floor((clock()-READY_MS)/60000)*60000;
      return minutes.has(minute)?minute+60000+READY_MS:Math.max(clock()+5000,retryAt,failedAt+30001);
    },
    // rows of these lines from the minutes read so far (newest last), or null when the feed is not usable now
    async rows(lineRefs,since=0){
      if(clock()-failedAt>30000){
        loading??=refresh().catch(e=>{ failedAt=clock(); console.log(JSON.stringify({rawFeed:e.message})); }).finally(()=>{ loading=null; });
        await loading;
      }
      const newest=Math.max(-Infinity,...minutes.keys());
      if(!Number.isFinite(newest)||clock()-newest>STALE_MS) return null;
      const out=[];
      for(const [m,lines] of [...minutes].sort((a,b)=>a[0]-b[0])) if(m>=since-60000) for(const ref of lineRefs) for(const r of lines.get(String(ref))||[]) out.push(r);
      return out;
    }
  };
}
module.exports={createRawFeed,parseMinute,READY_MS};
