"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- map styles ----------
const CARTO_KEY="cb1_5ffa_1_c34b73c1f350ef400374bf6f";   // CARTO basemaps key (free, non-commercial; public by nature: it is in every tile URL)
const OSM_ATTR='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const STYLES={
  pluribusL:{name:"Pluribus Light", vector:"light", attr:'<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © OpenMapTiles · colours © CARTO · data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', max:20},
  pluribusD:{name:"Pluribus Dark", vector:"dark", attr:'<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © OpenMapTiles · colours © CARTO · data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', max:20},
  esrigray: {name:"Esri Light Gray", url:"https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", attr:"Tiles © Esri — Esri, DeLorme, NAVTEQ", max:16},
  osmL:     {name:"OpenStreetMap Light", url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr:OSM_ATTR, max:19},
  osmD:     {name:"OpenStreetMap Dark", url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr:OSM_ATTR, max:19, invert:true},
};
const DEF_STYLE=()=>window.matchMedia&&matchMedia("(prefers-color-scheme:dark)").matches?"pluribusD":"pluribusL";   // default: Pluribus, following the device's light / dark mode
let MAP_STYLE=qs.get("map")||load("mapstyle3")||DEF_STYLE();
if(!Object.prototype.hasOwnProperty.call(STYLES,MAP_STYLE)) MAP_STYLE=DEF_STYLE();
let baseLayer=null;
try{ window.matchMedia&&matchMedia("(prefers-color-scheme:dark)").addEventListener("change",()=>{ if(!qs.get("map")&&!load("mapstyle3")&&map) setMapStyle(DEF_STYLE(),true); }); }catch(_){}
function styleUrl(st){ return st.carto?`https://basemaps.cartocdn.com/${st.carto}/{z}/{x}/{y}.png?key=${encodeURIComponent(CARTO_KEY)}`:st.url; }
// Pluribus palette: our own vector style (colours below) drawn from OpenStreetMap data served as OpenMapTiles vector tiles by OpenFreeMap.
// Neutral on purpose: no saturated red / orange / green, so the route, buses and the jam colours are the only strong colours on the map.
const PLURIBUS={
  light:{land:"#fbf8f3",resid:"#f7f1e6",park:"#e3ecd5",wood:"#dbe8cc",water:"#b0d0d6",waterway:"#cce7ea",bldg:"#efe3d1",minor:"#ffffff",minorC:"#fdebce",major:"#fefdd7",majorC:"#ffe7b0",trunk:"#ffe9a5",trunkC:"#fbdb98",mway:"#ffe9a5",mwayC:"#fbdb98",path:"#d7d7d7",rail:"#dddddd",lab:"#6b655c",halo:"#fbf8f3",place:"#3d3a35",wlab:"#5b8ea0"},   // light = the CARTO Voyager palette (CARTO's open style, CC BY 4.0)
  dark: {land:"#181a1f",resid:"#1c1e24",park:"#1d261f",wood:"#1b241e",water:"#11202e",waterway:"#16293a",bldg:"#23262c",minor:"#2b2e36",minorC:"#1e2026",major:"#363a44",majorC:"#20232a",mway:"#444956",mwayC:"#262932",path:"#3a3e47",rail:"#4a4e57",lab:"#9aa0aa",halo:"#181a1f",place:"#c5cad2",wlab:"#5d86ad"}};
function pluribusStyle(mode){
  const P=PLURIBUS[mode], cls=l=>["in",["get","class"],["literal",l]], F=["Noto Sans Regular"], FB=["Noto Sans Bold"];
  const w=(a,b,c)=>["interpolate",["exponential",1.4],["zoom"],10,a,14,b,18,c];
  const road=(id,cl,col,wd,extra={})=>({id,type:"line",source:"om","source-layer":"transportation",filter:["all",cls(cl),["!=",["get","brunnel"],"tunnel"]],layout:{"line-cap":"round","line-join":"round"},paint:{"line-color":col,"line-width":wd,...extra}});
  const name=(id,sl,filter,size,col,font,extra={})=>{ const {minzoom,...lay}=extra; return {id,type:"symbol",source:"om","source-layer":sl,filter,...(minzoom!=null?{minzoom}:{}),layout:{"text-field":["get","name"],"text-font":font,"text-size":size,"text-max-width":8,"text-padding":2,...lay},paint:{"text-color":col,"text-halo-color":P.halo,"text-halo-width":1.4,"text-halo-blur":.3}}; };
  return {version:8,name:"Pluribus "+mode,
    glyphs:"https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources:{om:{type:"vector",url:"https://tiles.openfreemap.org/planet"}},
    layers:[
      {id:"bg",type:"background",paint:{"background-color":P.land}},
      {id:"resid",type:"fill",source:"om","source-layer":"landuse",filter:cls(["residential","suburb","neighbourhood"]),paint:{"fill-color":P.resid}},
      {id:"park",type:"fill",source:"om","source-layer":"park",paint:{"fill-color":P.park}},
      {id:"wood",type:"fill",source:"om","source-layer":"landcover",filter:cls(["wood","grass"]),paint:{"fill-color":P.wood,"fill-opacity":.8}},
      {id:"water",type:"fill",source:"om","source-layer":"water",paint:{"fill-color":P.water}},
      {id:"waterway",type:"line",source:"om","source-layer":"waterway",paint:{"line-color":P.waterway,"line-width":w(.5,1.2,3)}},
      {id:"bldg",type:"fill",source:"om","source-layer":"building",minzoom:14,paint:{"fill-color":P.bldg,"fill-opacity":["interpolate",["linear"],["zoom"],14.5,0,15.5,1]}},
      road("path-c",["path","track","pedestrian"],P.path,w(.3,.6,1.2),{"line-dasharray":[2,2]}),
      road("minor-c",["minor","service","busway"],P.minorC,w(1,3.2,9)),
      road("minor",["minor","service","busway"],P.minor,w(.6,2.2,7.5)),
      road("major-c",["secondary","tertiary"],P.majorC,w(1.4,4.2,12)),
      road("major",["secondary","tertiary"],P.major,w(1,3.2,10.5)),
      road("trunk-c",["trunk","primary"],P.trunkC||P.majorC,w(1.8,5,14)),
      road("trunk",["trunk","primary"],P.trunk||P.major,w(1.3,3.9,12.5)),
      road("mway-c",["motorway"],P.mwayC,w(2,5.6,16)),
      road("mway",["motorway"],P.mway,w(1.5,4.4,14)),
      {id:"rail",type:"line",source:"om","source-layer":"transportation",filter:cls(["rail","transit"]),paint:{"line-color":P.rail,"line-width":w(.5,1,2),"line-dasharray":[3,2]}},
      name("road-name","transportation_name",["all",["has","name"],cls(["motorway","trunk","primary","secondary","tertiary","minor"])],11,P.lab,F,{"symbol-placement":"line","text-letter-spacing":.02}),
      name("water-name","water_name",["has","name"],11,P.wlab,F,{"text-max-width":6}),
      name("place-small","place",cls(["suburb","neighbourhood","village","hamlet"]),11,P.lab,F,{minzoom:12}),
      name("place-town","place",cls(["town"]),13,P.place,FB,{minzoom:9}),
      name("place-city","place",cls(["city"]),15,P.place,FB,{minzoom:5})
    ]};
}
let glPromise=null;
function ensureGL(){   // MapLibre GL (+ its Leaflet bridge) only when a vector style is chosen: ~0.8 MB, not needed otherwise
  if(window.L&&L.maplibreGL) return Promise.resolve();
  if(glPromise) return glPromise;
  const load=src=>new Promise((ok,no)=>{ const e=document.createElement("script"); e.src=src; e.onload=ok; e.onerror=()=>no(new Error("load "+src)); document.head.appendChild(e); });
  const css=document.createElement("link"); css.rel="stylesheet"; css.href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"; document.head.appendChild(css);
  return glPromise=load("https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js").then(()=>{ try{ maplibregl.setRTLTextPlugin("https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.min.js",true); }catch(_){} })   // Hebrew / Arabic labels need the RTL text plugin (Safari drew them reversed without it)
      .then(()=>load("https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.2/leaflet-maplibre-gl.js")).catch(e=>{glPromise=null;throw e;});
}
function setMapStyle(id,initial){
  const st=Object.prototype.hasOwnProperty.call(STYLES,id)?STYLES[id]:STYLES.osmL;
  MAP_STYLE=id; store("mapstyle3",id);
  if(!map) return;
  if(baseLayer) baseLayer.remove();
  map.getContainer().classList.remove("invert-dark");
  if(st.vector){
    baseLayer=null; const sel0=$("mapStyle"); if(sel0) sel0.value=id; if(!initial) setUrl();
    ensureGL().then(()=>{ if(MAP_STYLE!==id) return;
      baseLayer=L.maplibreGL({style:pluribusStyle(st.vector),attribution:st.attr}).addTo(map);
      baseLayer.getMaplibreMap?.().on("idle",bridges.scan);
      baseLayer.getMaplibreMap&&baseLayer.getMaplibreMap().on("error",e=>log("map style "+id+": "+((e&&e.error&&e.error.message)||"error"))); })
     .catch(e=>{ log("map style "+id+": "+e.message); toast("Map style failed — back to OpenStreetMap"); setMapStyle("osmL"); });
    return;
  }
  baseLayer=L.tileLayer(styleUrl(st),{maxZoom:st.max,attribution:st.attr}).addTo(map);
  { const bc=baseLayer.getContainer&&baseLayer.getContainer(); if(bc) bc.style.filter=st.filter||""; }   // optional per-style tone (e.g. muted colours)
  let errs=0; baseLayer.on("tileerror",()=>{ if(++errs===4){ log(`map style ${id}: tiles failing${st.carto?" (CARTO key or quota?)":""}`); if(id!=="osmL"&&id!=="osmD"){toast("Map style failed — back to OpenStreetMap");setMapStyle("osmL");} } });
  map.getContainer().classList.toggle("invert-dark",!!st.invert);
  const sel=$("mapStyle"); if(sel) sel.value=id;
  if(!initial) setUrl();
}

