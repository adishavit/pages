// v295: when the web fonts are already loaded (a warm cache), document.fonts.ready resolves at once. Its re-render ran
// as soon as refresh.js finished, before ui.js had defined `tracking`, and logged "tracking is not defined".
// jsdom runs the page's scripts with no pause between them, so the harness stops the page right before ui.js, as
// the browser is when refresh.js has just run, and checks that nothing scheduled by then fails in the next moment
// (before the page's 1-s timers, which in the browser run with ui.js loaded).
const {JSDOM,VirtualConsole}=require("jsdom"),fs=require("fs");
let html=require("../../tools/pluribus-page.js")();
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
html=html.slice(0,html.indexOf("// ---------- UI: sheet, tabs, buttons"))+"</script>";
html=html.replace(/<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"[^>]*><\/script>/,()=>"<script>"+leaflet+"</script>");
const vc=new VirtualConsole(); vc.on("jsdomError",e=>{ if(!/navigation|Not implemented/i.test(e.message)) console.log("jsdomError:",e.message.slice(0,200)); });
const dom=new JSDOM(html,{url:"http://videocortex.io/pages/pluribus/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true,virtualConsole:vc,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){}
    Object.defineProperty(w.document,"fonts",{value:{ready:w.Promise.resolve()},configurable:true});
    w.SVGSVGElement.prototype.createSVGRect=function(){return {x:0,y:0,width:0,height:0}};
    w.fetch=async()=>({ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>[]}); }});
const w=dom.window;
setTimeout(()=>{ const log=w.eval("LOG"); if(!log.some(l=>/start v/.test(l))) throw new Error("the page did not start");
  require("./finish")(log.filter(l=>/JS error|Unhandled/.test(l))); },50);
