// Confirm a real route before enabling the endpoint in the published page.
const url="https://pluribus-snapshots.adishavit.workers.dev/snapshot/v1/484/19094";
async function read(){
  const result=await fetch(url,{signal:AbortSignal.timeout(90000)});
  if(!result.ok) throw Error("Snapshot HTTP "+result.status);
  const data=await result.json();
  if(data.schema!==1 || data.ref!=="19094" || data.line!=="484" || !Array.isArray(data.rows) ||
     !Array.isArray(data.arrivals) || !Array.isArray(data.road) || data.road.length<2 ||
     !data.id || !Number.isFinite(data.asOf) || Math.abs(Date.now()-data.asOf)>180000)
    throw Error("Unusable or expired 484 snapshot");
  return data.id;
}
let failure;
for(let attempt=0;attempt<6;attempt++){
  try{
    const id=await read();
    if(await read()!==id) throw Error("Snapshot changed during verification");
    console.log("Verified 484 snapshot",id); failure=null; break;
  }catch(error){failure=error; console.error(error.message); await new Promise(resolve=>setTimeout(resolve,5000));}
}
if(failure) throw failure;