// ---------- map ----------
const HAVE_MAP=typeof L!=="undefined";
// One-finger zoom, as in Google Maps: tap, then touch again and drag (down = in, up = out) around the touched point.
// A second tap without a drag is still the plain double-tap zoom; pinch and pan are untouched.
function oneFingerZoom(el,m){
  const TAP_MS=300, TAP_PX=30, START_PX=8, PX_PER_LEVEL=110;
  let tapAt=0, tapX=0, tapY=0, g=null;   // g: the second touch {x,y,z0,at,active}
  const one=e=>e.touches.length===1?e.touches[0]:null;
  el.addEventListener("touchstart",e=>{ const t=one(e);
    if(!t){ g=null; return; }
    if(e.timeStamp-tapAt<TAP_MS&&Math.hypot(t.clientX-tapX,t.clientY-tapY)<TAP_PX) g={x:t.clientX,y:t.clientY,z0:m.zoom(),at:m.pointAt(t),active:false};
    else g=null;
    tapX=t.clientX; tapY=t.clientY; tapAt=0;
  },{capture:true,passive:true});
  el.addEventListener("touchmove",e=>{ const t=one(e); if(!g||!t) return;
    const dy=t.clientY-g.y;
    if(!g.active){ if(Math.abs(dy)<START_PX) return; g.active=true; m.begin(); }
    e.preventDefault(); e.stopPropagation();          // not a pan
    m.zoomAround(g.at,g.z0+dy/PX_PER_LEVEL);
  },{capture:true,passive:false});
  const end=e=>{ if(g?.active){ m.end(); tapAt=0; } else if(e.type==="touchend"&&!e.touches.length) tapAt=e.timeStamp;
    g=null; };
  el.addEventListener("touchend",end,{capture:true,passive:true}); el.addEventListener("touchcancel",end,{capture:true,passive:true});
}
let map=null, stopLayer, hotLayer, trailLayer, estLayer, meLayer, routeLine=null, fitted=false;
const MIN_DELAY_ZOOM=12;
let stopMarks=[], delayBadges=[], mapLabelTimer=0, mapZooming=false;
const busMarkers=new Map();   // ref -> {m, from, to, t0}
const ghostMarkers=new Map();   // key "tt:<start>" -> {m, at}: a timetable trip with no bus seen, where the timetable puts it
const estMarkers=new Map();   // ref -> {m, line, along, fixT, sp}: predicted position, creeping along the road
// Trips appear ~5 min before departure, parked at the first station: a bus still there doesn't move until it leaves.
// Returns the time from which the bus is assumed to be moving.
// @route-model
function goTime(along,fixT,start,stale){ const now=Date.now();
  if(along>=300) return fixT;
  const s=start!=null?start:fixT;
  if(stale) return Math.max(fixT,s);                         // reports stopped before it left: assume it left on time
  if(now<s) return s;                                        // before its departure time: waits
  return now-fixT<3*60000?now:Math.max(fixT,s);              // late but still reported there: leaves now; reports stopped: left on time
}
// Not departed yet: the operator's feed still names the first stop as the bus's next stop (Stride: distance_from_journey_start
// is 0). Late buses are then either waiting at the first stop or still driving there (from the depot or a previous trip),
// so the bus is not moved along the route; it is expected to leave after the typical wait measured for what we see.
// Waits (min after the fix, late trips, raw feed 26-28 Nov, 96 directions): at the first stop 3; driving in, by distance
// to it, <400 m 4, <1.5 km 5, <4 km 10, farther 22. The flag is on 99% of the time at the first stop before departure,
// 86% while driving in, 2.7% after departure; it clears ~1.4 min after the bus leaves.
const ND_AT_MIN=3, ND_IN=[[400,4],[1500,5],[4000,10],[Infinity,22]];
function notDeparted(fx,r,start){
  if(!stops.length) return null;
  const sf=[...fx].reverse().find(f=>!f.live);
  // still driving in although the flag is off: its fixes go backward along the route (e.g. it passed the line's road on its
  // way to the start and is now coming back to it), so it has not started the trip
  const trip=f=>f.siri_ride__scheduled_start_time, back=r._sn&&sf&&fx.some(f=>f!==r&&f._sn&&trip(f)===trip(sf)&&tms(f)<tms(r)&&f._sn.along>r._sn.along+300);
  const flagged=f=>f.distance_from_journey_start===0||(f.next_stop_code!=null&&f.next_stop_code===String(stops[0].code));   // Stride / the raw feed
  if(!sf||(!flagged(sf)&&!back)) return null;
  const s1=stops[0], d=dist(r.lat,r.lon,s1.lat,s1.lon);
  if(r.live&&d>150&&tms(r)>tms(sf)) return null;            // a newer live position away from the first stop: going by that
  if(d>150&&fx.some(f=>f!==r&&tms(f)<tms(r)&&dist(f.lat,f.lon,s1.lat,s1.lon)<=150)) return null;   // was at the first stop, now away from it: it left (the flag clears ~1.4 min late)
  const wait=d<=150?ND_AT_MIN:ND_IN.find(([m])=>d<m)[1];
  return {at:d<=150,d,depT:Math.max(start??-Infinity,tms(r)+wait*60000)};
}
// A quiet bus that had not left: its expected departure, not "leaving now" (that slid every prediction a minute later
// with every minute the feed stayed silent).
const goT=b=>b.nd?(b.stale?b.nd.depT:Math.max(b.nd.depT,Date.now())):goTime(b.along,tms(b.r),b.start,b.stale);
// @end-route-model
const estAlongNow=e=>busNowAlong(e.b);   // congestion-aware when bus speeds exist
// One frame of a glide. A bus moves 1-2 px a second at street zoom, so most frames would move its marker by a small
// fraction of a pixel: write the position only once it is half a device pixel away from the drawn one (and always on
// the last frame). The path and its timing are unchanged; the frames skipped show no visible difference.
function glideTo(e,ll,last){
  if(!last&&map){ const z=map.getZoom(), a=map.project(ll,z), b=map.project(e.m.getLatLng(),z), min=.5/(window.devicePixelRatio||1);
    if(Math.abs(a.x-b.x)<min&&Math.abs(a.y-b.y)<min) return; }
  e.m.setLatLng(ll);
}
function tickEst(jump){
  if(!HAVE_MAP||document.hidden) return;
  for(const[,e]of busMarkers){ if(e.along==null) continue;
    const predicted=tracking.position(e.b);
    if(predicted!=null){ glideOnRoad(e,busNowAlong(e.b)); continue; }   // the median, held so the bus never moves back (strip.js)
    const leavingBayes=e.glide!=null;
    let p=e.fix;
    if(!e.stale||e.b?.r){ const a=estAlongNow(e); if(a-e.along>50) p=pointAt(a); }   // moved on since the report (a quiet bus: by the timetable): on the road at the estimate; else at the report itself
    if(p) jump&&!leavingBayes?placeMarker(e,p):animate(e,p,1000,!leavingBayes);   // 1-s steps at constant speed
  }
  for(const[,g]of ghostMarkers){ const a=g.at(); if(a!=null) g.m.setLatLng(pointAt(a)); }
  tracking.draw();
  scheduleMapLabelLayout();
}
// Glide along the road to the tracker's median. Each glide starts where the previous one is by the clock (whereNow):
// the icon then stays at most one second behind its band even when the browser skips or withholds animation frames.
function glideOnRoad(e,target){
  const key=trafficRoadKey(), start=performance.now();
  let from;
  if(e.roadKey===key&&e.glide) from=e.glide.at(start);
  else{ const [lat,lng]=whereNow(e,start); from=snapHint(lat,lng,e.along,null,false).along; }
  e.roadKey=key;
  cancelAnimationFrame(e.raf);
  const correction=Math.abs(target-from)>60, still=target===from;
  const at=now=>{ const t=REDUCE.matches||still?1:Math.min(1,Math.max(0,(now-start)/1000)); return from+(target-from)*(correction?t*t*(3-2*t):t); };
  e.glide={at};
  e.mv={at:now=>{ if(trafficRoadKey()!==key){ const ll=e.m.getLatLng(); return [ll.lat,ll.lng]; } return pointAt(at(now)); }};
  function step(now){
    const last=REDUCE.matches||still||now>=start+1000;
    glideTo(e,pointAt(at(now)),last);
    if(!last) e.raf=requestAnimationFrame(step);
    else scheduleMapLabelLayout();
  }
  step(start);
}
setInterval(()=>tickEst(false),1000);
if(HAVE_MAP){
  // While zooming, Leaflet stretches the whole SVG layer (CSS scale), which thickens lines until it redraws.
  // Keep the stroke width constant by dividing it by the current stretch at every zoom step.
  // (vector-effect:non-scaling-stroke doesn't counteract a transform on the outer <svg>, notably in Safari.)
  // The stretched layer keeps the coordinates of the zoom it was last drawn at (its "frame") until the gesture ends.
  // A line added or redrawn mid-gesture (a new snapshot redraws the traffic colours) must use that frame too,
  // or it is stretched a second time and sits on the wrong streets until zoomend (RoadStroke reads renderer.frame).
  const KeepWidthSVG=L.SVG.extend({ _updateTransform(center,zoom){
    L.SVG.prototype._updateTransform.call(this,center,zoom);
    const sc=this.stretch=this._map.getZoomScale(zoom,this._zoom);
    for(const id in this._layers){ const l=this._layers[id]; l.setEnvelopeScale?.(sc); if(l._path&&l.options.weight) l._path.style.strokeWidth=sc===1?"":(l.options.weight/sc)+"px"; } },
    _update(){ const skipped=this._map._animatingZoom&&this._bounds;   // Leaflet's own _update does nothing then
      L.SVG.prototype._update.call(this);   // redrawn at the new zoom: back to the normal width
      if(!skipped){ this.frame={zoom:this._map.getZoom(),origin:this._map.getPixelOrigin()}; this.stretch=1; }
      for(const id in this._layers){ const l=this._layers[id]; l.setEnvelopeScale?.(1); if(l._path) l._path.style.strokeWidth=""; } },
    _onZoomEnd(){ this.frame=null; L.SVG.prototype._onZoomEnd.call(this); },   // every line moves to the new zoom; _update follows
    _addPath(l){ L.SVG.prototype._addPath.call(this,l); const sc=this.frame&&this.stretch||1;
      if(sc!==1){ l.setEnvelopeScale?.(sc); if(l._path&&l.options.weight) l._path.style.strokeWidth=(l.options.weight/sc)+"px"; } } });
  map=L.map("map",{zoomControl:false,attributionControl:false,zoomSnap:.25,zoomDelta:.5,wheelPxPerZoomLevel:90,renderer:new KeepWidthSVG({padding:1})});
  { let snap=.25;
    oneFingerZoom(map.getContainer(),{zoom:()=>map.getZoom(),pointAt:t=>map.mouseEventToContainerPoint(t),
      begin(){ snap=map.options.zoomSnap; map.options.zoomSnap=0; map.dragging.disable(); map.fire("zoomstart"); },   // free zoom while dragging
      zoomAround:(pt,z)=>map.setZoomAround(pt,Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),z)),{animate:false}),
      end(){ map.options.zoomSnap=snap; map.dragging.enable(); map.setZoom(map.getZoom()); }}); }
  let MAP_CARRY=null; try{ MAP_CARRY=JSON.parse(sessionStorage.getItem("mapView")||"null"); sessionStorage.removeItem("mapView"); }catch(_){}
  map.setView(MAP_CARRY?[MAP_CARRY.lat,MAP_CARRY.lng]:[32.0,34.9],MAP_CARRY?MAP_CARRY.z:9);
  window.MAP_CARRY=MAP_CARRY; fitted=!!MAP_CARRY?.preserve;
  // Leaflet rounds marker positions to whole pixels; slow movement then looks like x,y,x,y stair steps.
  // SmoothMarker keeps sub-pixel positions (browsers render fractional transforms smoothly).
  window.SmoothMarker=L.Marker.extend({update(){ if(this._icon&&this._map){ const p=this._map.project(this._latlng)._subtract(this._map.getPixelOrigin());   // unrounded (latLngToLayerPoint rounds)
    L.DomUtil.setPosition(this._icon,p); this._icon.style.zIndex=Math.round(p.y+this.options.zIndexOffset); } return this; }});
  L.control.attribution({position:"topright",prefix:false}).addTo(map);
  setMapStyle(MAP_STYLE,true);
  map.createPane("warnPane").style.zIndex=440;    // delay badges: above lines, below stations and buses
  map.createPane("stopsPane").style.zIndex=450;
  { const cp=map.createPane("chevPane"); cp.style.zIndex=435; cp.style.pointerEvents="none"; }   // direction chevrons: above lines, below delay badges and stations   // stations above the route and congestion lines, below bus markers
  stopLayer=L.layerGroup().addTo(map); hotLayer=L.layerGroup().addTo(map); trailLayer=L.layerGroup().addTo(map); estLayer=L.layerGroup().addTo(map); meLayer=L.layerGroup().addTo(map);
  map.on("move resize",scheduleMapLabelLayout);
  $("sheet").addEventListener("transitionend",e=>{if(e.target===$("sheet")&&e.propertyName==="height") scheduleMapLabelLayout();});
  map.on("zoomstart",()=>{mapZooming=true;});
  // Leaflet moves the existing markers with the route. Recheck collisions after the other
  // zoomend handlers update the station and bus labels, before the browser paints.
  map.on("zoomend",()=>{
    mapZooming=false;
    queueMicrotask(()=>{layoutMapLabels();bridges.scan();tracking.draw();});
  });
  layoutMapLabels();
  { let chevT=0; map.on("zoomend moveend",()=>{ clearTimeout(chevT); chevT=setTimeout(drawChevrons,150); }); }   // after the map settles

}else{ $("map").innerHTML='<p style="padding:5em 1em">Map library failed to load. Lists still update.</p>'; log("Leaflet missing"); }
function sheetH(){return $("sheet").getBoundingClientRect().height||190;}
function fitRoute(){ if(!HAVE_MAP) return; const b=routeLine?routeLine.getBounds():(stops.length>1?L.latLngBounds(stops.map(s=>[s.lat,s.lon])):null);
  if(!b) return; const o={paddingTopLeft:[20,70],paddingBottomRight:[20,sheetH()+10]};
  // glide (eased zoom-out-and-in) when coming from another view, e.g. after switching direction; jump only on a cold start
  if(window.MAP_CARRY||fitRoute.done) map.flyToBounds(b,{...o,duration:.9,easeLinearity:.25}); else map.fitBounds(b,o);
  fitRoute.done=true; }

