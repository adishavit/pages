"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- rendering ----------
// drawn lighter: buses that are no use to me any more (past my getting-off stop, or past my boarding stop if I set
// no getting-off stop). The selected bus never is.
function goneBus(b){ if(b.ref===SEL_BUS) return false; const t=toStop(), f=myStop(), lim=t||f; return !!lim&&b.along>lim.along+30; }
function busIcon(b,est){
  const cls=(est?"est":b.stale?"old":b.live?"live":"")+(goneBus(b)?" gone":"");
  // roomy map (zoomed in): front-view bus + minutes + time on one row; otherwise a narrow column with the minutes only
  const g=busTag(b), roomy=!map||map.getZoom()>=14.5, bus='<svg class="fb" viewBox="0 0 12 16" aria-hidden="true"><rect x="1" y="1" width="10" height="12" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="2.8" y="3" width="6.4" height="4" rx=".8" fill="currentColor"/><circle cx="3.6" cy="10.4" r="1" fill="currentColor"/><circle cx="8.4" cy="10.4" r="1" fill="currentColor"/><path d="M3 13.2v1.8M9 13.2v1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  return L.divIcon({className:"",iconSize:[0,0],html:`<div class="bm ${roomy?"row":"col"} ${cls}${SEL_BUS===b.ref?" sel":""}">${bus}<span>${esc(g.big)}</span>${roomy&&g.small?`<small>${esc(g.small)}</small>`:""}</div>`});
}
const REDUCE=window.matchMedia?matchMedia("(prefers-reduced-motion: reduce)"):{matches:false};   // phone setting: no gliding, rolling or pulsing
function animate(entry,to,D=1200,linear=false){   // linear: the 1-s steps of the estimated position must chain at constant speed (eased steps stop and start every second)
  const t0=performance.now(), from=whereNow(entry,t0);
  cancelAnimationFrame(entry.raf); entry.glide=null;
  const ease=k=>linear?k:k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
  const at=now=>{ const k=REDUCE.matches?1:Math.min(1,Math.max(0,(now-t0)/D)), e=ease(k); return [from[0]+(to[0]-from[0])*e,from[1]+(to[1]-from[1])*e]; };
  entry.mv={at};
  const step=now=>{ const last=REDUCE.matches||now>=t0+D||(from[0]===to[0]&&from[1]===to[1]);
    glideTo(entry,at(now),last);
    if(!last) entry.raf=requestAnimationFrame(step); else scheduleMapLabelLayout(); };   // labels: once per step, not per frame
  step(t0);   // the first frame now: the marker is where its last move is by the clock, also when the browser gives no frames
}
// Where a bus marker is by the clock: its current move evaluated at `now`, not the last frame drawn. Browsers skip
// animation frames in a busy or throttled tab; a move started from the drawn position would then begin from wherever the
// marker stopped, and with no frames at all the marker would stay there while its band and the line strip moved on.
function whereNow(entry,now){ if(entry.mv) return entry.mv.at(now); const ll=entry.m.getLatLng(); return [ll.lat,ll.lng]; }
function placeMarker(entry,ll){ cancelAnimationFrame(entry.raf); entry.mv=entry.glide=null; entry.m.setLatLng(ll); }
function delayBadgeCore(hotspot,runs){
  let core=hotspot, mostDelay=-1;
  for(const run of runs){
    if(run.lv!==hotspot.lv||run.a1<=hotspot.a0||run.a0>=hotspot.a1) continue;
    const delay=trafficDelay(run.a0,run.a1).seconds;
    if(delay>mostDelay){core=run;mostDelay=delay;}
  }
  let weighted=0,seconds=0;
  for(let k=Math.floor(core.a0/prof.C);k<prof.n&&k*prof.C<core.a1;k++){
    const from=Math.max(core.a0,k*prof.C), to=Math.min(core.a1,(k+1)*prof.C);
    const lost=Math.max(0,prof.pace[k]-trafficReferencePace(prof,k))*(to-from);
    weighted+=lost*(from+to)/2; seconds+=lost;
  }
  return {...core,center:seconds?weighted/seconds:(core.a0+core.a1)/2};
}
// The body bounds stay fixed when the wedge turns toward the route.
const DELAY_BUBBLE_SHAPE='<svg viewBox="0 0 76 24" preserveAspectRatio="none" aria-hidden="true">'+
  '<path class="bubble-pill" d="M12 0H64a12 12 0 0 1 0 24H12a12 12 0 0 1 0-24Z"/>'+
  '<path class="bubble-side" d="M12 0H62c8 0 12 5 16 9l3 2.3q.9.7 0 1.4L78 15c-4 4-8 9-16 9H12a12 12 0 0 1 0-24Z"/>'+
  '<path class="bubble-end" d="M12 0h14c5 0 8-3.2 11.1-6.1q.9-.9 1.8 0C42-3.2 45 0 50 0h14a12 12 0 0 1 0 24H12a12 12 0 0 1 0-24Z"/>'+
  '</svg>';
