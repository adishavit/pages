"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- UI: sheet, tabs, buttons ----------
// sheet states: 0 Peek (countdown line + slim strip), 1 Glance (strip + hero), 2 Half, 3 Full. Heights from the content and
// the visible screen height (innerHeight can be inflated by the map's oversized drawing layer).
const vh=()=>Math.round((window.visualViewport&&visualViewport.height)||innerHeight);
function glanceH(){ const sh=$("sheet"), h=$("hero"); if(!h) return 300; return Math.round(h.getBoundingClientRect().bottom-sh.getBoundingClientRect().top+(sh.classList.contains("peek")?60:4)); }
const SNAP=()=>{ const H=vh(), g=Math.min(glanceH(),H*.5); return [132+Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sab"))||0), g, Math.max(g+120,Math.round(H*.55)), H-70]; };
let sheetIdx=1;
function setSheet(i){ sheetIdx=Math.max(0,Math.min(3,i)); const sh=$("sheet");
  // measure the target layout with transitions off: mid-transition (strip still at its minimal height) the normal
  // height came out ~90 px too short and cut the names and the lines under the strip
  sh.classList.add("glide"); sh.classList.toggle("peek",sheetIdx===0);
  const h=SNAP()[sheetIdx]; void sh.offsetHeight; sh.classList.remove("glide");
  document.documentElement.style.setProperty("--h",h+"px"); }
const FONTS=[$("heroMin"),$("heroTxt"),$("heroAt")];
(function drag(){
  // Dragging the panel between its minimal (Peek) and normal (Glance) heights is one continuous transition, both ways:
  // the strip glides between its minimal and normal places (slower than the handle), the lines under it collapse or
  // open, and names and bus tags fade with the drag (not on a timer). Metrics are measured once per drag (measuring
  // during it made the layout flicker). Below Peek / above Glance the normal layouts apply.
  const sh=$("sheet"); let y0=null,h0=0,moved=false, M=null;
  const measure=()=>{ const pk=sh.classList.contains("peek"); sh.classList.add("glide");   // no transitions while measuring
    sh.classList.remove("peek"); const snaps=SNAP(), stripN=$("strip").offsetHeight, ht=$("heroTop").offsetHeight, hn=$("heroNext").offsetHeight;
    const fs=()=>FONTS.map(e=>parseFloat(getComputedStyle(e).fontSize)), fN=fs(), mN=parseFloat(getComputedStyle($("heroSig")).marginTop);
    sh.classList.add("peek"); const strip0=$("strip").offsetHeight, m=getComputedStyle($("stripIn")).transform, ty0=m&&m!=="none"?+(m.match(/-?[\d.]+/g)||[])[5]||0:0;
    const fP=fs(), mP=parseFloat(getComputedStyle($("heroSig")).marginTop);
    sh.classList.toggle("peek",pk); void sh.offsetHeight;   // settle the restored layout while transitions are still off
    sh.classList.remove("glide"); return {snaps,stripN,strip0,ty0,ht,hn,fN,fP,mN,mP}; };   // (else the measuring started transitions: jitter on touch)
  const glide=t=>{ const a=$("strip"), b=$("stripIn"), ht=$("heroTop"), hn=$("heroNext");
    if(t==null){ sh.classList.remove("glide"); for(const e of [a,b,ht,hn,...FONTS,$("heroSig")]) e.style.cssText=""; sh.style.removeProperty("--labA"); return; }
    const e=t*t*(3-2*t);   // smoothstep: eases at both ends
    sh.classList.add("glide"); sh.classList.remove("peek");
    a.style.height=(M.strip0+(M.stripN-M.strip0)*e)+"px";   // no clipping: names/tags are faded instead (clipping flashed them)
    b.style.transform=`translateY(${(M.ty0*(1-e)).toFixed(1)}px)`;
    ht.style.cssText=`max-height:${(M.ht*e).toFixed(1)}px;overflow:hidden;opacity:${e.toFixed(3)}`;
    hn.style.cssText=`max-height:${(M.hn*e).toFixed(1)}px;overflow:hidden;opacity:${e.toFixed(3)}`;
    FONTS.forEach((el,i)=>el.style.fontSize=(M.fP[i]+(M.fN[i]-M.fP[i])*e).toFixed(2)+"px");   // headline text grows/shrinks with the drag, not in one jump
    $("heroSig").style.marginTop=(M.mP+(M.mN-M.mP)*e).toFixed(2)+"px";
    sh.style.setProperty("--labA",Math.max(0,Math.min(1,(t-.45)/.55)).toFixed(3)); };   // names fade in over the upper half
  const down=e=>{ if(e.target.closest&&e.target.closest("button")) return;   // the Details button in the hero
    y0=e.clientY;h0=sh.getBoundingClientRect().height;moved=false;M=measure();
    sh.classList.add("drag");e.target.setPointerCapture&&e.target.setPointerCapture(e.pointerId);};
  const move=e=>{if(y0==null)return;const dy=y0-e.clientY;if(Math.abs(dy)>4)moved=true; if(!moved) return;   // ignore finger tremble
    const nh=Math.max(90,Math.min(vh()-60,h0+dy)), lo=M.snaps[0], hi=M.snaps[1];
    if(nh<=lo){ glide(null); sh.classList.add("peek"); }
    else if(nh>=hi){ glide(null); sh.classList.remove("peek"); }
    else glide((nh-lo)/((hi-lo)||1));
    document.documentElement.style.setProperty("--h",nh+"px");};
  const up=e=>{if(y0==null)return;sh.classList.remove("drag");glide(null);const h=sh.getBoundingClientRect().height,s=M?M.snaps:SNAP();
    if(!moved){setSheet(sheetIdx===1?0:1);}else{let bi=0;s.forEach((v,i)=>{if(Math.abs(v-h)<Math.abs(s[bi]-h))bi=i;});setSheet(bi);}y0=null;};   // tap: normal <-> minimal (from half/full: back to normal); bigger sizes by dragging
  for(const id of ["grab","hero"]){const el=$(id);el.addEventListener("pointerdown",down);el.addEventListener("pointermove",move);el.addEventListener("pointerup",up);el.addEventListener("pointercancel",up);}
})();
if(new URLSearchParams(location.search).has("debug")){ $("diag").hidden=false; $("diag").open=true; }
$("diag").addEventListener("toggle",()=>{ if($("diag").open) $("dbg").textContent=LOG.join("\n"); });
$("moreBtn").addEventListener("click",()=>{ BOARD_ALL=!BOARD_ALL; renderBoard(lastModel); });
$("board").addEventListener("click",e=>{ const r=e.target.closest(".brow[data-ref]"); if(r) selectBus(r.dataset.ref); });
// Details (selected bus): its stop-by-stop times open above "Next at your stop", the panel raised to show them
$("hero").addEventListener("click",e=>{ if(!e.target.closest("#detBtn")) return;
  DETAILS=!DETAILS; renderHero(lastModel); renderBusDetails(lastModel);
  if(DETAILS){ if(sheetIdx<2) setSheet(2); $("panes").scrollTop=0; } });
$("diagram").addEventListener("click",e=>{const r=e.target.closest(".srow");if(r)tapStation(r.dataset.code);});
let lensFT=50, lensFRaf=0, lensFPrev=0;
function setLensTarget(f,jump){ lensFT=f;
  if(jump){ lensF=f; cancelAnimationFrame(lensFRaf); lensFRaf=0; return; }
  if(!lensFRaf){ lensFPrev=0; lensFRaf=requestAnimationFrame(function step(now){ const dt=Math.min(64,now-(lensFPrev||now-16)); lensFPrev=now;
    lensF+=(lensFT-lensF)*(1-Math.exp(-dt/60)); if(Math.abs(lensFT-lensF)<0.05) lensF=lensFT;
    renderStrip(lastModel||[]); lensMap(); lensFRaf=lensF===lensFT?0:requestAnimationFrame(step); }); } }
const LENS_SETTLE_MS=950;   // lens settling back to normal
// After Effects' "Easy Ease" (F9): cubic-bezier(.333,0,.667,1), 33.3% influence on both keyframes
function cubicBezier(x1,y1,x2,y2){ const B=(t,a,b)=>3*a*t*(1-t)*(1-t)+3*b*t*t*(1-t)+t*t*t, dB=(t,a,b)=>3*a*(1-t)*(1-t)+6*(b-a)*t*(1-t)+3*(1-b)*t*t;
  return u=>{ if(u<=0) return 0; if(u>=1) return 1; let t=u; for(let i=0;i<8;i++){ const d=dB(t,x1,x2); if(Math.abs(d)<1e-6) break; t-=(B(t,x1,x2)-u)/d; t=Math.max(0,Math.min(1,t)); } return B(t,y1,y2); }; }
const easyEase=cubicBezier(1/3,0,2/3,1);
const smootherstep=t=>t*t*t*(t*(t*6-15)+10);   // Perlin: zero speed and zero acceleration at both ends
const easeOut=t=>1-Math.pow(1-t,3), easeInOut=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
// ---- the map follows the lens: it frames the stretch of route under the magnified part (outlined), following the
// finger smoothly (per-frame exponential smoothing of centre and zoom = a natural ease-out that never stops and restarts),
// and stays there when the lens closes ----
let lensMapSaved=null, lensMapUser=false, lensMapProg=false, lensHi=null, lensMapTgt=null, lensMapRaf=0, lensMapPrevT=0, lensMapBack=false;
const LENS_MAP_SPAN=75, LENS_MAP_TAU=140, LENS_MAP_MAXZ=17;   // px of strip each side framed; smoothing time constant (ms)
function lensWindowAlong(){
  const {loop,ppu}=lensUnits(), w=LENS_MAP_SPAN/ppu, xs=stops.map((_,i)=>loop?loopP(stripU[i]):stripX0[i]);
  const idx=stops.map((_,i)=>i).filter(i=>Math.abs(xs[i]-lensF)<=w);
  if(idx.length<2){ const o=stops.map((_,i)=>i).sort((a,b)=>Math.abs(xs[a]-lensF)-Math.abs(xs[b]-lensF)); idx.splice(0,idx.length,o[0],o[1]); }
  return [stops[Math.min(...idx)].along,stops[Math.max(...idx)].along]; }
function lensMapStep(now){
  lensMapRaf=0; if(!lensMapTgt||!HAVE_MAP) return;
  const dt=Math.min(64,now-(lensMapPrevT||now-16)); lensMapPrevT=now;
  const a=1-Math.exp(-dt/LENS_MAP_TAU), c=map.getCenter(), z=map.getZoom(), t=lensMapTgt;
  const nz=z+(t.z-z)*a, nlat=c.lat+(t.c.lat-c.lat)*a, nlng=c.lng+(t.c.lng-c.lng)*a;
  const done=Math.abs(t.z-nz)<0.01&&map.latLngToContainerPoint(t.c).distanceTo(map.latLngToContainerPoint([nlat,nlng]))<0.5;
  lensMapProg=true; map.setView(done?t.c:[nlat,nlng],done?t.z:nz,{animate:false}); lensMapProg=false;
  if(done){ lensMapTgt=null; if(lensMapBack){ lensMapBack=false; map.options.zoomSnap=.25; } return; }
  lensMapRaf=requestAnimationFrame(lensMapStep); }
function lensMapGo(c,z){ lensMapTgt={c:L.latLng(c),z}; map.options.zoomSnap=0;   // fractional zoom while gliding
  if(!lensMapRaf){ lensMapPrevT=0; lensMapRaf=requestAnimationFrame(lensMapStep); } }
function lensMap(){
  if(!HAVE_MAP||!stripX0||routePts.length<2) return;
  if(!lensMapSaved){ lensMapSaved=lensMapBack&&lensMapTgt?{c:lensMapTgt.c,z:lensMapTgt.z}:{c:map.getCenter(),z:map.getZoom()}; lensMapBack=false; lensMapUser=false; }   // reopened while gliding back: keep the original view
  const [a0,a1]=lensWindowAlong(), pts=slice(a0,a1);
  if(!lensHi) lensHi=L.polyline(pts,{color:"#000",weight:12,opacity:.16,interactive:false,lineCap:"round"}).addTo(map); else lensHi.setLatLngs(pts);
  if(lensMapUser) return;   // the user took over the map: keep the outline, stop moving it
  const cz=map._getBoundsCenterZoom(L.latLngBounds(pts),{paddingTopLeft:L.point(30,80),paddingBottomRight:L.point(30,sheetH()+20)});
  browseMap();
  lensMapGo(cz.center,Math.min(LENS_MAP_MAXZ,cz.zoom)); }
function lensMapEnd(){
  if(lensHi){ lensHi.remove(); lensHi=null; }
  // the map stays where the lens took it (no jump back): let a glide in progress finish, then snap to quarter zooms again
  if(!lensMapTgt) map.options.zoomSnap=.25; else lensMapBack=true;
  lensMapSaved=null; }
if(HAVE_MAP) map.on("zoomend",()=>{ if(lastModel) for(const b of lastModel){ const e=busMarkers.get(b.ref); if(e) e.m.setIcon(busIcon(b)); } });   // roomy / narrow tag follows the zoom
if(HAVE_MAP) map.on("dragstart zoomstart",()=>{ if(lensMapSaved&&!lensMapProg){ lensMapUser=true; lensMapTgt=null; map.options.zoomSnap=.25; } });
function stationAt(cx,cy,filter){ const r=$("stripIn").getBoundingClientRect(), fx=cx-r.left, fy=cy-r.top; let bi=-1,bd=Infinity;
  stops.forEach((st,i)=>{ if(filter&&!filter(i)) return; let d;
    if(LOOPK>=0&&LG){ const q=loopAt(stripU[i]); d=Math.hypot(q.x-fx,(q.y-fy)*1.5); } else d=Math.abs(SX(i)*r.width/100-fx);
    if(d<bd){bd=d;bi=i;} }); return {i:bi,d:bd}; }
// screen size changed (rotation, split view, browser bars): the strip's track is drawn in pixels, so redraw it and
// re-fit the panel. (Without this the track kept its old width after rotating while the stations, in %, stretched.)
{ let rzT=0, rzRaf=0, lastW=0; const onResize=()=>{
    if(!rzRaf) rzRaf=requestAnimationFrame(()=>{ rzRaf=0; const w=$("stripIn").clientWidth;   // strip: redrawn live, once per frame
      if(w!==lastW){ lastW=w; renderStrip(lastModel||[]); } });
    clearTimeout(rzT); rzT=setTimeout(()=>{ setSheet(sheetIdx); if(HAVE_MAP) map.invalidateSize(); },120); };   // panel/map: once it settles
  addEventListener("resize",onResize); addEventListener("orientationchange",onResize);
  if(window.visualViewport) visualViewport.addEventListener("resize",onResize); }
(function lens(){   // tap = pick a station; press-and-hold or slide = fisheye lens (keeps the finger for the whole touch).
  // On release the lens stays open ("parked") so a second tap can pick a station among the spread-out ones; a new slide
  // moves it again; a tap on empty strip, picking a station, or 2.5 s without touching closes it.
  const el=$("strip"); let raf=0, down=false, x0=0, y0=0, moved=false, lensOn=false, holdT=0, lastX=50, parked=false, parkT=0;
  const draw=()=>{raf=0; renderStrip(lastModel||[]);};
  const ask=()=>{ if(!raf) raf=requestAnimationFrame(draw); };
  let lastY=0;
  const at=(x,y)=>{const r=$("stripIn").getBoundingClientRect(), p=Math.max(0,Math.min(100,(x-r.left)/r.width*100));
    return LOOPK>=0&&LG?loopProj(x-r.left,y-r.top):p; };
  const startLens=()=>{ if(lensOn||!down) return; lensOn=true; clearTimeout(holdT); cancelAnimationFrame(lensAnim);
    setLensTarget(at(lastX,lastY),!parked&&lensK<=0); el.classList.add("lensing");
    const s0=performance.now(), k0=lensK; lensSpread=1; const grow=now=>{ const t=Math.min(1,(now-s0)/180); lensK=k0+(1-k0)*easeOut(t); ask(); lensMap(); if(t>=1) lensK=1; if(lensK<1&&down) lensAnim=requestAnimationFrame(grow); };
    lensAnim=requestAnimationFrame(grow); };
  const closeLens=()=>{ parked=false; clearTimeout(parkT); lensOn=false; cancelAnimationFrame(lensAnim);
    const s0=performance.now(), k0=lensK; const shrink=now=>{ const u=Math.min(1,(now-s0)/LENS_SETTLE_MS), e=easyEase(u);
      // deflates like a bubble: the magnified area shrinks inward (to 60% of its width) while it flattens to nothing
      lensSpread=u>=1?1:1-0.4*e; lensK=u>=1?0:k0*(1-e); ask();
      if(lensK>0) lensAnim=requestAnimationFrame(shrink); else el.classList.remove("lensing"); };
    lensAnim=requestAnimationFrame(shrink); lensMapEnd(); };
  let tagRef=null, dragSel=null;
  const dragEta=()=>{ try{ lastModel=buildModel(); renderHero(lastModel); }catch(_){} };   // the headline (ETA) follows the dragged station while dragging, not only on release
  el.addEventListener("pointerdown",e=>{ clearTimeout(parkT); down=true; moved=false; lensOn=false; x0=lastX=e.clientX; y0=lastY=e.clientY;
    const tg=e.target.closest&&e.target.closest(".sbus"); tagRef=tg?tg.id.replace(/^sb-/,""):null;
    // press on (or within 18 px of) my From / To station: drag it along the line
    dragSel=null; if(!tagRef){ const h=stationAt(e.clientX,e.clientY); const c=h.i>=0&&h.d<=18?stops[h.i].code:null;
      if(c&&c===MY_STOP) dragSel={kind:"from",orig:c}; else if(c&&c===TO_STOP) dragSel={kind:"to",orig:c}; }
    try{ el.setPointerCapture(e.pointerId); }catch(_){}
    holdT=setTimeout(startLens,180); e.preventDefault(); });
  el.addEventListener("pointermove",e=>{ if(!down) return; lastX=e.clientX; lastY=e.clientY;
    if(!moved&&Math.hypot(e.clientX-x0,e.clientY-y0)>6){ moved=true; startLens(); }
    if(lensOn){ setLensTarget(at(e.clientX,e.clientY)); }
    if(dragSel&&moved){   // the station follows the finger, snapping to stations; From stays before To and vice versa
      const fi=stops.findIndex(x=>x.code===MY_STOP), ti=stops.findIndex(x=>x.code===TO_STOP);
      const ok=dragSel.kind==="from"?(i=>(ti<0||i<ti)&&stops[i].pu!==1):(i=>i>fi&&stops[i].dof!==1);
      const h=stationAt(e.clientX,e.clientY,ok); if(h.i>=0){ const c=stops[h.i].code;
        if(dragSel.kind==="from"&&c!==MY_STOP){ MY_STOP=c; ask(); dragEta(); } else if(dragSel.kind==="to"&&c!==TO_STOP){ TO_STOP=c; ask(); dragEta(); } } } });
  const release=e=>{ if(!down) return; down=false; clearTimeout(holdT); try{ el.releasePointerCapture(e.pointerId); }catch(_){}
    if(dragSel&&moved){ const d=dragSel; dragSel=null;   // commit the dragged station (or put it back on cancel)
      if(e.type!=="pointerup"){ if(d.kind==="from") MY_STOP=d.orig; else TO_STOP=d.orig; ask(); }
      else if(d.kind==="from"&&MY_STOP!==d.orig) setMyStop(MY_STOP); else if(d.kind==="to"&&TO_STOP!==d.orig) setToStop(TO_STOP);
      lensOn=false; parked=true; cancelAnimationFrame(lensAnim); clearTimeout(parkT); parkT=setTimeout(closeLens,2500); return; }
    dragSel=null;
    if(!lensOn){   // quick tap: a bus tag selects that bus; elsewhere the nearest station (in the lens if it's open)
      const wasParked=parked;
      if(e.type==="pointerup"&&tagRef){ selectBus(tagRef); if(wasParked) closeLens(); return; }
      let hit=false;
      if(e.type==="pointerup"&&stripX0){ const r=$("stripIn").getBoundingClientRect(), xp=(e.clientX-r.left)/r.width*100; let bi=-1,bd=Infinity;
        const fx=e.clientX-r.left, fy=e.clientY-r.top;   // racetrack: nearest station dot on screen
        stops.forEach((st,i)=>{ let d; if(LOOPK>=0&&LG){ const q=loopAt(stripU[i]); d=Math.hypot(q.x-fx,(q.y-fy)*1.5)/r.width*100; } else d=Math.abs(SX(i)-xp);
          if(d<bd){bd=d;bi=i;} });
        if(bi>=0&&bd*r.width/100<=24){ hit=true; tapStation(stops[bi].code); } }
      if(wasParked) closeLens();          // picked a station, or tapped empty strip: close
      return; }
    lensOn=false; parked=true; cancelAnimationFrame(lensAnim);   // keep it open for a second tap
    clearTimeout(parkT); parkT=setTimeout(closeLens,2500); };
  el.addEventListener("pointerup",release); el.addEventListener("pointercancel",release);
  // screen readers / keyboard: activation arrives as a click (detail 0) or Enter on a station
  el.addEventListener("click",e=>{ const d=e.target.closest(".sd"); if(d&&e.detail===0) tapStation(d.dataset.code); });
  el.addEventListener("keydown",e=>{ const d=e.target.closest(".sd"); if(d&&(e.key==="Enter"||e.key===" ")){e.preventDefault();tapStation(d.dataset.code);} });
})();
function openPicker(on,noFocus){ const el=$("pick"); el.hidden=!on; if(on){ pickOpts=null; searchReset(); renderLineOpts(); renderRecent(); if(!noFocus) try{ $("lineIn").focus({preventScroll:true}); }catch(_){} } }   // focus in the tap: the phone keyboard comes up at once
$("lineChip").addEventListener("click",e=>{
  if(e.target.closest("#swap")){const pk=dirPick(); if(pk){toast("Switching direction…"); if(String(pk.route_short_name)===String(LINE)) switchDirInPlace(pk.line_ref); else switchTo(pk.line_ref,pk.route_short_name);} return;}
  openPicker($("pick").hidden);});
$("pickX").addEventListener("click",()=>openPicker(false));
$("recent").addEventListener("click",e=>{const b=e.target.closest(".opt");if(b)switchTo(b.dataset.ref,b.dataset.line);});
if(HAVE_MAP) map.on("click",()=>openPicker(false));
$("btnFit").addEventListener("click",()=>{ browseMap(); fitRoute(); });
(function(){const cb=$("alignFacing"); cb.checked=ALIGN_FACING;
  cb.addEventListener("change",()=>{ ALIGN_FACING=cb.checked; store("alignFacing",ALIGN_FACING?null:"0"); render(); }); })();
(function(){const sel=$("mapStyle"); sel.innerHTML=Object.entries(STYLES).map(([k,v])=>`<option value="${k}">${esc(v.name)}</option>`).join(""); sel.value=MAP_STYLE;
  sel.addEventListener("change",()=>setMapStyle(sel.value));})();
$("accReset").addEventListener("click",()=>{acc={};store(accKey(),null);renderAccuracy();toast("Accuracy stats reset");});
// line & stop search: js/search.js
$("copyLog").addEventListener("click",()=>{const txt=$("ver").textContent+"\n"+LOG.join("\n");
  const sel=()=>{const r=document.createRange();r.selectNodeContents($("dbg"));const w=getSelection();w.removeAllRanges();w.addRange(r);toast("Selected: use Copy");};
  try{navigator.clipboard.writeText(txt).then(()=>toast("Log copied"),sel);}catch(_){sel();}});
// Experimental tracking is entirely local. One worker processes the newest
// pending job per trip. No second upstream poll and no writes to Classic scores.
// Match the 5 px road at zero density. A square root keeps secondary
// peaks legible without imposing a Gaussian shape on the distribution.
const ribbonWidth=density=>5+31*Math.sqrt(Math.max(0,Math.min(1,density)));
function relativeDensity({first,width,values},peak,a){
  const u=a/width-first-.5,i=Math.floor(u),f=u-i;
  return peak>0?((values[i]||0)*(1-f)+(values[i+1]||0)*f)/peak:0;
}
const POSITION_BANDS=[
  {mass:.50,fraction:.52,opacity:.68},
  {mass:.95,fraction:.79,opacity:.56}
];
// Equal tails give one nested interval per probability, even across several
// density peaks. The shading still shows valleys inside the outline.
function positionIntervals({first,width,mass},end){
  const total=mass.reduce((s,v)=>s+v,0);
  function quantile(q){
    let remaining=q*total;
    for(let i=0;i<mass.length;i++){
      if(mass[i]>0&&remaining<=mass[i]){
        const a=(first+i)*width;
        return Math.min(end,a+Math.min(width,end-a)*remaining/mass[i]);
      }
      remaining-=mass[i];
    }
    return end;
  }
  return POSITION_BANDS.map(({mass:p})=>[quantile((1-p)/2),quantile((1+p)/2)]);
}
// On the inside of a tight bend the offset edge can fold back across itself.
// Splice at the crossing before fitting the rounded SVG curve. Limit the
// search to local folds so a genuine route loop survives at street scale.
function trimOffsetFolds(points,radius){
  const out=[],dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  let corner=null;
  for(let i=0;i<points.length;i++){
    const d=points[i];
    if(corner&&i<points.length-1&&dist(corner,d)<radius*.6)continue;
    corner=null;
    const c=out.at(-1);
    if(c&&dist(c,d)<1e-7)continue;
    let length=0;
    for(let j=out.length-3;j>=0;j--){
      const a=out[j],b=out[j+1];
      length+=dist(b,out[j+2]);
      if(length>12*radius)break;
      const ux=b[0]-a[0],uy=b[1]-a[1],vx=d[0]-c[0],vy=d[1]-c[1];
      const det=ux*vy-uy*vx;
      if(Math.abs(det)<1e-9)continue;
      const dx=c[0]-a[0],dy=c[1]-a[1];
      const t=(dx*vy-dy*vx)/det,u=(dx*uy-dy*ux)/det;
      if(t<0||t>1||u<0||u>1)continue;
      corner=a.map((v,k)=>v+t*(b[k]-v));
      out.length=j+1;
      while(out.length>1&&dist(out.at(-1),corner)<radius*.6)out.pop();
      out.push(corner);
      break;
    }
    if(!corner||i===points.length-1||dist(corner,d)>=radius*.6)out.push(d);
  }
  return out;
}
// Interpolate each crossing along the road. Separate peaks can produce
// several disjoint sections at any one probability level.
function contourIntervals({first,width,values},level,end){
  const lines=[];
  let prev=0,start=0;
  for(let i=0;i<=values.length;i++){
    const v=values[i]||0;
    if((prev<level)!==(v<level)){
      const x=Math.max(0,Math.min(end,width*(first+i-.5+(level-prev)/(v-prev))));
      if(v>=level)start=x;
      else if(x>start)lines.push([start,x]);
    }
    prev=v;
  }
  return lines;
}
const tracking=(()=>{
  const mode=$("trackingMode"), bands=$("trackingBands"), fixes=$("trackingFixes"), status=$("trackingStatus");
  mode.value=load("trackingMode")==="bayes"?"bayes":"classic";
  bands.value=["off","all"].includes(load("trackingBands"))?load("trackingBands"):"selected";
  fixes.checked=load("trackingFixes")!=="off";
  let worker=null,busy=false,serial=0,paint=0,failed=false;
  const jobs=new Map(),ribbons=new Map();
  const enabled=()=>mode.value==="bayes";
  const trip=b=>[DIR_GEN,trafficRoadKey(),b.ref,b.start].join("/");
  function result(b){
    if(!enabled()||!b||b.stale||b.nd) return null;
    const r=jobs.get(b.ref);
    if(!r?.result||r.trip!==trip(b)||Date.now()-r.result.t>900000) return null;
    return r.result;
  }
  function position(b){
    const r=result(b); if(!r) return null;
    return medianAt(r,Math.max(0,(Date.now()-r.t)/1000));
  }
  function medianAt(r,seconds){
    const u=seconds/r.medianStep,i=Math.floor(u);
    const lo=r.medians[i],hi=r.medians[i+1]??lo;
    return lo==null?null:lo+(hi-lo)*(u-i);
  }
  // The arrival summary for the current age carries the same "no newer
  // report yet" evidence as the position on the map (bayes.js etaFrames).
  function prediction(b,s){
    const r=result(b), e=r?.eta?.[stops.indexOf(s)];
    if(!e||s.along<=b.along) return null;
    const now=Date.now(), c=Math.min(e.length/5-1,Math.floor(Math.max(0,now-r.t)/1000/r.step)), o=c*5, at=x=>r.t+1000*x;
    return {src:"bayes",t:Math.max(now,at(e[o+1])),lo:at(e[o]),hi:at(e[o+2]),reached:e[o+3],withinFive:e[o+4]};
  }
  const percent=x=>x>=.995?"≥99%":x<.005?"<1%":Math.round(x*100)+"%";
  // the Bayesian 80% range as one plain phrase ("" for other methods): shown after "in N min" under the headline
  function range(p){
    if(p?.src!=="bayes") return "";
    return "80% range "+hm(p.lo)+"–"+hm(p.hi)+(p.reached>=.05?" · "+percent(p.reached)+" already reached":"");
  }
  function detail(p){ const r=range(p); return r?'<div class="forecastRange">'+r+'</div>':""; }
  function redraw(){
    if(!paint) paint=setTimeout(()=>{
      paint=0;
      if(document.hidden) return;
      // A completed forecast changes no road geometry, traffic label or stop.
      // Use a fresh array to invalidate the per-render departure memo.
      const model=lastModel=lastModel.slice();
      showStatus(model);
      renderMap(model,true); renderBoard(model); renderHero(model); renderStrip(model); renderBusDetails(model);
    },120);
  }
  function stop(){
    worker?.terminate();worker=null;busy=false;jobs.clear();
  }
  function unavailable(){
    stop();failed=true;status.textContent="Bayesian tracking unavailable. Using Classic.";
    redraw();
  }
  function pump(){
    if(busy||failed||!enabled()) return;
    const selected=jobs.get(SEL_BUS);
    const job=selected?.pending?selected:[...jobs.values()].find(j=>j.pending);
    if(!job) return;
    if(!worker){
      try{worker=new Worker("./bayes.js?v="+VERSION);}
      catch(_){unavailable();return;}
      worker.onerror=unavailable;
      worker.onmessage=({data})=>{
        busy=false;
        const j=jobs.get(data.id.ref);
        if(j?.id===data.id.n){
          j.result=data.result;
          if(data.error) log("Bayesian tracking: "+data.error);
          redraw();
        }
        pump();
      };
    }
    busy=true;worker.postMessage(job.pending);job.pending=null;
  }
  function sync(model){
    if(!enabled()||failed) return;
    const active=model.filter(b=>!b.stale&&!b.nd&&b.off<200&&b.fx?.length&&routeLen()>0&&stops.length>1);
    const stations=stops.map(s=>({code:s.code,along:s.along}));
    // An unrelated redraw must not resubmit a forecast or restart its clock.
    const legs=active.length?[...routeLegs(0,routeLen())]:[];
    const road=JSON.stringify([stations,legs]);
    const keep=new Set();
    for(const b of active){
      const observations=b.fx.filter(f=>f._sn?.d<200&&tms(f)>=tms(b.r)-12*60000&&
        (!b.start||!f.siri_ride__scheduled_start_time||Date.parse(f.siri_ride__scheduled_start_time)===b.start))
        .map(f=>({t:tms(f),a:f._sn.along,off:f._sn.d,code:f.next_stop_code,order:f.stop_order}));
      if(!observations.length||observations.at(-1).t!==tms(b.r)) continue;
      keep.add(b.ref);
      const id=trip(b),key=JSON.stringify(observations),old=jobs.get(b.ref);
      if(old?.trip===id&&old.road===road&&old.key===key) continue;
      const n=++serial;
      jobs.set(b.ref,{trip:id,road,key,id:n,result:old?.trip===id?old.result:null,
        pending:{id:{ref:b.ref,n},legs,stops:stations,fixes:observations}});
    }
    for(const ref of jobs.keys()) if(!keep.has(ref)) jobs.delete(ref);
    showStatus(model);
    pump();
  }
  function showStatus(model){
    if(!enabled()||failed) return;
    const count=model.filter(b=>result(b)).length;
    status.textContent=count+" of "+model.length+" buses using Bayesian estimates. Others use Classic. Experimental ranges are uncalibrated.";
  }
  // Interpolate density itself between forecast frames and on GPS correction.
  // Persistent Leaflet paths follow pan and zoom in the same SVG as the road.
  const key='<div class="bandKey">Estimated position now '+POSITION_BANDS.map(b=>
    '<span><i><em style="opacity:'+b.opacity+'"></em></i>'+Math.round(100*b.mass)+'%</span>').join('')+'</div>';
  $("positionKey").innerHTML=key;
  let animation=0,lastPaint=0;
  function blend(a,b,u){
    if(u<=0)return a;
    if(u>=1||a===b)return b;
    const first=Math.min(a.first,b.first);
    const end=Math.max(a.first+a.values.length,b.first+b.values.length);
    function mix(field){
      const out=new Float32Array(end-first);
      for(let i=0;i<a[field].length;i++)out[a.first-first+i]=(1-u)*a[field][i];
      for(let i=0;i<b[field].length;i++)out[b.first-first+i]+=u*b[field][i];
      return out;
    }
    return {first,width:a.width,values:mix("values"),mass:mix("mass")};
  }
  // Bend an ellipse around the road. Each end lands on a position quantile.
  // Use subpixel coordinates in the same SVG as traffic. During pinch the
  // original projection stays fixed and only the lateral radius compensates
  // for the shared scale, just like the road stroke.
  const Envelope=HAVE_MAP?L.Path.extend({
    initialize(options){L.setOptions(this,options);},
    // A hairline backing keeps the pale outer contour legible where the
    // density fades into light roads. Share its exact path and zoom transform.
    onAdd(map){
      L.Path.prototype.onAdd.call(this,map);
      if(this.options.backing){
        const edge=this.edge=L.SVG.create("path");
        edge.setAttribute("fill","none");
        edge.setAttribute("stroke","#26387a");
        edge.setAttribute("stroke-opacity",".26");
        edge.setAttribute("stroke-linecap","round");
        edge.setAttribute("stroke-linejoin","round");
        this._path.before(edge);
        this._update();
      }
    },
    onRemove(map){
      this.edge?.remove();this.edge=null;
      L.Path.prototype.onRemove.call(this,map);
    },
    setInterval(a,b,frame,peak){this.range=[a,b];this.frame=frame;this.peak=peak;return this.redraw();},
    setEnvelopeScale(scale){
      if(scale===this.scale)return;
      this.scale=scale;
      this._update();
      if(scale!==pinch){pinch=scale;occlude();}
    },
    _project(){
      this.zoom=this._map.getZoom();
      this.origin=this._map.getPixelOrigin();
      this.scale=1;
    },
    _update(){
      if(!this.range||!this.origin||routePts.length<2)return;
      const [lo,hi]=this.range,span=hi-lo;
      const project=a=>this._map.project(pointAt(a),this.zoom).subtract(this.origin);
      const metresPerPixel=156543.033928*Math.cos(pointAt((lo+hi)/2)[0]*Math.PI/180)/2**this.zoom;
      const radius=this.options.fraction*ribbonWidth(1)/(2*this.scale);
      const reach=radius*metresPerPixel;
      const n=Math.min(320,Math.max(28,Math.ceil(span/metresPerPixel/4)));
      // Long, narrow ellipses have pointed tips. Round them progressively
      // while keeping the ends exactly on the two quantiles.
      const power=Math.max(2,Math.min(24,span/reach));
      const left=[],right=[];
      for(let i=0;i<=n;i++){
        const theta=Math.PI*i/n,t=(1-Math.cos(theta))/2,a=lo+span*t;
        const density=relativeDensity(this.frame,this.peak,a);
        const localRadius=(5+this.options.fraction*(ribbonWidth(density)-5))/(2*this.scale);
        const r=localRadius*Math.sqrt(1-Math.abs(2*t-1)**power);
        const p=project(a),before=project(a-reach),after=project(a+reach);
        const dx=after.x-before.x,dy=after.y-before.y,len=Math.hypot(dx,dy)||1;
        // Round road corners without moving the two endpoints.
        const f=.23*Math.sin(theta);
        const x=p.x+f*(before.x+after.x-2*p.x),y=p.y+f*(before.y+after.y-2*p.y);
        left.push([x-r*dy/len,y+r*dx/len,a]);
        right.push([x+r*dy/len,y-r*dx/len,a]);
      }
      const pts=trimOffsetFolds(left,radius).concat(trimOffsetFolds(right,radius).slice(1,-1).reverse());
      // Never cut here: crossings are masked (occlude). A deck copy keeps only
      // the outline of its own visit.
      const w=this.options.window;
      const d=contourPath(pts,w?[[-Infinity,w[0]],[w[1],Infinity]]:[]);
      if(this.edge){
        this.edge.setAttribute("d",d);
        this.edge.setAttribute("stroke-width",(this.options.weight+1.1)/this.scale);
      }
      this._renderer._setPath(this,d);
    }
  }):null;
  const LEVELS=32;
  // Where the route passes over itself, hide any ribbon on the lower visit
  // inside the upper visit's footprint: its road line, widened to any ribbon
  // on it. The footprint follows the upper road, so the cut is straight and
  // at its angle. A ribbon on both visits is drawn again over that footprint,
  // clipped to it and limited to the upper visit.
  const VISIBLE=1e-3;
  let pinch=1,serialRibbon=0;
  function defsElement(id,tag){
    const svg=map.options.renderer._container;
    let defs=svg.querySelector(":scope>defs");
    if(!defs)defs=svg.insertBefore(L.SVG.create("defs"),svg.firstChild);
    let e=defs.querySelector("#"+id);
    if(!e){e=L.SVG.create(tag);e.id=id;defs.appendChild(e);}
    return e;
  }
  // Half the drawn width of a ribbon at a point (0 where it is not drawn), and
  // its widest over a stretch of route.
  const halfWidth=(l,a)=>{const r=relativeDensity(l.current,l.peak,a);return r>VISIBLE?ribbonWidth(r)/2+.5:0;};
  const extent=(l,lo,hi)=>{
    let h=0;
    for(let i=0;i<=24;i++)h=Math.max(h,halfWidth(l,lo+(hi-lo)*i/24));
    return h;
  };
  const elementsOf=set=>[...set.paths.map(p=>p._path),...set.envelopes.flatMap(e=>[e._path,e.edge])].filter(Boolean);
  function deckFor(l,key){
    let d=l.decks.get(key);
    if(!d){d=newRibbon(true);l.decks.set(key,d);}
    return d;
  }
  function dropDeck(d){for(const x of [...d.paths,...d.envelopes])x.remove();}
  function occlude(){
    const layers=[...ribbons.values()].filter(l=>l.current);
    const env=layers[0]?.envelopes[0];
    if(!env?.origin||!map.options.renderer._container)return;
    const {zoom,origin}=env,scale=pinch;
    const project=a=>map.project(pointAt(a),zoom).subtract(origin);
    const masks=new Map(),decks=new Map();
    for(const c of bridges.ordered()){
      const {upper,lower}=c.order,m=156543.033928*Math.cos(c.lat*Math.PI/180)/2**zoom;
      const limit=Math.abs(upper-lower)*.24,probe=Math.min(limit,(40/c.sin+4)*m/scale);
      const under=layers.filter(l=>extent(l,lower-probe,lower+probe)>0);
      if(!under.length)continue;
      const low=Math.max(3,...under.map(l=>extent(l,lower-probe,lower+probe)))/scale;
      const halfAt=a=>Math.max(3,...layers.map(l=>halfWidth(l,a)))/scale;
      let high=3/scale;
      for(let i=0;i<=24;i++)high=Math.max(high,halfAt(upper-probe+2*probe*i/24));
      const reach=Math.min(limit,((low+high)/c.sin+4/scale)*m);
      const left=[],right=[];
      for(let i=0;i<=32;i++){
        const a=upper-reach+2*reach*i/32,p=project(a),b=project(a-m),f=project(a+m);
        const dx=f.x-b.x,dy=f.y-b.y,len=Math.hypot(dx,dy)||1,h=halfAt(a);
        left.push((p.x-h*dy/len).toFixed(2)+","+(p.y+h*dx/len).toFixed(2));
        right.push((p.x+h*dy/len).toFixed(2)+","+(p.y-h*dx/len).toFixed(2));
      }
      const shape="M"+left.join("L")+"L"+right.reverse().join("L")+"Z";
      for(const l of under){
        (masks.get(l)||masks.set(l,[]).get(l)).push(shape);
        if(extent(l,upper-reach,upper+reach)>0)
          (decks.get(l)||decks.set(l,[]).get(l)).push({key:Math.round(upper),shape,window:[upper-reach-20,upper+reach+20]});
      }
    }
    for(const l of layers){
      const shapes=masks.get(l),id="occlude-"+l.id;
      if(shapes){
        // Bound the mask to the renderer's area: browsers rasterise it.
        const {min,max}=map.options.renderer._bounds,x=min.x-200,y=min.y-200,w=max.x-min.x+400,h=max.y-min.y+400;
        const mask=defsElement(id,"mask");
        mask.setAttribute("maskUnits","userSpaceOnUse");
        for(const [k,v] of [["x",x],["y",y],["width",w],["height",h]])mask.setAttribute(k,v);
        mask.innerHTML='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="#fff"/><path fill="#000" d="'+shapes.join("")+'"/>';
      }
      for(const e of elementsOf(l))shapes?e.setAttribute("mask","url(#"+id+")"):e.removeAttribute("mask");
      const wanted=new Set();
      for(const {key,shape,window} of decks.get(l)||[]){
        wanted.add(key);
        const d=deckFor(l,key),clip=defsElement(id+"-"+key,"clipPath");
        clip.setAttribute("clipPathUnits","userSpaceOnUse");
        clip.innerHTML='<path d="'+shape+'"/>';
        d.paths.forEach((path,k)=>path.setSpans((l.paths[k].spans||[]).map(([a,b])=>[Math.max(a,window[0]),Math.min(b,window[1])]).filter(([a,b])=>a<b)));
        d.envelopes.forEach((e,k)=>{e.options.window=window;e.setInterval(...l.envelopes[k].range,l.current,l.peak);});
        for(const e of elementsOf(d))e.setAttribute("clip-path","url(#"+clip.id+")");
      }
      for(const [key,d] of l.decks)if(!wanted.has(key)){dropDeck(d);l.decks.delete(key);}
    }
  }
  function newRibbon(deck=false){
    const paths=[];
    for(let i=LEVELS-1;i>=0;i--){
      const u=(i+.5)/LEVELS;
      const color='rgb('+Math.round(47+39*u)+','+Math.round(186-135*u)+','+Math.round(252-46*u)+')';
      paths[i]=new RoadStroke([],{density:true,color,weight:ribbonWidth(u*u),opacity:.085,interactive:false,
        className:"position-density",lineCap:"round",smoothFactor:.25}).addTo(map).bringToBack();
    }
    const envelopes=POSITION_BANDS.map(({mass,fraction,opacity})=>new Envelope({
      fraction,opacity,backing:mass===.95,color:"#f7fbff",weight:1.53,fill:false,interactive:false,
      className:"position-envelope mass-"+Math.round(mass*100)
    }).addTo(map));
    return deck?{paths,envelopes}:{id:++serialRibbon,paths,envelopes,decks:new Map()};
  }
  function draw(){
    // Leaflet scales the existing SVG during pinch and flyTo. Reprojecting
    // just the ribbon here applies the new zoom twice. Let the shared transform
    // move both layers until zoomend has reset the renderer's coordinates.
    if(!HAVE_MAP||document.hidden||mapZooming)return;
    const keep=new Set(),now=performance.now();
    if(enabled()&&bands.value!=="off")for(const b of lastModel){
      if(bands.value==="selected"&&b.ref!==SEL_BUS)continue;
      const r=result(b);if(!r)continue;
      const u=Math.max(0,(Date.now()-r.t)/(1000*r.step)),i=Math.floor(u);
      const a=r.frames[i];if(!a)continue;
      keep.add(b.ref);
      const layer=ribbons.get(b.ref)||newRibbon();
      ribbons.set(b.ref,layer);
      if(layer.result!==r){
        layer.from=layer.current;
        layer.changed=now;
        layer.result=r;
      }
      let next=blend(a,r.frames[i+1]||a,u-i);
      const f=REDUCE.matches?1:Math.min(1,(now-layer.changed)/900);
      const eased=f*f*(3-2*f);
      if(layer.from&&f<1)next=blend(layer.from,next,eased);
      else layer.from=null;
      layer.current=next;
      let peak=0;
      for(const v of next.values)peak=Math.max(peak,v);
      layer.peak=peak;
    }
    bridges.update([...keep].map(ref=>ribbons.get(ref)));
    for(const ref of keep){
      const layer=ribbons.get(ref),next=layer.current,peak=layer.peak;
      layer.paths.forEach((path,k)=>{
        const intervals=contourIntervals(next,peak*((k+.5)/LEVELS)**2,routeLen());
        path.setSpans(intervals);
      });
      positionIntervals(next,routeLen()).forEach(([a,b],k)=>layer.envelopes[k].setInterval(a,b,next,peak));
    }
    for(const [ref,layer] of ribbons)if(!keep.has(ref)){
      for(const path of layer.paths)path.remove();
      for(const envelope of layer.envelopes)envelope.remove();
      for(const d of layer.decks.values())dropDeck(d);
      ribbons.delete(ref);
    }
    occlude();
    lastPaint=now;
    if((keep.size||bridges.opening())&&!animation&&!REDUCE.matches)animation=requestAnimationFrame(animate);
  }
  function animate(now){
    animation=0;
    if(document.hidden||mapZooming||(!ribbons.size&&!bridges.opening()))return;
    if(now-lastPaint>=65)draw();
    else animation=requestAnimationFrame(animate);
  }
  function controls(){
    $("trackingOptions").hidden=!enabled();
    if(!enabled()) stop();
  }
  for(const el of [mode,bands,fixes]) el.addEventListener("change",()=>{
    store(el.id,el===fixes?(fixes.checked?"on":"off"):el.value);
    failed=false;controls();render();
  });
  controls();
  return {sync,position,prediction,detail,range,draw,key:b=>result(b)&&bands.value!=="off"?key:"",showFix:b=>enabled()?fixes.checked&&(bands.value==="all"||b.ref===SEL_BUS):b.ref===SEL_BUS};
})();

$("inspectBus").onclick=()=>{
  const b=lastModel.find(x=>x.ref===SEL_BUS)||lastModel[0];
  if(!b||!routeLen()){ $("labMessage").textContent="Select an active bus first.";return; }
  try{
    const data={...trackingInput(b,Date.now()),road:routePts,label:LINE+" · current snapshot",endpoint:SNAP_URL};
    sessionStorage.setItem("trackingLab",JSON.stringify(data));
    location.href="./lab.html#current";
  }catch(_){$("labMessage").textContent="Could not open this snapshot.";}
};

// A live location watch can keep updating the dot while the rider explores the map.
const meButton=$("btnMe"), stopLocation=$("stopLocation");
let meWatch=null, meFollowing=false, meDot=null, meAccuracy=null;
const meSave=v=>{try{localStorage.setItem("meOn",v?"1":"0");}catch(_){}};
function syncLocationButton(){
  const active=meWatch!==null;
  meButton.dataset.state=!active?"off":meFollowing?"following":"browsing";
  const label=!active?"Show my location":meFollowing?(ME?"Following my location":"Finding my location"):"Recenter on my location";
  meButton.title=label;
  meButton.setAttribute("aria-label",label);
  stopLocation.hidden=!active;
}
function browseMap(){
  if(meFollowing){ meFollowing=false; syncLocationButton(); }
}
function meStop(){
  if(meWatch!==null) navigator.geolocation.clearWatch(meWatch);
  meWatch=null; meFollowing=false; ME=null; meDot=null; meAccuracy=null;
  if(HAVE_MAP) meLayer.clearLayers();
  meSave(false); syncLocationButton(); renderStrip(lastModel||[]);
}
// iOS Safari can stop calling a location watch after the page was in the background or the screen was locked, with no
// error: the dot then stays where it was while the rider moves on. So the watch starts again whenever the page comes
// back into view, and whenever no fix has come for ME_QUIET_MS; and a fix older than 30 s is drawn gray (meIsOld, strip.js).
const ME_QUIET_MS=20000;
let meHeardAt=0, meRestored=false, meWasOld=false;
function meShowAge(){
  if(!meDot) return;
  const old=meIsOld(), el=meDot.getElement&&meDot.getElement(), d=el&&el.querySelector(".medot");
  if(d) d.classList.toggle("old",old);
  meAccuracy.setStyle({color:old?"#80868b":"#1a73e8"});
  const mins=old?Math.max(1,Math.round((Date.now()-ME.t)/60000)):0;
  if(el) el.title=old?`Your location ${mins} min ago`:"";
}
function meStart(restored){
  meFollowing=!restored; meRestored=!!restored;
  meWatchOn();
  meSave(true); syncLocationButton();
}
function meWatchOn(){
  if(meWatch!==null) navigator.geolocation.clearWatch(meWatch);
  meHeardAt=Date.now();
  const watch=navigator.geolocation.watchPosition(p=>{
    if(meWatch!==watch) return;
    const {latitude:lat,longitude:lon,accuracy:acc}=p.coords, pos=[lat,lon];
    const first=!ME, now=Date.now();
    meHeardAt=now;
    ME={lat,lon,acc,t:Math.min(now,Number.isFinite(p.timestamp)&&p.timestamp>0?p.timestamp:now)};
    meWasOld=meIsOld(); if(typeof rideCheck==="function"&&rideCheck()) render(); else renderStrip(lastModel||[]); if(typeof nearUpdate==="function") nearUpdate();
    if(HAVE_MAP){
      if(!meDot){
        meAccuracy=L.circle(pos,{radius:acc,color:"#1a73e8",weight:1,fillOpacity:.1}).addTo(meLayer);
        meDot=L.marker(pos,{icon:L.divIcon({className:"",iconSize:[16,16],iconAnchor:[8,8],html:'<div class="medot"></div>'})}).addTo(meLayer);
      }else{
        meDot.setLatLng(pos); meAccuracy.setLatLng(pos).setRadius(acc);
      }
      meShowAge();
      if(meFollowing){
        if(first&&!meRestored) map.setView(pos,Math.max(14,map.getZoom()));
        else map.panTo(pos);
      }
    }
    if(first) syncLocationButton();
    if(!myStop()&&stops.length){let n=stops[0],nd=Infinity;for(const s of stops){const d=dist(lat,lon,s.lat,s.lon);if(d<nd){nd=d;n=s;}} if(nd<400) setMyStop(n.code);}
  },e=>{
    if(meWatch!==watch) return;
    meHeardAt=Date.now();
    toast("Location: "+e.message); if(typeof nearFail==="function") nearFail();
    if(e.code===1) meStop();
  },{enableHighAccuracy:true,maximumAge:10000,timeout:30000});
  meWatch=watch;
}
// Called on return to the page and every few seconds while it is in view: restart a watch that went quiet, gray an old dot.
function meCheck(back){
  if(meWatch===null||document.hidden) return;
  if(back||Date.now()-meHeardAt>ME_QUIET_MS){ log(back?"location: page back in view, watch restarted":"location: no fix for a while, watch restarted"); meWatchOn(); }
  meShowAge();
  if(meIsOld()!==meWasOld){ meWasOld=meIsOld(); renderStrip(lastModel||[]); }   // the strip's dot turns gray or blue again
}
if(window.isSecureContext&&navigator.geolocation){
  meButton.addEventListener("click",()=>{
    if(lensMapTgt||lensMapSaved){ lensMapTgt=null; lensMapUser=true; if(HAVE_MAP) map.options.zoomSnap=.25; }
    if(meWatch===null){ meStart(false); return; }
    meFollowing=true; syncLocationButton();
    if(ME&&HAVE_MAP) map.panTo([ME.lat,ME.lon]);
  });
  stopLocation.addEventListener("click",meStop);
  if(HAVE_MAP){
    map.on("dragstart boxzoomstart",browseMap);
    map.getContainer().addEventListener("keydown",e=>{ if(e.key.startsWith("Arrow")) browseMap(); });
  }
  syncLocationButton();
  try{ if(localStorage.getItem("meOn")==="1") meStart(true); }catch(_){}
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden) meCheck(true); });
  window.addEventListener("pageshow",e=>{ if(e.persisted) meCheck(true); });
  setInterval(()=>meCheck(false),5000);
}else meButton.style.display="none";