// route geometry (road shape from OSRM, else straight lines)
// @route-model
let road=null, roadFailed=false, routePts=[], routeCum=[0];
function setRoute(pts){routePts=pts;routeCum=[0];for(let i=1;i<pts.length;i++)routeCum.push(routeCum[i-1]+dist(pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]));}
function snap(lat,lon){let best={along:0,d:Infinity};const kx=Math.cos(lat*Math.PI/180)*111320,ky=110540;
  for(let i=1;i<routePts.length;i++){const[ay,ax]=routePts[i-1],[by,bx]=routePts[i];const ux=(bx-ax)*kx,uy=(by-ay)*ky,px=(lon-ax)*kx,py=(lat-ay)*ky,L2=ux*ux+uy*uy;
    const t=L2?Math.max(0,Math.min(1,(px*ux+py*uy)/L2)):0,d=Math.hypot(px-t*ux,py-t*uy);if(d<best.d)best={d,along:routeCum[i-1]+t*(routeCum[i]-routeCum[i-1])};}
  return best;}
// Where the road passes the same place twice (out-and-back lines like 62 Jerusalem use the same street both ways),
// the nearest point is ambiguous. snapCands: the separate passes within 35 m of the nearest one. snapHint picks among
// them by heading (the pass whose direction matches) and then by a distance hint (Stride's distance from the trip
// start, or the vehicle's previous position: buses only move forward). strict: no pass in that direction -> d=Infinity.
function snapCands(lat,lon){ const kx=Math.cos(lat*Math.PI/180)*111320,ky=110540, c=[]; let dmin=Infinity;
  for(let i=1;i<routePts.length;i++){const[ay,ax]=routePts[i-1],[by,bx]=routePts[i];const ux=(bx-ax)*kx,uy=(by-ay)*ky,px=(lon-ax)*kx,py=(lat-ay)*ky,L2=ux*ux+uy*uy;
    const t=L2?Math.max(0,Math.min(1,(px*ux+py*uy)/L2)):0,d=Math.hypot(px-t*ux,py-t*uy); dmin=Math.min(dmin,d);
    c.push({d,along:routeCum[i-1]+t*(routeCum[i]-routeCum[i-1])}); }
  const near=c.filter(x=>x.d<=dmin+35).sort((a,b)=>a.along-b.along), g=[];
  for(const x of near){ const last=g[g.length-1]; if(last&&x.along-last.end<150){ last.end=x.along; if(x.d<last.best.d) last.best=x; } else g.push({end:x.along,best:x}); }
  return g.map(x=>x.best); }
