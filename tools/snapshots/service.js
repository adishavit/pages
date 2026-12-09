const {createTrafficStore}=require("./traffic");
const {createRawFeed}=require("./rawfeed");
const FRESH=60000, MAX_AGE=180000, IDLE=600000, KEEP=86400000, STALE_WAIT=1000;
function createService(makeModel,clock=Date.now,storage,shadow){
  const traffic=createTrafficStore(fetch,clock,storage);
  const raw=createRawFeed(fetch,clock);   // one minute file for all routes

  const routes=new Map();
  function sweep(){
    traffic.sweep();
    for(const [key,e] of routes) if(!e.pending && clock()-e.used>=IDLE){
      e.model.close(); routes.delete(key);
    }
  }
  // Answers as soon as a refresh has its first usable stage ("buses": positions, seconds after the timetable); the
  // full picture (traffic, predictions) replaces it moments later. A picture under MAX_AGE is answered at once while
  // its refresh runs (the page asks again within seconds when it gets one older than FRESH).
  async function read(line,ref){
    sweep();
    const key=line+"/"+ref;
    let e=routes.get(key);
    if(!e){
      if(routes.size>=32) throw Error("Route capacity reached");
      e={model:makeModel(line,ref,fetch,traffic,storage,raw),used:clock(),retry:0,value:storage?.get("route/"+key,clock())};
      routes.set(key,e);
    }
    e.used=clock();
    const current=makeModel.version, ours=v=>!current||String(v.id||"").startsWith(current+"/");
    if(e.value && (e.value.stage!=="route"||e.pending) && clock()-e.value.asOf<FRESH && clock()<(e.value.refreshAt??Infinity) && ours(e.value)) return e.value;   // another version's picture: refreshed now
    if(!e.pending && clock()>=e.retry){
      let first; e.first=new Promise(resolve=>first=resolve);
      const publish=value=>{ if(!value||value===e.value) return; e.value=value; storage?.put("route/"+key,value,value.asOf+KEEP); first(); };
      e.pending=Promise.resolve().then(()=>e.model.read(publish)).then(value=>{ publish(value); e.retry=0;
          if(shadow&&value.stage==="full"){
            try{shadow(value,()=>e.model.shadowInputs(value.asOf));}
            catch(error){console.warn("Shadow skipped",error.message);}
          } })
        .catch(err=>{ e.retry=clock()+15000; console.error("Snapshot refresh failed",key,err.message); })
        .finally(()=>{ e.pending=null; first(); });
    }
    const usable=()=>e.value && clock()-e.value.asOf<MAX_AGE;
    if(e.pending && !usable()){
      // an older picture (kept 24 h) is still worth answering when the refresh is slow (Stride took 28 s per
      // request on 2026-11-30): its line, road and timetable draw at once; the page asks again for live buses
      if(e.value){ let t; await Promise.race([e.first,new Promise(r=>t=setTimeout(r,STALE_WAIT))]); clearTimeout(t); }
      else await e.first;
    }
    if(!e.value) throw Error("Snapshot unavailable");
    if(!usable()) return {...e.value,stage:"stale"};
    return e.value;
  }
  return {read,sweep,close(){for(const e of routes.values()) e.model.close(); routes.clear();}};
}
module.exports={createService};
