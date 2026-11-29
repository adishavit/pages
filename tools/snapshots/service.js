const {createTrafficStore}=require("./traffic");
const FRESH=60000, MAX_AGE=180000, IDLE=600000;
function createService(makeModel,clock=Date.now,storage){
  const traffic=createTrafficStore(fetch,clock,storage);

  const routes=new Map();
  function sweep(){
    traffic.sweep();
    for(const [key,e] of routes) if(!e.pending && clock()-e.used>=IDLE){
      e.model.close(); routes.delete(key);
    }
  }
  async function read(line,ref){
    sweep();
    const key=line+"/"+ref;
    let e=routes.get(key);
    if(!e){
      if(routes.size>=32) throw Error("Route capacity reached");
      e={model:makeModel(line,ref,fetch,traffic),used:clock(),retry:0,value:storage?.get("route/"+key,clock())};
      routes.set(key,e);
    }
    e.used=clock();
    if(e.value && clock()-e.value.asOf<FRESH) return e.value;
    if(!e.pending && clock()>=e.retry){
      e.pending=Promise.resolve().then(()=>e.model.read()).then(value=>{
        storage?.put("route/"+key,value,value.asOf+MAX_AGE);
        e.value=value; e.retry=0;
      }).catch(err=>{
        e.retry=clock()+15000; console.error("Snapshot refresh failed",key,err.message);
      }).finally(()=>{e.pending=null;});
    }
    await e.pending;
    if(!e.value || clock()-e.value.asOf>=MAX_AGE) throw Error("Snapshot unavailable");
    return e.value;
  }
  return {read,sweep,close(){for(const e of routes.values()) e.model.close(); routes.clear();}};
}
module.exports={createService};
