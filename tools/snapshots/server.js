const http=require("node:http");
const {createModel}=require("./model");
const {createTrafficStore}=require("./traffic");
const FRESH=60000, MAX_AGE=180000, IDLE=600000;
function createService(makeModel,clock=Date.now){
  const traffic=createTrafficStore(fetch,clock);
  makeModel ??= (line,ref)=>createModel(line,ref,fetch,traffic);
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
      e={model:makeModel(line,ref),used:clock(),retry:0};
      routes.set(key,e);
    }
    e.used=clock();
    if(e.value && clock()-e.value.asOf<FRESH) return e.value;
    if(!e.pending && clock()>=e.retry){
      e.pending=Promise.resolve().then(()=>e.model.read()).then(value=>{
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
if(require.main===module){
  const service=createService();
  setInterval(service.sweep,60000).unref();
  http.createServer(async(req,res)=>{
    if(process.env.SNAPSHOT_TOKEN && req.headers.authorization!=="Bearer "+process.env.SNAPSHOT_TOKEN){
      res.writeHead(403).end(); return;
    }
    const match=/^\/snapshot\/v1\/(\d{1,4}[a-zA-Z]?)\/([1-9]\d{0,8})$/.exec(req.url);
    if(req.method!=="GET" || !match){res.writeHead(404).end();return;}
    try{
      const data=await service.read(match[1],match[2]);
      res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
      res.end(JSON.stringify(data));
    }catch{res.writeHead(503,{"Retry-After":"15"}).end();}
  }).listen(Number(process.env.PORT||8080));
}
module.exports={createService};