function snapHint(lat,lon,hint,brg,strict){
  if(routePts.length<2) return {along:0,d:Infinity};
  const c=snapCands(lat,lon); if(!c.length) return {along:0,d:Infinity};
  let cs=c;
  if(Number.isFinite(brg)){ const ok=c.filter(x=>angDiff(routeBearing(x.along),brg)<=90); if(ok.length) cs=ok; else if(strict) return {along:c[0].along,d:Infinity}; }
  if(cs.length>1&&Number.isFinite(hint)) return cs.reduce((m,x)=>Math.abs(x.along-hint)<Math.abs(m.along-hint)?x:m);
  return cs.reduce((m,x)=>x.d<m.d?x:m); }
const brgOf=(a,b)=>{const y=Math.sin((b.lon-a.lon)*Math.PI/180)*Math.cos(b.lat*Math.PI/180),x=Math.cos(a.lat*Math.PI/180)*Math.sin(b.lat*Math.PI/180)-Math.sin(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.cos((b.lon-a.lon)*Math.PI/180);return(Math.atan2(y,x)*180/Math.PI+360)%360;};
// our line's buses: snap each fix in time order (fills f._sn), hinted by Stride's distance-from-start or the previous fix
function vehSnaps(fx){ let prev=null;
  for(const f of fx){ if(!f._sn){ const dfs=f.distance_from_journey_start, brg=Number.isFinite(f.bearing)&&f.bearing>0&&f.velocity>0?f.bearing:null;
      f._sn=snapHint(f.lat,f.lon,Number.isFinite(dfs)&&dfs>0?dfs:prev,brg,false); }
    prev=f._sn.along; } }
// nearest point on the road at or after `from` (m); among near-equal matches (within 30 m) the earliest wins
function snapAfter(lat,lon,from){ const kx=Math.cos(lat*Math.PI/180)*111320,ky=110540, c=[];
  for(let i=1;i<routePts.length;i++){ if(routeCum[i]<from) continue; const[ay,ax]=routePts[i-1],[by,bx]=routePts[i];
    const ux=(bx-ax)*kx,uy=(by-ay)*ky,px=(lon-ax)*kx,py=(lat-ay)*ky,L2=ux*ux+uy*uy;
    const t=L2?Math.max(0,Math.min(1,(px*ux+py*uy)/L2)):0, al=Math.max(from,routeCum[i-1]+t*(routeCum[i]-routeCum[i-1]));
    c.push({d:Math.hypot(px-t*ux,py-t*uy),along:al}); }
  if(!c.length) return {along:from,d:Infinity};
  const dmin=Math.min(...c.map(x=>x.d)); return c.filter(x=>x.d<=dmin+30).reduce((m,x)=>x.along<m.along?x:m); }
function pointAt(a){a=Math.max(0,Math.min(a,routeCum[routeCum.length-1]||0));let i=1,hi=routeCum.length-1;
  while(i<hi){const mid=(i+hi)>>>1;if(routeCum[mid]<a)i=mid+1;else hi=mid;}
  if(routePts.length<2) return routePts[0]||[0,0];
  const seg=routeCum[i]-routeCum[i-1],t=seg?(a-routeCum[i-1])/seg:0,A=routePts[i-1],B=routePts[i];return[A[0]+(B[0]-A[0])*t,A[1]+(B[1]-A[1])*t];}
function slice(a,b){const o=[pointAt(a)];for(let i=0;i<routeCum.length;i++)if(routeCum[i]>a&&routeCum[i]<b)o.push(routePts[i]);o.push(pointAt(b));return o;}
const routeLen=()=>routeCum[routeCum.length-1]||0;
function layoutRoute(){
  if(sharedRoute?.ref===String(REF) && sharedRoute.road) road=sharedRoute.road;
  setRoute(road||stops.map(s=>[s.lat,s.lon]));
  // stations in order: each one on the road after the previous one. A plain nearest-point snap fails where the road
  // passes the same place twice (loop lines: start and end are next to each other), and then many stations collapse
  // onto one point and the planned speeds become absurd (every segment showed as a jam).
  let prev=0; for(const s of stops){ s.along=snapAfter(s.lat,s.lon,prev).along; prev=s.along; }
  buildSections();
}
// @end-route-model
function roadSection(a,b){
  let lo=0,hi=routeCum.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(routeCum[m]<=a)lo=m+1;else hi=m;}
  const points=[pointAt(a)];
  for(let i=lo;i<routeCum.length&&routeCum[i]<b;i++)points.push(routePts[i]);
  points.push(pointAt(b));
  return points;
}
// Match each visit to a crossing independently. Route order says nothing
// about road height. Work in local metres and ignore shallow merges.
function routeCrossings(points,cum){
  if(points.length<4)return [];
  const ky=111320,kx=ky*Math.cos(points[0][0]*Math.PI/180);
  const segments=[],out=[];
  for(let i=1;i<points.length;i++){
    const [lat,lon]=points[i-1],x=lon*kx,y=lat*ky,dx=points[i][1]*kx-x,dy=points[i][0]*ky-y;
    const len=Math.hypot(dx,dy);
    if(len)segments.push({i,x,y,dx,dy,len,min:Math.min(x,x+dx),max:Math.max(x,x+dx)});
  }
  segments.sort((a,b)=>a.min-b.min);
  const visit=(s,t)=>({a:cum[s.i-1]+t*(cum[s.i]-cum[s.i-1]),dx:s.dx/s.len,dy:s.dy/s.len});
  for(let i=0;i<segments.length;i++){
    const a=segments[i];
    for(let j=i+1;j<segments.length&&segments[j].min<=a.max;j++){
      const b=segments[j],det=a.dx*b.dy-a.dy*b.dx,sin=Math.abs(det)/(a.len*b.len);
      if(sin<.4||Math.abs(a.i-b.i)<2)continue;
      const x=b.x-a.x,y=b.y-a.y,t=(x*b.dy-y*b.dx)/det,u=(x*a.dy-y*a.dx)/det;
      if(Math.min(t,u)<-1e-7||Math.max(t,u)>1+1e-7)continue;
      let p=visit(a,t),q=visit(b,u);
      if(Math.abs(p.a-q.a)<50)continue;
      if(p.a>q.a)[p,q]=[q,p];
      if(out.some(c=>Math.abs(c.p.a-p.a)<2&&Math.abs(c.q.a-q.a)<2))continue;
      out.push({p,q,sin,lat:(a.y+t*a.dy)/ky,lon:(a.x+t*a.dx)/kx,kx,ky});
    }
  }
  return out;
}
function crossingOrder(c,features){
  const matches=[[],[]];
  for(const {properties:p,geometry:g} of features){
    if(!/^(motorway|trunk|primary|secondary|tertiary|minor|service|busway|street|road)$/.test(p.class))continue;
    const level=Number(p.layer??(p.brunnel==="bridge"?1:p.brunnel==="tunnel"?-1:0));
    if(!Number.isFinite(level))continue;
    for(const line of g.type==="LineString"?[g.coordinates]:g.type==="MultiLineString"?g.coordinates:[]){
      for(let i=1;i<line.length;i++){
        const [lon,lat]=line[i-1],x=(lon-c.lon)*c.kx,y=(lat-c.lat)*c.ky;
        const dx=(line[i][0]-lon)*c.kx,dy=(line[i][1]-lat)*c.ky,len=Math.hypot(dx,dy);
        if(!len)continue;
        const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(len*len)));
        const d=Math.hypot(x+t*dx,y+t*dy);
        if(d>9)continue;
        [c.p,c.q].forEach((v,k)=>{
          const cos=Math.abs(dx*v.dx+dy*v.dy)/len;
          if(cos>.94)matches[k].push({level,score:d+40*(1-cos)});
        });
      }
    }
  }
  const [p,q]=matches.map(list=>{
    list.sort((a,b)=>a.score-b.score);
    const best=list[0];
    if(best&&!list.some(m=>m.score<best.score+2&&m.level!==best.level))return best.level;
  });
  if(p==null||q==null||p===q)return null;
  return p>q?{upper:c.p.a,lower:c.q.a}:{upper:c.q.a,lower:c.p.a};
}

