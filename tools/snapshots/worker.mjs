import { DurableObject } from "cloudflare:workers";
import snapshots from "./service.js";
import model from "./model.generated.cjs";
import { snapshotCache } from "./storage.mjs";

const routePath=/^\/snapshot\/v1\/(\d{1,4}[a-zA-Z]?)\/([1-9]\d{0,8})$/;
const origins=new Set(["https://videocortex.io","http://videocortex.io","https://adishavit.github.io"]);
export class Corridor extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.service=snapshots.createService(model.createModel,Date.now,snapshotCache(ctx.storage));
  }
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(path==="/health") return Response.json({schema:1});
    const route=routePath.exec(path);
    if(!route) return new Response(null,{status:404});
    try{return Response.json(await this.service.read(route[1],route[2]));}
    catch{return Response.json({error:"Route snapshot unavailable"},{status:503,headers:{"Retry-After":"15"}});}
  }
}

export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(request.method!=="GET") return new Response(null,{status:405});
    if(path!=="/health" && !routePath.test(path)) return new Response(null,{status:404});
    const origin=request.headers.get("origin");
    if(origin && !origins.has(origin)) return new Response(null,{status:403});
    const result=await env.CORRIDOR.getByName("israel").fetch(request);
    const response=new Response(result.body,result);
    response.headers.set("Access-Control-Allow-Origin",origin || "https://videocortex.io");
    response.headers.set("Vary","Origin");
    response.headers.set("Cache-Control","no-store");
    return response;
  }
};