function renderHot(){
  if(!HAVE_MAP) return; hotLayer.clearLayers();
  delayBadges=[];
  const runs=trafficRuns();
  for(const r of runs){
    const d=trafficDelay(r.a0,r.a1,false,false);
    const tip=`${esc(runName(r))} · ${Math.round(3.6*d.distance/d.current)} km/h · ${Math.round(3.6*d.distance/d.reference)} km/h baseline (${delayBaseline(d)})`;
    roadStroke(r.a0,r.a1,{color:LEVEL_COLOR[r.lv],weight:5,opacity:1}).bindTooltip(r.sparse?tip+" · 1-2 buses":tip).addTo(hotLayer);
  }
  // Use the unrounded delay for eligibility. Small estimates are still available in the Traffic panel.
  const labeled=trafficHotspots().filter(r=>r.delay.seconds>=5*60);
  labeled.sort((a,b)=>b.delay.seconds-a.delay.seconds);
  for(const r of labeled.slice(0,2)){
    const d=r.delay, badge=trafficDelayLabel(d);
    const {a0,a1,center}=delayBadgeCore(r,runs);
    const detail=`<b>${badge} estimated traffic delay</b><br>${esc(runName(r))}<br>${trafficDuration(d.current)} through ${(d.distance/1000).toFixed(1)} km of slowdown<br>${trafficDuration(d.reference)} vs ${delayBaseline(d)}`;
    const marker=L.marker(pointAt(center),{pane:"warnPane",alt:`${badge} estimated traffic delay`,icon:L.divIcon({className:"",iconSize:[0,0],html:`<div class="hot${r.lv===2?" heavy":""}">${DELAY_BUBBLE_SHAPE}${badge}</div>`})}).bindPopup(detail).addTo(hotLayer);
    delayBadges.push({a0,a1,center,marker,position:null});
  }
}
function renderMap(model,positionsOnly=false){
  if(!HAVE_MAP) return;
  if(!positionsOnly) renderHot();
  trailLayer.clearLayers();
  const keep=new Set();
  for(const b of model){
    keep.add(b.ref);
    // One predicted marker per bus. GPS reports have a separate layer.
    let e=busMarkers.get(b.ref);
    if(!e){ const ref=b.ref; e={m:new SmoothMarker([b.r.lat,b.r.lon],{icon:busIcon(b),zIndexOffset:1000}).addTo(map)};busMarkers.set(b.ref,e);
      e.m.on("click",ev=>{ L.DomEvent.stopPropagation(ev); selectBus(ref); }); }
    else{ const ic=busIcon(b); if(ic.options.html!==e.m.options.icon.options.html) e.m.setIcon(ic); }   // same HTML: keep the element (no rebuild on every render)
    Object.assign(e,{b,along:b.along,fixT:tms(b.r),sp:b.sp,start:b.start,stale:b.stale,fix:[b.r.lat,b.r.lon]});
    const tip=busTipHtml(b); if(e.m.getTooltip()) e.m.setTooltipContent(tip); else e.m.bindTooltip(tip,{className:"bustip"});
  }
  for(const[ref,e]of busMarkers) if(!keep.has(ref)){cancelAnimationFrame(e.raf);e.m.remove();busMarkers.delete(ref);}
  estLayer.clearLayers();   // the selected bus also shows where it was last reported, and how long ago
  for(const sb of model){
    if(tracking.showFix(sb)||sb.stale){ const ag=Math.max(0,Math.round((Date.now()-tms(sb.r))/60000));
      L.circleMarker([sb.r.lat,sb.r.lon],{radius:4,weight:2,color:"#fff",fillColor:sb.stale?"#9aa0a6":"#283593",fillOpacity:sb.stale?.9:.7,opacity:1,interactive:true}).bindTooltip(sb.stale?`Last reported here at ${hm(tms(sb.r))} (${ag} min ago)`:`Last reported ${ag<1?"under a minute":ag+" min"} ago`).addTo(estLayer); } }
  renderGhostMarkers();
  tickEst(!positionsOnly);
  layoutMapLabels();
}
// timetable trips with no bus seen: a dashed ghost on the road at its estimated position, as if it left on time (tickEst
// moves it); before they leave, a faint dashed "17:45 dep" at the first station (the same trips as the strip's hollow
// tags). Same key before and after its departure, so the marker carries on along the road. Tap to follow.
function renderGhostMarkers(){
  const keep=new Set(), s0=stops[0];
  const items=ghostTrips().concat(s0?upcomingTrips(lastModel).map(st=>({key:planKey(st),start:st,along:s0.along,future:true})):[]);
  for(const g of items){ keep.add(g.key);
    const html=g.future?`<div class="bm row future${SEL_BUS===g.key?" sel":""}"><span>${hm(g.start)}<small>dep</small></span></div>`
      :`<div class="bm row old ghost${ghostGone(g)?" gone":""}${SEL_BUS===g.key?" sel":""}"><span>${ghostTagHtml(g)}</span></div>`;
    let e=ghostMarkers.get(g.key);
    if(!e){ const key=g.key; e={m:L.marker(pointAt(g.along),{icon:L.divIcon({className:"",iconSize:[0,0],html}),zIndexOffset:500}).addTo(map)}; ghostMarkers.set(key,e);
      e.m.bindTooltip("",{className:"bustip"}); e.m.on("click",ev=>{ L.DomEvent.stopPropagation(ev); selectBus(key); }); }
    else if(e.m.options.icon.options.html!==html) e.m.setIcon(L.divIcon({className:"",iconSize:[0,0],html}));
    e.m.setTooltipContent(g.future?`Departs ${hm(g.start)} · not on the road yet · tap to follow`:ghostTitle(g));
    e.at=()=>plannedAlong(g.start);
  }
  for(const[k,e]of ghostMarkers) if(!keep.has(k)){ e.m.remove(); ghostMarkers.delete(k); }
}
function renderDiagram(model,preds){
  const el=$("diagram"); if(!stops.length){el.innerHTML="";return;}
  const ROW=50, nextBy=new Map();
  for(const b of model) for(const u of b.etas) if(!nextBy.has(u.code)||u.eta<nextBy.get(u.code)) nextBy.set(u.code,u.eta);
  let h="";
  stops.forEach((s,i)=>{const mine=s.code===MY_STOP, t=nextBy.get(s.code);
    let seg=""; const nx=stops[i+1];
    if(nx&&prof){ let worst=null; for(let k=Math.floor(s.along/prof.C);k<prof.n&&k*prof.C<nx.along;k++){ const lv=cellLevel(k); if(lv!=null&&(worst==null||lv>worst)) worst=lv; }
      if(worst!=null) seg=`<i class="seg" style="background:${LEVEL_COLOR[worst]}"></i>`; }
    h+=`<div class="srow${mine?" mine":s.code===TO_STOP?" dest":""}" data-code="${esc(s.code)}" role="button" tabindex="0">${seg}<span class="dot"></span><span class="nm">${esc(s.name)}</span>
      <span class="tm">${t?`next <b>${hm(t)}</b>`:Number.isFinite(s.off)?`+${Math.round(s.off/60)} min`:""}</span></div>`;});
  // buses between rows (by distance along the route)
  for(const b of model){
    let i=0; while(i<stops.length-1&&stops[i+1].along<=b.along) i++;
    const A=stops[i],B=stops[Math.min(i+1,stops.length-1)];
    const f=B.along>A.along?Math.max(0,Math.min(1,(b.along-A.along)/(B.along-A.along))):0;
    const top=ROW*(i+.5)+f*ROW*(B===A?0:1);
    h+=`<div class="dbus" style="top:${top}px"><div class="bm ${b.stale?"old":b.live?"live":""}" style="position:static;transform:none">${busTagHtml(b,false)}</div></div>`;
  }
  el.innerHTML=h;
}
// buses that already passed my stop (last 30 min). Pass time is interpolated between the fixes on either side;
// if those are far apart it is approximate (~); if the bus was only seen after the stop, we only know "before".
function passedMyStop(){
  const s=myStop(); if(!s||routePts.length<2||!Number.isFinite(s.along)) return [];
  const now=Date.now(), out=[];
  for(const[ref,m]of vehicles){
    const fx=[...m.values()].sort((a,b)=>tms(a)-tms(b)); if(!fx.length) continue; vehSnaps(fx);
    const sn=f=>f._sn||(f._sn=snap(f.lat,f.lon));
    let hit=null;
    for(let k=fx.length-1;k>=1&&!hit;k--){ const a=fx[k-1],b=fx[k],sa=sn(a),sb=sn(b);
      if(sa.d>200||sb.d>200) continue;
      if(sa.along<s.along-30&&sb.along>s.along+30){ const dt=tms(b)-tms(a);
        hit={t:tms(a)+(s.along-sa.along)/Math.max(1,sb.along-sa.along)*dt,approx:dt>3*60000}; } }
    if(!hit){ const f0=fx[0],s0=sn(f0);      // first seen already past the stop (but not far): passed before that
      if(s0.d<=200&&s0.along>s.along+30&&s0.along<s.along+4000) hit={t:tms(f0),before:true}; }
    if(!hit||now-hit.t>HISTORY_MIN*60000||hit.t>now) continue;
    const last=fx[fx.length-1], la=sn(last).along;
    const further=stops.filter(x=>x.along>s.along+30&&x.along<=la+30).length;
    out.push({ref,...hit,further,end:now-tms(last)>3*60000&&tripDone(la,tms(last)),live:!!last.live,lastT:tms(last)});
  }
  return out.sort((a,b)=>a.t-b.t).slice(-2);           // the last two, oldest first
}
// buses last reported at my stop, newest report first. An older report still shows, with its age: such a bus is
// neither coming (myStopPredictions) nor known to have passed (passedMyStop), and a missing bus is not a passed one.
function atMyStop(model){ const s=myStop(); if(!s) return [];
  const fresh=b=>!b.stale&&Date.now()-tms(b.r)<3*60000;
  return model.filter(b=>b.off<200&&b.along>=s.along-40&&b.along<=s.along+(fresh(b)?40:30)).sort((a,b)=>tms(b.r)-tms(a.r)); }