// Only read already loaded road tiles. Cache confirmed matches through pans,
// zooms and snapshot refreshes. Never infer a bridge from a flat junction.
const bridges=(()=>{
  let key="",sites=[],widths=[],signature="",cachedZoom;
  const byCap=new Map();
  function reset(){
    const next=road?JSON.stringify(routePts):"";
    if(next===key)return;
    key=next;sites=road?routeCrossings(routePts,routeCum):[];widths=[];signature="";byCap.clear();
    if(sites.length)queueMicrotask(scan);
  }
  function scan(){
    const gl=baseLayer?.getMaplibreMap?.();
    if(!gl||mapZooming||gl.getZoom()<14||!gl.isStyleLoaded())return;
    const pending=sites.filter(c=>!c.order&&map.getBounds().contains([c.lat,c.lon]));
    if(!pending.length)return;
    const roads=gl.querySourceFeatures("om",{sourceLayer:"transportation"}).map(f=>({properties:f.properties,geometry:f.geometry}));
    let changed=false;
    for(const c of pending){
      c.order=crossingOrder(c,roads);
      if(c.order){
        c.direction=c.order.upper===c.p.a?c.p:c.q;
        c.start=performance.now();
        changed=true;
      }
    }
    if(changed)tracking.draw();
  }
  function update(layers){
    widths=sites.filter(c=>c.order).map(c=>{
      let radius=2.5;
      for(const l of layers)radius=Math.max(radius,ribbonWidth(relativeDensity(l.current,l.peak,c.order.upper))/2);
      const t=REDUCE.matches?1:Math.min(1,(performance.now()-c.start)/320);
      return {...c.order,site:c,radius,open:t*t*(3-2*t)};
    });
    const next=widths.map(c=>[c.lower,c.radius,c.open].join("/")).join(",");
    if(next===signature)return;
    signature=next;byCap.clear();
    map.eachLayer(l=>{if(l instanceof RoadStroke&&!l.options.density&&l.full&&l.cut())l._update();});
    updateChevronVisibility();
  }
  // Walk the lower road independently in each direction until it clears
  // the deck tangent. Bound the search if a ramp turns parallel to the deck.
  function clearance(c,sign,target){
    const {site:s,lower,upper}=c;
    const limit=Math.min(Math.abs(upper-lower)*.24,1.35*target/s.sin);
    let lo=0,hi=limit;
    for(let i=0;i<8;i++){
      const a=(lo+hi)/2,[lat,lon]=pointAt(lower+sign*a);
      const d=Math.abs((lat-s.lat)*s.ky*s.direction.dx-(lon-s.lon)*s.kx*s.direction.dy);
      if(d<target)lo=a;else hi=a;
    }
    return lower+sign*hi;
  }
  // Convert screen clearance to metres on the lower visit. Include round
  // stroke caps and the crossing angle. Fade the gap out at overview scales.
  function gaps(zoom,cap){
    if(zoom<=13||!widths.length)return [];
    if(zoom!==cachedZoom){cachedZoom=zoom;byCap.clear();}
    if(byCap.has(cap))return byCap.get(cap);
    const cuts=[];
    for(const c of widths){
      const m=156543.033928*Math.cos(c.site.lat*Math.PI/180)/2**zoom;
      const target=(c.radius+1.5+cap)*m*Math.min(1,zoom-13)*c.open;
      if(target>0)cuts.push([clearance(c,-1,target),clearance(c,1,target)]);
    }
    cuts.sort((a,b)=>a[0]-b[0]);
    byCap.set(cap,cuts);
    return cuts;
  }
  return {reset,scan,update,gaps,ordered:()=>sites.filter(c=>c.order),opening:()=>widths.some(c=>c.open<1)};
})();
function visibleSpans(lo,hi,cuts){
  const out=[];
  for(const [a,b] of cuts){
    if(a>=hi)break;
    if(a>lo)out.push([lo,a]);
    lo=Math.max(lo,b);
  }
  if(lo<hi)out.push([lo,hi]);
  return out;
}
// Keep original route bounds for fitting. Cut only the rendered geometry,
// in the renderer's original coordinate system throughout animated zoom.
const RoadStroke=HAVE_MAP?L.Polyline.extend({
  setSpans(spans){
    this.spans=spans;
    return this.setLatLngs(spans.map(([a,b])=>roadSection(a,b)));
  },
  // Project in the renderer's frame: mid-gesture that is the zoom the stretched layer was drawn at, otherwise
  // the map's own zoom (the same as Leaflet's latLngToLayerPoint).
  _project(){
    const map=this._map,f=this._renderer?.frame,bounds=new L.Bounds(),rings=[];
    this.zoom=f?f.zoom:map.getZoom();this.origin=f?f.origin:map.getPixelOrigin();
    const walk=lls=>{ if(!lls.length) return;
      if(lls[0] instanceof L.LatLng) rings.push(lls.map(ll=>{ const p=map.project(ll,this.zoom)._round()._subtract(this.origin); bounds.extend(p); return p; }));
      else lls.forEach(walk); };
    walk(this._latlngs);
    this._rings=rings;
    if(this._bounds.isValid()&&bounds.isValid()){ this._rawPxBounds=bounds; this._updateBounds(); }
    this.full=this._rings;this.scale=f&&this._renderer.stretch||1;
    this.cut();
  },
  setEnvelopeScale(scale){
    if(!this.full||scale===this.scale)return;
    this.scale=scale;
    if(this.cut())this._update();
  },
  // A position ribbon is never cut: it lies under the route lines, so an
  // upper road already crosses over it.
  cut(){
    const cuts=this.options.density?[]:bridges.gaps(this.zoom+Math.log2(this.scale),this.options.weight/2);
    const wasCut=this._rings!==this.full;
    this._rings=this.full;
    if(!cuts.length||!this.spans)return wasCut;
    this._rings=this.spans.flatMap(([a,b],i)=>{
      const spans=visibleSpans(a,b,cuts);
      if(spans.length===1&&spans[0][0]===a&&spans[0][1]===b)return [this.full[i]];
      return spans.map(([lo,hi])=>roadSection(lo,hi).map(ll=>this._map.project(ll,this.zoom).subtract(this.origin).round()));
    });
    return true;
  }
}):null;
function roadStroke(a,b,options){return new RoadStroke([],options).setSpans([[a,b]]);}

