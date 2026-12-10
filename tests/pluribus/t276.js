// v276: one-finger zoom as in Google Maps: tap, touch again and drag (down = in, up = out) around the touched point;
// a second tap without a drag stays a plain double-tap; one finger panning and two fingers are left alone.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=19",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
try{
  run(`window.el=document.createElement("div"); window.calls=[]; window.z=14;
    oneFingerZoom(el,{zoom:()=>z,pointAt:t=>[t.clientX,t.clientY],begin:()=>calls.push("begin"),end:()=>calls.push("end"),zoomAround:(pt,v)=>{ z=v; calls.push("z"+v.toFixed(2)+"@"+pt); }});
    window.ev=(type,ts,pts)=>{ const e=new Event(type,{bubbles:true,cancelable:true}); Object.defineProperty(e,"timeStamp",{value:ts});
      e.touches=pts.map(([x,y])=>({clientX:x,clientY:y})); el.dispatchEvent(e); return e; };`);
  // tap, then touch again and drag down 220 px: two levels in, around the touched point
  run(`ev("touchstart",0,[[100,200]]); ev("touchend",80,[]); ev("touchstart",200,[[104,203]]);`);
  assert.equal(run("calls.length"),0,"nothing until the finger moves");
  assert.equal(run(`ev("touchmove",260,[[104,208]]).defaultPrevented`),false,"a few pixels: not yet");
  assert.equal(run(`ev("touchmove",300,[[104,313]]).defaultPrevented`),true,"takes the gesture: no pan");
  run(`ev("touchmove",340,[[104,423]]); ev("touchend",400,[]);`);
  assert.deepEqual(run("JSON.stringify(calls)"),JSON.stringify(["begin","z15.00@104,203","z16.00@104,203","end"]));
  // drag up: out
  run(`calls.length=0; z=14; ev("touchstart",1000,[[50,300]]); ev("touchend",1050,[]); ev("touchstart",1150,[[50,300]]); ev("touchmove",1200,[[50,190]]); ev("touchend",1250,[]);`);
  assert.equal(run("z"),13);
  // a plain double tap, a slow second touch, a far second touch, a one-finger pan, two fingers: left alone
  run(`calls.length=0; z=14; ev("touchstart",2000,[[50,300]]); ev("touchend",2050,[]); ev("touchstart",2150,[[50,300]]); ev("touchend",2200,[]);
    ev("touchstart",3000,[[50,300]]); ev("touchend",3050,[]); ev("touchstart",3600,[[50,300]]); ev("touchmove",3650,[[50,420]]); ev("touchend",3700,[]);
    ev("touchstart",5000,[[50,300]]); ev("touchend",5050,[]); ev("touchstart",5150,[[150,300]]); ev("touchmove",5200,[[150,420]]); ev("touchend",5250,[]);
    ev("touchstart",7000,[[50,300]]); ev("touchmove",7100,[[50,420]]); ev("touchend",7200,[]);
    ev("touchstart",9000,[[50,300]]); ev("touchend",9050,[]); ev("touchstart",9150,[[50,300],[90,300]]); ev("touchmove",9200,[[50,420],[90,420]]); ev("touchend",9250,[]);`);
  assert.equal(run("calls.length"),0,run("JSON.stringify(calls)")); assert.equal(run("z"),14);
  // after a zoom drag, the next tap starts fresh (no triple-tap chain)
  run(`ev("touchstart",10000,[[50,300]]); ev("touchend",10050,[]); ev("touchstart",10150,[[50,300]]); ev("touchmove",10200,[[50,410]]); ev("touchend",10250,[]);
    calls.length=0; ev("touchstart",10350,[[50,300]]); ev("touchmove",10400,[[50,420]]); ev("touchend",10450,[]);`);
  assert.equal(run("calls.length"),0);
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); }