const stopsAway=(b,s)=>stops.filter(x=>x.along>b.along+30&&x.along<=s.along).length;
// my-stop board: a timeline around now: buses that passed my stop, NOW, then the buses still coming
function renderBoard(model){
  const el=$("board"); if(!el) return;
  if(!stops.length){el.innerHTML="";return;}
  const s=myStop();
  if(!s){el.innerHTML=`<div class="card hint">👆 <b>Tap your station</b> on the line above (or under All stops) to see when the next buses get there.</div>`;return;}
  const now=Date.now(), bym=new Map(model.map(b=>[b.ref,b])), org=shortName(stops[0].name);
  const here=atMyStop(model), all=myStopPredictions(model).filter(x=>!here.some(b=>b.ref===x.ref)), gone=passedMyStop();
  const skip=!SEL_BUS&&all.length?1:0;   // the hero already shows the next one
  const p=all.slice(skip,BOARD_ALL?999:skip+5); $("moreBtn").hidden=all.length<=skip+5; $("moreBtn").textContent=BOARD_ALL?"Show fewer":"Show more";
  let h="";
  for(const g of gone){ const ago=Math.max(0,Math.round((now-g.t)/60000));
    const tt=g.before?`before ${hm(g.t)}`:`${g.approx?"~":""}${hm(g.t)}`;
    const fresh=now-g.lastT<=STALE_MIN*60000, n=`${g.further} stop${g.further===1?"":"s"} further`;
    const where=g.end?"reached the end of the line":!g.further?(fresh?"just past your stop":`last seen ${hm(g.lastT)}`):fresh?`now ${n}`:`last seen ${n} at ${hm(g.lastT)}`;
    h+=`<div class="brow gone"><div class="bmin">✓</div><div class="binfo"><div>Passed your stop <b>${tt}</b>${g.before?"":` · ${ago} min ago`}</div><div class="mut">${where}</div></div></div>`; }
  h+=`<div class="nowln"><span>now ${hm(now)}</span></div>`;
  for(const b of here){ const fresh=!b.stale&&Date.now()-tms(b.r)<3*60000, ago=Math.max(0,Math.round((Date.now()-tms(b.r))/60000));
    h+=`<div class="brow"><div class="bmin">●</div><div class="binfo"><div><b>${fresh?"At your stop now":"At your stop when last seen"}</b> ${fresh?(b.live?`<span class="badge b-live">live</span>`:`<span class="badge b-str">recent</span>`):`<span class="badge b-old">last seen ${hm(tms(b.r))}</span>`}</div><div class="mut">seen ${hm(tms(b.r))}${fresh?"":` · ${ago} min ago`}</div></div></div>`; }
  if(!p.length){const ns=nextServiceText();
    if(LINE_FAIL&&!rides.length){ el.innerHTML=h+`<div class="card">Timetable unavailable. Retrying…</div>`; return; }
    el.innerHTML=h+`<div class="card">No more ${esc(title.num)} buses today at <span class="rtl">${esc(s.name)}</span>.${ns?`<br>${ns}`:""}</div>`;return;}
  // buses on a later day (e.g. after Shabbat) get a day heading, so their times aren't read as today's
  const dkey=t=>new Date(t).toLocaleDateString("sv",{timeZone:TZ}); let lastDay=dkey(now);
  for(const x of p){
    if(dkey(x.t)!==lastDay){ lastDay=dkey(x.t); h+=`<div class="nowln day"><span>${new Date(x.t).toLocaleDateString("en-GB",{timeZone:TZ,weekday:"long",day:"numeric",month:"short"})}</span></div>`; }
    const b=x.ref?bym.get(x.ref):null, m=minsTo(x.t);
    const st=b&&b.start!=null?b.start:x.ref?startOf(x.ref):x.start??x.t-(s.off||0)*1000;
    const badge=x.stale&&b?`<span class="badge b-old">no live data since ${hm(tms(b.r))}</span>`:x.plan?`<span class="badge b-old">${st<=now?"scheduled · no bus reported":x.src==="traffic"?"not on the road yet · traffic":"scheduled"}</span>`:x.src==="tt"?`<span class="badge b-old">scheduled</span>`:b?(b.live?`<span class="badge b-live">live</span>`:`<span class="badge b-str">recent</span>`):`<span class="badge b-str">expected</span>`;
    const away=b?stopsAway(b,s):null;
    const from=[away!=null?(b.stale?"was ":"")+(away===0?"arriving":`${away} stop${away===1?"":"s"} away`):"", st!=null?`${st>now?"departs":"departed"} <span class="rtl">${esc(org)}</span> ${hm(st)}`:""].filter(Boolean).join(" · ");
    h+=`<div class="brow"${b?` data-ref="${esc(b.ref)}"`:x.plan?` data-ref="${esc(x.plan)}"`:""}><div class="bmin">${m===0?"now":m<60?`${m}<small> min</small>`:esc(waitTxt(x.t,true))}</div>
      <div class="binfo"><div><b>${hm(x.t)}</b> ${badge} ${b?delayHtml(b):""}${altTxt(b,s,x)}</div><div class="mut">${from}</div></div></div>`;
  }
  el.innerHTML=h;
}
// freshness pill: how old is the position behind the main prediction
let HERO_SRC=null;   // what drives the headline: {ref} for a live bus, {tt:1} for the timetable, null for a message
function renderFresh(){
  // waves next to the time: 2 arcs ≤2 min since the bus last reported, 1 arc ≤3 min, grey dot older (the age itself is
  // in the evidence line: "GPS 4 min ago"); clock when the headline is a timetable time. Cut-offs from the feed's own
  // cadence: buses report ~every 60 s and the app fetches every 60 s, so 2 min covers ~78% of normal operation
  // (measured on 22–26 Nov raw feed).
  const el=$("heroAge"), sig=$("heroSig"), mn=$("heroMin"); if(!el||!sig) return;
  let cls="off", txt="", old=false;
  const b=HERO_SRC&&HERO_SRC.ref&&lastModel.find(x=>x.ref===HERO_SRC.ref);
  if(refreshErr){ cls="grey"; txt="Offline · retrying"; old=true; }
  else if(b&&!b.stale){ const a=Math.max(0,(Date.now()-tms(b.r))/1000);
    if(a<=120) cls="s2"; else if(a<=180) cls="s1"; else { cls="grey"; old=true; } }
  else if(b){ cls="grey"; old=true; }
  else if(HERO_SRC?.tt) cls="clk";
  sig.setAttribute("class",cls); el.textContent=txt; mn.classList.toggle("old",old);
}
// The evidence behind a bus's time, one quiet line: which bus, how old its GPS position is, the traffic delay measured
// between it and the stop (vs. the road's usual speed), and the method. No "on time" here: that compares with the
// timetable, a different yardstick, and read as a contradiction beside the traffic delay.
function evidenceHtml(b,target,p){
  const parts=[`<b>${esc(title.num)}${b.start!=null?" "+hm(b.start):""}</b>`];
  if(b.planned){ parts.push(`<span class="nodata">${b.start>Date.now()?"Not on the road yet":"No bus reported"}</span>`); if(p&&METHODS[p.src]) parts.push(METHODS[p.src]); return parts.join(" · "); }
  if(b.stale) parts.push(`<span class="nodata">No live data since ${hm(tms(b.r))}</span>`);
  else{ const a=Math.floor(Math.max(0,Date.now()-tms(b.r))/60000); parts.push(`GPS ${a<1?"<1":a} min ago`); }
  const d=!b.stale&&target&&target.along>b.along?trafficDelay(busNowAlong(b),target.along):null, lab=d?trafficDelayLabel(d):"";
  if(lab) parts.push(`<span title="measured traffic between the bus and ${esc(shortName(target.name))}, vs ${esc(delayBaseline(d))}">${lab} traffic</span>`);
  if(p&&METHODS[p.src]) parts.push(METHODS[p.src]);
  return parts.join(" · ");
}
function renderHero(model){
  // headline: "● <stop> 17:12" (the clock time at the stop, large; the coloured dot matches the stop on the strip:
  // yellow = boarding, blue = getting off), at the right the time at my getting-off stop; under it "in 2 min · 80%
  // range"; then one evidence line (bus · GPS age · traffic · method); then the next buses or a Details button. The
  // headline and the "in" line stay when the panel is lowered.
  const s=myStop(), ts=toStop(), dot=$("heroDot"), sn=x=>`<span class="rtl">${esc(shortName(x.name))}</span>`;
  // heroNext is rewritten only when it changes: it holds the Details button, and a redraw between press and release would swallow the tap
  const set=(min,txt,line,next,d,src=null,atv="",when="")=>{ HERO_SRC=src; $("heroAt").innerHTML=atv; $("heroWhen").innerHTML=when; { const mn=$("heroMin"), prev=mn.textContent; mn.textContent=min; if(prev!==String(min)&&prev!=="–"&&!REDUCE.matches&&mn.animate) mn.animate([{transform:"translateY(40%)",opacity:0},{transform:"none",opacity:1}],{duration:320,easing:"cubic-bezier(.2,.8,.2,1)"}); } const tx=$("heroTxt"); tx.innerHTML=txt.html; tx.classList.toggle("msg",!!txt.msg);
    $("heroStop").innerHTML=line||""; { const hn=$("heroNext"), nv=next||""; if(hn._h!==nv){ hn._h=nv; hn.innerHTML=nv; } } dot.className=d==null?"off":d; renderFresh(); };
  const at=(x,t)=>`<i></i><b title="At ${esc(shortName(x.name))}">~${hm(t)}</b>`;   // right of the headline; the blue dot = the getting-off stop
  const when=p=>{ const r=tracking.range(p); return `<b>${esc(inTxt(p.t))}</b>${r?` <span class="mut">· ${esc(r)}</span>`:""}`; };
  const sb=selBusOf(model);
  if(sb&&(s||ts)){   // a bus is selected: every number is about it; "--" once it has passed
    const bus=`<b>${esc(title.num)}${sb.start!=null?" "+hm(sb.start):""}</b>`;
    const det=`<button type="button" class="chip" id="detBtn" aria-expanded="${DETAILS}">${DETAILS?"Hide details":"Details"}</button>`;
    // A missing prediction is not a pass. Never substitute another departure.
    const target=busTarget(sb);
    if(!target) return set("--",{html:`${bus} passed ${sn(ts||s)}`,msg:1},"",det,"off");
    const prediction=selAt(sb,target), boarding=target===s;
    const aT=boarding&&ts&&ts.along>s.along?selAt(sb,ts):null, dest=aT&&aT!=="passed"?at(ts,aT.t):"", dotState=boarding?"on":"to";
    const hsrc=sb.planned?{tt:1}:{ref:sb.ref};
    if(!prediction||prediction==="passed") return set("–",{html:"ETA unavailable",msg:1},evidenceHtml(sb,target,null),det,dotState,hsrc,dest);
    return set(hm(prediction.t),{html:sn(target)},evidenceHtml(sb,target,prediction),det,dotState,hsrc,dest,when(prediction));
  }
  if(!s&&LINE_FAIL&&!stops.length) return set("–",{html:"Timetable unavailable. Retrying…",msg:1},"","","off");
  if(!s&&NO_SERVICE) return set("–",{html:`No ${esc(title.num)} service today.`,msg:1},"",`<div>${nextServiceText()}</div>`,"off");
  if(!s) return set("–",{html:"👆 <b>Tap your station</b> on the line above",msg:1},"","","off");
  const p=myStopPredictions(model);
  if(!p.length){ const loading=(refreshErr||!rides.length)&&!lastModel.length&&!NO_SERVICE;
    return set("–",{html:LINE_FAIL&&!rides.length?`Timetable unavailable. Retrying…`:loading?`Loading…`:NO_SERVICE?`No ${esc(title.num)} service today.`:`No more ${esc(title.num)} buses today at ${sn(s)}.`,msg:1},"",
      loading?"":`<div>${nextServiceText()}</div>`,"off"); }
  const nb0=p[0].ref&&model.find(b=>b.ref===p[0].ref);
  const dep=p[0].start??(p[0].src==="tt"&&Number.isFinite(s.off)?p[0].t-s.off*1000:null);
  const line=nb0?evidenceHtml(nb0,s,p[0]):p[0].plan?evidenceHtml(plannedBus(p[0].plan)||{planned:true,start:dep},s,p[0])
    :`<b>${esc(title.num)}${dep!=null?" "+hm(dep):""}</b> · ${p[0].src==="tt"?"Timetable, no live position yet":esc(METHODS[p[0].src]||"")}`;
  const then=p.slice(1,3).length?`<div>Then ${p.slice(1,3).map(x=>hm(x.t)).join(", ")}</div>`:"";
  // a bus that passed my stop in the last 10 minutes
  const ps=passedMyStop(), g=[...ps].reverse().find(x=>!x.before), gb=ps[ps.length-1], ago=g?Math.round((Date.now()-g.t)/60000):null;
  const missed=g&&ago<=10?`${ago<=5?"Just missed one":"One"} · passed ${ago<=1?"a minute":ago+" min"} ago`
              :gb&&gb.before&&Date.now()-gb.t<=10*60000?`One passed before ${hm(gb.t)}`:"";
  // estimated arrival at the getting-off stop for the next bus: live methods if it has a position, else the timetable gap
  let arr="";
  if(ts&&ts.along>s.along){ const nb=p[0].ref&&model.find(b=>b.ref===p[0].ref); let ta=null;
    if(nb&&!nb.stale){ ta=bestPred(nb,ts); }
    if(ta==null&&Number.isFinite(ts.off)&&Number.isFinite(s.off)) ta=p[0].t+(ts.off-s.off)*1000;
    if(ta!=null) arr=at(ts,ta); }
  set(hm(p[0].t),{html:sn(s)},line,then+(missed?`<div class="missed">${missed}</div>`:""),"on",p[0].src==="tt"||!p[0].ref?{tt:1}:{ref:p[0].ref},arr,when(p[0]));
}
// route as one right-to-left Hebrew phrase: origin ← destination (destination emphasised, no English in between)
// one weight for both names: <b> inside the 600-weight chip became 900, which Segoe UI lacks for Hebrew, so a fallback font was used
function routeHtml(from,to){ return `<bdi dir="rtl" lang="he" class="rt">${from?`<span class="mut">${esc(from)}</span> ← `:""}<span>${esc(to||"")}</span></bdi>`; }
function dirPick(){   // the variant that runs back (19 also has short variants and one from another origin)
  const o=dirOptions(); if(!o.length) return null; if(!route) return o[0];
  const me=parseRouteName(route), head=x=>String(x||"").split("/")[0].trim();
  const end=(stop,city,want,wantCity)=>stop===want?2:head(stop)&&head(stop)===head(want)?1.5:(city&&city===wantCity&&me.fromCity!==me.toCity)?1:0;
  const score=r=>{ const n=parseRouteName(r);
    return (String(r.route_direction)!==String(route.route_direction)?3:0)+end(n.fromStop,n.fromCity,me.toStop,me.toCity)+end(n.toStop,n.toCity,me.fromStop,me.fromCity); };
  return o.reduce((b,r)=>score(r)>score(b)?r:b,o[0]); }