// Split a closed contour at underpasses without drawing false end caps.
// The third coordinate identifies the visit along the route, even on loops.
function contourPath(points,cuts){
  const xy=p=>p.slice(0,2),mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  let parts=[[...points,points[0]]];
  for(const [lo,hi] of cuts){
    parts=parts.flatMap(line=>{
      const pieces=[];
      let part=null;
      for(let i=1;i<line.length;i++){
        const a=line[i-1],b=line[i],span=b[2]-a[2];
        const at=t=>t===0?a:t===1?b:a.map((v,k)=>v+t*(b[k]-v));
        const ts=[0,...[lo,hi].map(x=>(x-a[2])/span).filter(t=>t>0&&t<1).sort((x,y)=>x-y),1];
        for(let j=1;j<ts.length;j++){
          const m=a[2]+span*(ts[j-1]+ts[j])/2;
          if(m>lo&&m<hi){part=null;continue;}
          if(!part)pieces.push(part=[at(ts[j-1])]);
          part.push(at(ts[j]));
        }
      }
      if(pieces.length>1&&pieces[0][0]===pieces.at(-1).at(-1)){
        const tail=pieces.pop();pieces[0]=tail.concat(pieces[0].slice(1));
      }
      return pieces;
    });
  }
  return parts.map(line=>{
    const closed=line[0]===line.at(-1);
    let d="M"+(closed?mid(line.at(-2),line[0]):xy(line[0]));
    for(let i=0;i<line.length-1;i++)d+="Q"+xy(line[i])+" "+mid(line[i],line[i+1]);
    return d+(closed?"Z":"L"+xy(line.at(-1)));
  }).join("");
}

// What the stations and road on screen were drawn from. A snapshot that brings the same road for the same stations
// keeps them: rebuilding every stop marker, the route line and the chevrons on each poll changed nothing on screen.
let drawnStops=null;
function samePoints(a,b){ if(a===b) return true; if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length) return false;
  for(let i=0;i<a.length;i++){ const p=a[i],q=b[i]; if(!Array.isArray(p)||!Array.isArray(q)||p.length!==q.length) return false; for(let j=0;j<p.length;j++) if(p[j]!==q[j]) return false; }
  return true; }
function stopsDrawnOn(points){ const d=drawnStops;
  return !!d&&fitted&&d.ref===REF&&d.my===MY_STOP&&d.to===TO_STOP&&d.failed===roadFailed&&d.pts===routePts&&d.road===road&&road===routePts&&
    d.stops.length===stops.length&&d.stops.every((s,i)=>s===stops[i])&&samePoints(routePts,points); }
function drawStops(){
  drawnStops=null;
  layoutRoute();
  if(!HAVE_MAP) return;
  // A live snapshot can rebuild the route while the same stations are on screen.
  bridges.reset();
  const previousSides=new Map(stopMarks.map(({stop,label})=>[stop,label.dataset.side]));
  stopLayer.clearLayers(); if(routeLine) routeLine.remove();
  // the road shape, once known; no dashed placeholder (it flickered on load). If the road can't be fetched at all,
  // a faint straight line joins the stations.
  routeLine=road?roadStroke(0,routeLen(),{color:"#1565c0",weight:5,opacity:.65}).addTo(stopLayer)
               :roadFailed?L.polyline(routePts,{color:"#1565c0",weight:2,opacity:.35}).addTo(stopLayer):null;
  stopMarks=[];
  stops.forEach((s,i)=>{
    const mine=s.code===MY_STOP, dest=s.code===TO_STOP, end=i===0||i===stops.length-1;
    // HTML markers (not vector circles): they keep their size while you pinch-zoom
    const kind=mine?" mine":dest?" dest":"", gap=mine||dest?14:11;
    const icon=L.divIcon({className:"",iconSize:[0,0],
      html:`<div class="stn${kind}${stopCls(s)}"></div><div class="stoplbl${kind}" style="--stop-gap:${gap}px">${esc(s.name)}</div>`});
    const marker=L.marker([s.lat,s.lon],{pane:"stopsPane",icon,keyboard:false})
      .on("click",()=>tapStation(s.code)).addTo(stopLayer);
    const [dot,label]=marker.getElement().children;
    const side=previousSides.get(s);
    if(side) label.dataset.side=side;
    stopMarks.push({stop:s,dot,label,gap,priority:mine||dest?0:end?1:2});
  });
  stopMarks.sort((a,b)=>a.priority-b.priority);
  if(!fitted&&stops.length){ if(!meFollowing) fitRoute(); fitted=true; }   // after switching to another line the map glides from where it was to the new route, like the Whole route button
  drawChevrons();   // switched direction/line: keep the map exactly where it was
  scheduleMapLabelLayout();
  drawnStops={ref:REF,my:MY_STOP,to:TO_STOP,failed:roadFailed,pts:routePts,road,stops:[...stops]};
}
// direction chevrons on the route: small white ">" every ~90 px of screen, where there is room (not within 22 px of a
// station); redrawn after each zoom
let chevLayer=null;
function updateChevronVisibility(){
  const cuts=bridges.gaps(map.getZoom(),5);
  chevLayer?.eachLayer(marker=>{
    const a=marker.options.along;
    marker.setOpacity(cuts.some(([lo,hi])=>lo<a&&a<hi)?0:1);
  });
}
function drawChevrons(){ if(!HAVE_MAP||routePts.length<2||!stops.length) return;
  if(!chevLayer) chevLayer=L.layerGroup().addTo(map); chevLayer.clearLayers();
  const L0=routeLen(), z=map.getZoom(); let px=0;
  for(let i=1;i<routePts.length;i++) px+=map.project(routePts[i-1],z).distanceTo(map.project(routePts[i],z));
  if(px<60) return;
  const step=L0*90/px, sp=stops.map(s=>map.project([s.lat,s.lon],z)), vb=map.getBounds().pad(0.3);
  for(let a=step/2;a<L0-step/4;a+=step){ const ll=pointAt(a); if(!vb.contains(ll)) continue;
    const p=map.project(ll,z); if(sp.some(q=>q.distanceTo(p)<22)) continue;
    const ang=routeBearing(a)-90, k=prof?Math.floor(a/prof.C):-1, lv=prof&&k<prof.n?cellLevel(k):null;
    L.marker(ll,{along:a,pane:"chevPane",interactive:false,keyboard:false,icon:L.divIcon({className:"",iconSize:[0,0],
      html:`<svg class="mchev${lv==null?" blue":""}" width="10" height="10" viewBox="-5 -5 10 10" style="transform:translate(-5px,-5px) rotate(${ang.toFixed(0)}deg)"><path d="M-1.8 -2.6 L1.6 0 L-1.8 2.6"/></svg>`})}).addTo(chevLayer); }
  updateChevronVisibility();
}
// ---- the road the bus really drives. A car router (OSRM) asked to pass through every stop loops around blocks where a
// car can't reach a bus stop (bus lanes, one-way streets: Begin Rd in Tel Aviv). So: take the GPS track of a recent trip
// of this line, snap it to the roads with Valhalla's map matching (bus profile), and use it wherever it covers both
// stops of a stretch; the router's path fills the rest (e.g. ends where the bus stopped reporting). Cached for a week.
// @route-model
const VALHALLA="https://valhalla1.openstreetmap.de";
function dec6(s){ let i=0,lat=0,lng=0; const out=[];
  while(i<s.length){ let b,sh=0,r=0; do{b=s.charCodeAt(i++)-63;r|=(b&31)<<sh;sh+=5;}while(b>=32); lat+=(r&1)?~(r>>1):(r>>1);
    sh=0;r=0; do{b=s.charCodeAt(i++)-63;r|=(b&31)<<sh;sh+=5;}while(b>=32); lng+=(r&1)?~(r>>1):(r>>1); out.push([lat/1e6,lng/1e6]); }
  return out; }
