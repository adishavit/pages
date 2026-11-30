const fs=require('fs'),z=require('zlib');
async function main(){
for(const day of process.argv.slice(2)){
let slots=Array.from({length:210},(_,i)=>Date.parse(day+'T05:30:00Z')+i*60000);
const seen=new Set(),rows=[];let pages=0,failed=0;
async function worker(){while(slots.length){let ms=slots.shift(),path=new Date(ms).toISOString().slice(0,16).replace(/[-T:]/g,'/');
let obj;for(let k=0;k<3;k++)try{let r=await fetch('https://open-bus-siri-requester.hasadna.org.il/'+path+'.br',{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(r.status);obj=JSON.parse(z.brotliDecompressSync(await r.arrayBuffer()));break}catch{}
if(!obj){failed++;continue}pages++;
for(let d of obj.Siri.ServiceDelivery.StopMonitoringDelivery||[])for(let v of d.MonitoredStopVisit||[]){let j=v.MonitoredVehicleJourney||{},p=j.VehicleLocation||{},lat=+p.Latitude,lon=+p.Longitude;if(!(lat>=31.7&&lat<=32.15&&lon>=34.7&&lon<=35.3))continue;let t=Date.parse(v.RecordedAtTime),start=Date.parse(j.OriginAimedDepartureTime),vehicle=j.VehicleRef,key=vehicle+'/'+t;if(!t)continue;
let old=seen.has(key);if(old)continue;seen.add(key);rows.push([t,ms,vehicle,j.LineRef,start,lat,lon,+j.Bearing,+j.Velocity,+j.MonitoredCall?.DistanceFromStop]);}
}}
await Promise.all(Array.from({length:4},worker));rows.sort((a,b)=>a[0]-b[0]);fs.mkdirSync('raw',{recursive:true});fs.writeFileSync('raw/'+day+'.jsonl.gz',z.gzipSync(rows.map(r=>JSON.stringify(r)).join('\n')+'\n'));console.log(day,pages,failed,rows.length);
}}
main().catch(e=>{console.error(e);process.exitCode=1});