function renderTitle(){
  const txt=title.loop?`<span class="num">${esc(title.num)}</span><bdi dir="rtl" lang="he" class="rt">↺ ${esc(title.from)}${title.city?` <span class="mut">· ${esc(title.city)}</span>`:""}</bdi>`
          :title.to?`<span class="num">${esc(title.num)}</span>${routeHtml(title.from,title.to)}${title.city?` <bdi class="mut" lang="he" style="font-weight:400">· ${esc(title.city)}</bdi>`:""}`
                   :`<span class="num">${esc(title.num)}</span><bdi>${esc(title.from||"")}</bdi>`;
  const pk=dirPick();   // quick direction switch at the right end of the chip
  $("lineChip").innerHTML=`<span class="lt">${txt}</span>`+(pk?`<span id="swap" role="button" aria-label="Switch direction: to ${esc(prettyRoute(pk).to||"")}" title="Switch direction"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/></svg></span>`:"");
  document.title=`${title.num} ${title.loop?"↺ "+title.from:title.to?"→ "+title.to:""} · PluriBus`;
  rememberLine();
}
// recent lines (for the picker); may not persist in browsers that drop localStorage
const RECENT_KEY="recentLines";
function recentLines(){try{return JSON.parse(load(RECENT_KEY)||"[]");}catch(_){return [];}}
function rememberLine(){
  if(!REF||!title.to) return; const k=`${LINE}|${REF}|${title.from}|${title.to}`; if(rememberLine.k===k) return; rememberLine.k=k;
  const l=recentLines().filter(r=>String(r.ref)!==String(REF)); l.unshift({line:LINE,ref:REF,from:title.from,to:title.to}); store(RECENT_KEY,JSON.stringify(l.slice(0,6)));
}
function renderRecent(){
  const shown=new Set((pickOpts||routeOpts).map(r=>String(r.line_ref)).concat(String(REF)));
  const l=recentLines().filter(r=>!shown.has(String(r.ref))); $("recentWrap").style.display=l.length?"":"none";
  $("recent").innerHTML=l.map(r=>`<button class="opt" data-ref="${esc(r.ref)}" data-line="${esc(r.line)}"><b>${esc(r.line)}</b> ${routeHtml(r.from,r.to)}</button>`).join("");
}
let pickOpts=null, BOARD_ALL=false;
function renderLineOpts(){   // the picker's line results (js/search.js): one block per line, its directions inside
  const el=$("lineOpts"), list=pickOpts||routeOpts; el.innerHTML=list.length?lineGroupsHtml(list):"";
  if(typeof starCurrentLine==="function") starCurrentLine();
  renderTitle();
}
let lastModel=[];
// Per-redraw memo: one render calls these 3-4 times (board, hero, strip, focus bus). Same inputs within the same
// second give the same result, so all parts of the screen show one consistent picture and the work is done once.
let modelSeq=0; const modelIds=new WeakMap(), mid=m=>{ if(!m||typeof m!=="object") return 0; let v=modelIds.get(m); if(!v){ v=++modelSeq; modelIds.set(m,v); } return v; };
function memoSec(fn,keyFn,sec=1){ let k=null,v; return function(...a){ const key=keyFn(...a)+"|"+Math.floor(Date.now()/(sec*1000)); if(key!==k){ k=key; v=fn.apply(this,a); } return v; }; }
myStopPredictions=memoSec(myStopPredictions,m=>[mid(m),MY_STOP,TO_STOP,SEL_BUS,rides.length,prof?prof.obs:0].join(","));
tripClaims=memoSec(tripClaims,m=>[mid(m),rides.length,vehicles.size,liveEta.size,newestMs,stops.length].join(","));
ghostTrips=memoSec(ghostTrips,()=>[rides.length,vehicles.size,liveEta.size,newestMs,mid(lastModel),stops.length].join(","));
passedMyStop=memoSec(passedMyStop,()=>[MY_STOP,newestMs,vehicles.size,stops.length].join(","));