function polyCum(P){ const c=[0]; for(let i=1;i<P.length;i++) c.push(c[i-1]+dist(P[i-1][0],P[i-1][1],P[i][0],P[i][1])); return c; }
function projAfter(P,C,lat,lon,from){ const kx=Math.cos(lat*Math.PI/180)*111320,ky=110540; let best={a:from,d:Infinity};
  for(let i=1;i<P.length;i++){ if(C[i]<from) continue; const[ay,ax]=P[i-1],[by,bx]=P[i], ux=(bx-ax)*kx,uy=(by-ay)*ky,px=(lon-ax)*kx,py=(lat-ay)*ky,L2=ux*ux+uy*uy;
    const t=L2?Math.max(0,Math.min(1,(px*ux+py*uy)/L2)):0, d=Math.hypot(px-t*ux,py-t*uy); if(d<best.d-5) best={a:Math.max(from,C[i-1]+t*(C[i]-C[i-1])),d}; }
  return best; }
function polySlice(P,C,a,b,references){
  const at=(x,i)=>{ const span=C[i]-C[i-1], t=span?(x-C[i-1])/span:0; return [P[i-1][0]+(P[i][0]-P[i-1][0])*t,P[i-1][1]+(P[i][1]-P[i-1][1])*t]; };
  let i=1;
  while(i<C.length-1&&C[i]<a) i++;
  const points=[at(a,i)], paces=[];
  for(;i<C.length-1&&C[i]<b;i++) if(C[i]>a){ points.push(P[i]); paces.push(references?.[i-1]||0); }
  points.push(at(b,i)); paces.push(references?.[i-1]||0);
  return {points,paces};
}
let roadPaceShape=null, roadPaces=null;
function setTracedRoad(points,paces){
  road=points;
  roadPaceShape=points;
  roadPaces=Array.isArray(paces)&&paces.length===points.length-1?paces:null;
}
function roadTraceAttributes(data){
  if(typeof data.shape!=="string"||!Array.isArray(data.edges)) return null;
  const points=dec6(data.shape);
  if(points.length<2) return null;
  const paces=Array(points.length-1).fill(0);
  for(const edge of data.edges){
    const a=edge.begin_shape_index,b=edge.end_shape_index;
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>=points.length||a>=b) continue;
    // Static edge speeds omit signals, turns and stops. Use them on highway mainlines.
    if((edge.road_class!=="motorway"&&edge.road_class!=="trunk")||edge.use!=="road") continue;
    const speed=Math.min(edge.speed,edge.speed_limit>0?edge.speed_limit:Infinity,110);
    if(Number.isFinite(speed)&&speed>0) paces.fill(3.6/speed,a,b);
  }
  return {points,paces};
}
async function matchBusTrace(shape){
  const options={shape,costing:"bus",shape_match:"map_snap",trace_options:{search_radius:60}};
  const request=async(path,body)=>{
    const res=await fetch(VALHALLA+path,{method:"POST",signal:AbortSignal.timeout?AbortSignal.timeout(30000):undefined,body:JSON.stringify(body)});
    return res.json();
  };
  try{
    const result=roadTraceAttributes(await request("/trace_attributes",{...options,filters:{action:"include",attributes:[
      "shape","edge.begin_shape_index","edge.end_shape_index","edge.road_class","edge.use","edge.speed","edge.speed_limit"
    ]}}));
    if(result) return result;
  }catch(e){ log("road attributes unavailable: "+e.message); }
  const result=await request("/trace_route",options);
  if(!result.trip) throw Error("map matching: "+(result.error||"no trip"));
  return {points:result.trip.legs.flatMap(l=>dec6(l.shape)),paces:null};
}
function mergeRoadTrace({points:trace,paces:references},fallback,stations){
  const traceCum=polyCum(trace), fallbackCum=polyCum(fallback);
  const points=[], paces=[], traceStops=[], fallbackStops=[];
  let ta=0, fa=0, cov=0;
  for(const s of stations){
    const t=projAfter(trace,traceCum,s.lat,s.lon,ta), f=projAfter(fallback,fallbackCum,s.lat,s.lon,fa);
    traceStops.push(t); fallbackStops.push(f);
    if(t.d<60) ta=t.a;
    fa=f.a;
  }
  for(let i=0;i<stations.length-1;i++){
    const [a,b]=[traceStops[i],traceStops[i+1]];
    // a recorded trip that detoured (around a block and back: 4 of 10 trips of 484 on 3 Dec, 0.55-1.2 km near Karlibach)
    // is not this line's road there: the router's stretch, unless the trip's is about as long
    const routed=fallbackStops[i+1].a-fallbackStops[i].a;
    const useTrace=a.d<60&&b.d<60&&b.a>a.a&&b.a-a.a<=Math.max(routed*1.15,routed+150);
    const seg=useTrace?polySlice(trace,traceCum,a.a,b.a,references):polySlice(fallback,fallbackCum,fallbackStops[i].a,fallbackStops[i+1].a);
    if(useTrace) cov++;
    const previous=points.at(-1);
    if(previous&&dist(...previous,...seg.points[0])>5) seg.paces[0]=0;
    paces.push(...seg.paces);
    points.push(...(previous?seg.points.slice(1):seg.points));
  }
  return {points,paces,cov};
}
// Road caches are keyed by each stop's code AND position (~10 m): a road routed to a stop on the other carriageway
// (a timetable with other stop points, e.g. last week's fallback) drove loops around blocks and stayed cached (484, 2026-11-30)
const roadStopsKey=()=>REF+":"+stops.map(s=>s.code+"@"+(+s.lat).toFixed(4)+","+(+s.lon).toFixed(4)).join(",");
const tracedKey=()=>"road7:"+roadStopsKey();   // road7: traced roads before v262 may hold detours
function tracedFromCache(){   // a traced road kept from earlier (7 days): use it at once
  const key=tracedKey(), c=load(key); if(!c) return false;
  try{ const o=JSON.parse(c); if(Date.now()-o.t<7*864e5){ if(loadTracedRoad.done!==key){ setTracedRoad(o.p,o.paces); loadTracedRoad.done=key; log(`road: traced (cache, ${o.cov}/${stops.length-1} stretches)`); } return true; } }catch(_){}
  return false; }
async function loadTracedRoad(){
  if(stops.length<2||!road||roadFailed) return;
  const key=tracedKey();
  if(tracedFromCache()){ drawStops(); render(); return; }
  if(loadTracedRoad.busy) return; loadTracedRoad.busy=true; const g=DIR_GEN;
  try{
    const now=Date.now(), rr=await getJSON("trace-rides",`${API}/siri_rides/list?siri_route__line_refs=${REF}&scheduled_start_time_from=${new Date(now-8*864e5).toISOString()}&scheduled_start_time_to=${new Date(now-3*3600e3).toISOString()}&limit=12&order_by=scheduled_start_time%20desc`);
    let best=null, bestCov=-1;
    for(const rd of rr.slice(0,4)){ const pos=await getJSON("trace-pos",`${API}/siri_vehicle_locations/list?siri_rides__ids=${rd.id}&limit=3000&order_by=recorded_at_time%20asc`);
      const cov=stops.filter(s=>pos.some(p=>dist(p.lat,p.lon,s.lat,s.lon)<250)).length; if(cov>bestCov){ bestCov=cov; best=pos; } }
    if(!best||best.length<8) throw new Error("no recorded trip");
    const shape=best.map(p=>({lat:p.lat,lon:p.lon,time:Math.round(Date.parse(p.recorded_at_time)/1000)}));
    if(genStale(g)) return;
    const matched=await matchBusTrace(shape);
    if(genStale(g)) return;
    const {points:out,paces,cov}=mergeRoadTrace(matched,road,stops);
    if(cov===0) throw new Error("recorded trip doesn't match the stops");
    setTracedRoad(out,paces); store(key,JSON.stringify({t:Date.now(),p:out,paces,cov})); loadTracedRoad.done=key;
    log(`road: traced from a recorded trip (${best.length} positions), ${cov}/${stops.length-1} stretches; router for the rest`); drawStops(); render();
  }catch(e){ log("traced road not available: "+e.message); }
  finally{ if(!genStale(g)) loadTracedRoad.busy=false; } }
