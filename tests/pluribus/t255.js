// Exercise location updates independently of route data and a device's GPS.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const html = fs.readFileSync(path.join(__dirname, "../../pluribus/index.html"), "utf8");
const dom = new JSDOM(html, {url:"https://example.org", runScripts:"outside-only"});
const w = dom.window;
let watches = 0, cleared, fix, fail, center, zoom = 9;
const layer = {addTo(){ return this; }, setLatLng(){ return this; }, setRadius(){ return this; }};
const handlers = {};
Object.assign(w, {
  isSecureContext:true, HAVE_MAP:true, REDUCE:{matches:false}, ME:null, stops:[], lastModel:[],
  $:id=>w.document.getElementById(id), renderStrip(){}, myStop(){}, toast(){},
  lensMapTgt:null, lensMapSaved:null, meLayer:{clearLayers(){}},
  L:{circle:()=>layer, marker:()=>layer, divIcon(){}},
  map:{
    on(events, fn){ for(const e of events.split(" ")) handlers[e]=fn; },
    getContainer:()=>w.document.getElementById("map"),
    getZoom:()=>zoom,
    setView(pos,z){ assert.ok(w.REDUCE.matches); center=String(pos); zoom=z; },
    flyTo(pos,z,opt){ assert.equal(opt.animate,true); center=String(pos); zoom=z; },
    panTo(pos,opt){ assert.equal(opt.animate,true); assert.ok(opt.duration>0); center=String(pos); }
  }
});
Object.defineProperty(w.navigator,"geolocation",{value:{
  watchPosition(cb,err){ fix=(lat,lon)=>cb({coords:{latitude:lat,longitude:lon,accuracy:10}}); fail=err; return ++watches; },
  clearWatch(id){ cleared=id; }
}});
try {
  w.eval(html.slice(html.indexOf("// A live location watch"),html.indexOf("// ---------- start ----------")));
  const btn=w.$("btnMe"), state=()=>btn.dataset.state;
  assert.equal(state(),"off");
  btn.click(); fix(32,35); assert.equal(state(),"following"); assert.equal(zoom,14); zoom=16;
  handlers.dragstart(); fix(33,36); assert.equal(state(),"browsing"); assert.equal(center,"32,35");
  btn.click(); assert.equal(center,"33,36"); assert.equal(zoom,16); assert.equal(watches,1);
  fail({code:3,message:"timeout"}); fix(34,37); assert.equal(center,"34,37");
  w.$("stopLocation").click(); fix(35,38); assert.equal(state(),"off"); assert.equal(w.ME,null); assert.equal(cleared,1);
  btn.click(); fail({code:1,message:"denied"}); assert.equal(state(),"off"); assert.equal(cleared,2);
  console.log("Harness passed");
} finally { w.close(); }
