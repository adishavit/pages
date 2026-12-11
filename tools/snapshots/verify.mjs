// Confirm a real route before enabling the endpoint in the published page. 480 (Jerusalem-Tel Aviv) runs every day;
// 484 does not run on Fridays and Saturdays, so checking it failed every deploy on those days (4 Dec 2026).
import {readFileSync} from "node:fs";
const LINE="480", REF="7020", url=`https://pluribus-snapshots.adishavit.workers.dev/snapshot/v1/${LINE}/${REF}`;
// the deployed code's own picture: a snapshot stored by other model code is answered at once while it refreshes.
// The label is the fingerprint build.js gave the deployed model (unchanged by page-only releases).
const VERSION=readFileSync(new URL("./model.generated.cjs",import.meta.url),"utf8").match(/const VERSION="([^"]+)"/)[1];
async function read(){
  const result=await fetch(url,{signal:AbortSignal.timeout(90000)});
  if(!result.ok) throw Error("Snapshot HTTP "+result.status);
  const data=await result.json();
  if(data.schema!==1 || data.ref!==REF || data.line!==LINE || !Array.isArray(data.rows) ||
     !Array.isArray(data.arrivals) || !Array.isArray(data.road) || data.road.length<2 ||
     !data.id || !Number.isFinite(data.asOf) || Math.abs(Date.now()-data.asOf)>180000)
    throw Error(`Unusable or expired ${LINE} snapshot`);
  if(!data.id.startsWith(VERSION+"/") || data.stage!=="full") throw Error(`Not yet the ${VERSION} full picture (${data.id}, ${data.stage})`);
  return data.id;
}
let failure;
for(let attempt=0;attempt<72;attempt++){
  try{
    const id=await read();
    if(await read()!==id) throw Error("Snapshot changed during verification");
    console.log(`Verified ${LINE} snapshot`,id); failure=null; break;
  }catch(error){failure=error; console.error(error.message); await new Promise(resolve=>setTimeout(resolve,5000));}
}
if(failure) throw failure;