async function loadRoad(){
  if(stops.length<2) return;
  // cached by line + station codes (stable), so the timetable's slightly different coordinates don't cause a re-fetch
  const key="road5:"+roadStopsKey(), oldKey=key;
  if(road&&loadRoad.forKey===key) return;
  const c=load(key)||load(oldKey); if(c){try{road=JSON.parse(c);loadRoad.forKey=key;store(key,c);log(`road: ${road.length} pts (cache)`);tracedFromCache();drawStops();render();return;}catch(_){}}
  if(loadRoad.pending&&loadRoad.pendingKey===key) return loadRoad.pending;   // start-up and the first step both ask
  const g=DIR_GEN; loadRoad.pendingKey=key;
  return loadRoad.pending=(async()=>{ try{
    const coords=stops.map(s=>(+s.lon).toFixed(6)+","+(+s.lat).toFixed(6)).join(";");
    let d;
    try{ d=await getJSON("road(relay)",`${LIVE_BASE}/osrm/${coords}`,TIMEOUT_MS,false); }   // relay caches shapes 24 h
    catch(e){ log("road via relay failed, trying OSRM directly"); d=await getJSON("road",`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`,TIMEOUT_MS,false); }
    if(genStale(g)) return;
    if(d.code!=="Ok") throw new Error("OSRM "+d.code);
    road=d.routes[0].geometry.coordinates.map(([x,y])=>[y,x]); store(key,JSON.stringify(road)); loadRoad.forKey=key; roadFailed=false;
    log(`road: ${road.length} pts, ${(d.routes[0].distance/1000).toFixed(1)} km`); tracedFromCache(); drawStops(); render();
  }catch(e){log("road failed, straight lines: "+e.message); if(!road){ roadFailed=true; drawStops(); render(); } }
  finally{ loadRoad.pending=null; } })();
}
// @end-route-model

function scheduleMapLabelLayout(){
  if((!stopMarks.length&&!delayBadges.length)||mapLabelTimer||document.hidden||mapZooming) return;
  mapLabelTimer=setTimeout(()=>{mapLabelTimer=0;layoutMapLabels();},80);
}
function relativeRect(rect,frame){return {left:rect.left-frame.left,right:rect.right-frame.left,top:rect.top-frame.top,bottom:rect.bottom-frame.top};}
function fitsMapLabel(rect,bounds,occupied,gap=0){
  const {left,right,top,bottom}=rect;
  return left>=bounds.left&&right<=bounds.right&&top>=bounds.top&&bottom<=bounds.bottom&&
    !occupied.some(o=>left-gap<o.right&&right+gap>o.left&&top-gap<o.bottom&&bottom+gap>o.top);
}
function placeStopLabels(marks,bounds,occupied){
  // Earlier stops in the priority order claim space first. New labels default to the right.
  for(const mark of marks){
    const {label,gap,rect}=mark;
    const x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;
    let placement=null;
    if(x>=bounds.left&&x<=bounds.right&&y>=bounds.top&&y<=bounds.bottom){
      const w=mark.w??label.offsetWidth,h=mark.h??label.offsetHeight;   // measured by layoutMapLabels before any write
      const sides=label.dataset.side==="left"?["left","right"]:["right","left"];
      for(const side of sides){
        const left=side==="right"?x+gap:x-gap-w;
        const candidate={left,right:left+w,top:y-h/2,bottom:y+h/2};
        if(fitsMapLabel(candidate,bounds,occupied,1)){placement={side,rect:candidate};break;}
      }
    }
    if(placement){
      if(label.dataset.side!==placement.side) label.dataset.side=placement.side;
      occupied.push(placement.rect);
    }else delete label.dataset.side;
  }
}
function layoutMapLabels(){
  if(mapZooming) return;
  const showDelays=map.getZoom()>=MIN_DELAY_ZOOM;
  const frame=map.getContainer().getBoundingClientRect();
  if(frame.width&&frame.height){
    const bounds={left:4,right:frame.width-4,top:4,bottom:Math.min(frame.bottom,$("sheet").getBoundingClientRect().top)-frame.top-4};
    // All reads first, then the writes: a size read after a write made the browser lay out the page again, once per label.
    const marks=stopMarks.map(m=>({...m,rect:relativeRect(m.dot.getBoundingClientRect(),frame),w:m.label.offsetWidth,h:m.label.offsetHeight}));
    const occupied=marks.map(m=>m.rect);
    for(const el of document.querySelectorAll("#map .bm, #map .bustip, #top .chip")){
      const r=el.getBoundingClientRect();
      if(r.width&&r.height) occupied.push(relativeRect(r,frame));
    }
    const badgeSizes=showDelays?delayBadges.map(b=>{ const l=b.marker.getElement()?.firstElementChild; return l?[l.offsetWidth,l.offsetHeight]:null; }):[];
    placeStopLabels(marks,bounds,occupied);
    if(showDelays) placeDelayBadges(bounds,occupied,badgeSizes);
  }
  map.getPane("warnPane").classList.toggle("delay-overview",!showDelays);
}
function findDelayBadgePosition(anchors,previous,width,height,bounds,occupied){
  const fits=(anchor,dx=0,dy=0,tip="")=>{
    const x=anchor.x+dx,y=anchor.y+dy;
    const rect={left:x-width/2-5,right:x+width/2+5,top:y-height/2-5,bottom:y+height/2+5};
    if(!fitsMapLabel(rect,bounds,occupied)) return null;
    return {index:anchor.index,dx,dy,tip,anchor,rect};
  };
  const gap=30, up=height/2+gap, side=width/2+gap;
  // Keep a badge at the same point on the road when it can slide sideways to clear a label.
  const ordered=previous?[anchors[previous.index],...anchors.filter(a=>a.index!==previous.index)]:anchors;
  for(const anchor of ordered){
    const centered=fits(anchor); if(centered) return centered;
    const offsets=anchor.shiftAcrossX?[[side,0,"left"],[-side,0,"right"]]:[[0,-up,"bottom"],[0,up,"top"]];
    if(previous?.index===anchor.index&&offsets[1][2]===previous.tip) offsets.reverse();
    for(const [dx,dy,tip] of offsets){const candidate=fits(anchor,dx,dy,tip); if(candidate) return candidate;}
  }
  return null;
}
function placeDelayBadges(bounds,occupied,sizes=[]){
  // The badge list is ordered by delay. Earlier badges reserve their space before later ones are placed.
  for(const [k,badge] of delayBadges.entries()){
    const element=badge.marker.getElement(), label=element?.firstElementChild;
    if(!label) continue;
    const [width,height]=sizes[k]||[label.offsetWidth,label.offsetHeight];
    const alongs=[badge.center,...[.5,.4,.6,.25,.75,.1,.9].map(f=>badge.a0+(badge.a1-badge.a0)*f)];
    const anchors=alongs.map((along,index)=>{
      const latLng=pointAt(along), p=map.latLngToContainerPoint(latLng);
      const angle=routeBearing(along)*Math.PI/180;
      return {index,x:p.x,y:p.y,latLng,shiftAcrossX:Math.abs(Math.cos(angle))>=Math.abs(Math.sin(angle))};
    });
    const spot=findDelayBadgePosition(anchors,badge.position,width,height,bounds,occupied);
    element.style.visibility=spot?"":"hidden";
    if(!spot) continue;
    badge.position=spot;
    if(!badge.marker.getLatLng().equals(spot.anchor.latLng)) badge.marker.setLatLng(spot.anchor.latLng);
    label.style.setProperty("--dx",spot.dx+"px");
    label.style.setProperty("--dy",spot.dy+"px");
    label.dataset.tip=spot.tip;
    badge.marker.options.icon.options.popupAnchor=[spot.dx,spot.dy];
    occupied.push(spot.rect);
  }
}
