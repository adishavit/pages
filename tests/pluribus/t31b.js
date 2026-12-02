// v42 UI: board, pill, picker, direction label, first-run pulse
const {JSDOM}=require("jsdom"); const fs=require("fs");
let html=fs.readFileSync(require("path").join(__dirname,"../../pluribus/index.html"),"utf8");
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
html=html.replace(/<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*><\/script>/,()=>"<script>"+leaflet+"</script>");
const now=Date.now(), py=ms=>new Date(ms+2*3600e3).toISOString().slice(0,19).replace("T"," ")+"+02:00";
const stopQ=process.argv[2]||"";
const routes=[{id:1,line_ref:19094,route_short_name:"484",route_long_name:"x-תל אביב יפו<->y-מבשרת ציון",route_mkt:"10484",agency_name:"A",route_direction:"1",route_alternative:"0"},
 {id:2,line_ref:19095,route_short_name:"484",route_long_name:"y-מבשרת ציון<->x-תל אביב יפו",route_mkt:"10484",agency_name:"A",route_direction:"2",route_alternative:"0"}];
const dom=new JSDOM(html,{url:"http://videocortex.io/pages/pluribus/"+stopQ,runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){}
  w.SVGSVGElement.prototype.createSVGRect=()=>({});
  w.fetch=(u,o={})=>{ const ok=d=>Promise.resolve({ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>d});
    if(/workers\.dev\/\d+$/.test(u)) return ok({errors:null,timestamp:py(now),visits:{"20750":[{line_id:19094,line_name:"484",vehicle_ref:"111",timestamp:py(now-30000),location:{lat:32.07,lon:34.79},eta:py(now+300000)}]}});
    if(u.includes("version.json")) return ok({version:"v42"});
    if(u.includes("gtfs_routes/list")) return ok(routes);
    if(u.includes("gtfs_rides/list")) return ok([{id:10,start_time:py(now)}]);
    if(u.includes("gtfs_ride_stops/list")) return ok([0,1].map(i=>({
      stop_sequence:i+1,gtfs_stop__code:20750+i,gtfs_stop__name:"Stop "+i,gtfs_stop__city:"city",
      gtfs_stop__lat:32.06+i*.01,gtfs_stop__lon:34.78+i*.01,arrival_time:py(now+i*60000)
    })));
    if(u.includes("/tt/")) return Promise.resolve({ok:false,status:404,headers:{get:()=>null},json:async()=>({})});   // no timetable files: Stride
    return new Promise((res,rej)=>{ if(o.signal) o.signal.addEventListener("abort",()=>rej(Object.assign(new Error("aborted"),{name:"AbortError"}))); });
  };}});
const w=dom.window,d=w.document,t=id=>d.getElementById(id).textContent.replace(/\s+/g," ").trim();
setTimeout(()=>{
  const sw=d.getElementById("swap"); console.log("swap present:",!!sw,"|",sw&&sw.getAttribute("aria-label"),"| chip text:",d.querySelector("#lineChip .lt").textContent.trim());
  w.eval("switchDirInPlace=r=>{window.__went=r}");
  sw.dispatchEvent(new w.MouseEvent("click",{bubbles:true}));
  require("node:assert/strict").equal(w.__went,19095);
  console.log("switch ->",w.__went,"| picker stayed closed:",d.getElementById("pick").hidden);
  d.querySelector("#lineChip .lt").dispatchEvent(new w.MouseEvent("click",{bubbles:true}));
  console.log("text tap opens picker:",!d.getElementById("pick").hidden);
  require("./finish")(w.eval("LOG").filter(l=>/JS error|Unhandled/.test(l)));},2500);