function render(){
  updateLoading();
  const model=buildModel(); lastModel=model;
  if(isPlanKey(SEL_BUS)){ const st=planStart(SEL_BUS), b=model.find(x=>x.start!=null&&Math.abs(x.start-st)<90000), c=tripClaims(model).by.get(st);
    const ref=b?b.ref:c&&model.some(x=>x.ref===c)?c:null;
    if(ref){ log(`selected trip ${hm(st)}: bus ${ref} runs it`); SEL_BUS=ref; } }
  tracking.sync(model);
  renderMap(model); renderDiagram(model); renderBoard(model); renderHero(model); renderTitle(); renderTraffic(); renderAccuracy(); renderStrip(model); renderFresh(); renderBusDetails(model);
  $("strip").classList.toggle("pick",!myStop()&&stops.length>0); $("lineHint").style.display=myStop()?"none":"";
  $("probeInfo").textContent=(probeInfo||"not run yet")+(probeAt?` · last run ${hm(probeAt)}`:"");
  const st=$("status");
  const lv=liveState==="ok"||liveState==="ok-warn"?"live":liveState==="untried"?"":"live positions unavailable";
  st.className=(liveState!=="ok"&&liveState!=="ok-warn"&&liveState!=="untried")?"err":"";
  if(!okCount&&!refreshErr&&!model.length){st.className="";st.textContent="Waiting for bus data…";return;}
  else if(refreshErr){st.className="err";st.textContent=`Can't reach the bus data right now · retrying`;return;}
  const active=model.filter(b=>!b.stale);
  st.innerHTML=active.length?`${active.length} bus${active.length===1?"":"es"} on the road · positions from ${hm(Math.max(...active.map(b=>tms(b.r))))}${lv?` · ${lv}`:""}`
                            :`No ${esc(title.num)} buses on the road right now`;   // details in ⚙︎ debug log
  if(LINE_FAIL) st.textContent+=" · Timetable unavailable";
  st.innerHTML+=` · ${VERSION}${lastRun?` · updated ${hm(lastRun)}`:""}`;
}

