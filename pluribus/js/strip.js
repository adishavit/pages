"use strict";
window.__appParts=(window.__appParts||0)+1;
// ---------- subway-style strip: one line, stations spaced by sqrt(planned minutes) ----------
// Square root keeps long highway gaps visibly long (~4x a city gap instead of ~19x); inside a gap, position is linear.
// Oriented like the map (west on the left), so it flips for lines heading west. All stations named (angled labels are
// accepted practice on single-line strip maps); the part already passed by the bus coming to my stop is dimmed and
// its next stops are emphasised; jams get a stripe pattern so colour is not the only cue.
// Loop lines (start and end < 300 m apart) are drawn as a racetrack: outbound on the top bar up to the turnaround (the
// station farthest from the start), back on the bottom bar; the turnaround leg is the rounded end.
let stripX0=null, stripFlip=false, stripU=null, stripRow=null, LOOPK=-1, stripLo=3, stripHi=97;
const LOOP_M=8, LOOP_MIN_STOPS=20, SNAKE_MIN_STOPS=30;   // short lines read fine as a straight strip
let SNAKE=false;
// loop lines that go out and back on the same streets: "twin" = the station facing this one on the other pass (< 120 m)
let STRIP_TWIN=[], ALIGN_FACING=load("alignFacing")!=="0";
// Facing stops ("twins") on out-and-back loops: a way-out stop i and a way-back stop j are candidates if they are within
// 120 m and their names match (same streets in any order, small spelling differences allowed: רקנאטי/רקאנטי).
// Facing pairs can't cross (going out in one order, the way back meets them in reverse), so this is not a plain
// bipartite matching: a sequence-alignment DP picks the non-crossing set with the best total score.
function normTokens(n){ return String(n||"").replace(/["'״׳`]/g,"").split("/").map(t=>t.replace(/\s+/g,"")).filter(Boolean).sort(); }
function lev(a,b){ const m=a.length,n=b.length; if(Math.abs(m-n)>2) return 9; let p=[...Array(n+1).keys()];
  for(let i=1;i<=m;i++){ const c=[i]; for(let j=1;j<=n;j++) c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); p=c; } return p[n]; }
function namesMatch(a,b){ const A=normTokens(a),B=normTokens(b); if(!A.length||!B.length) return false;
  const [S,L]=A.length<=B.length?[A,B]:[B,A]; return S.every(t=>L.some(u=>t===u||(t.length>3&&lev(t,u)<=2))); }
function computeTwins(){ const n=stops.length; STRIP_TWIN=stops.map(()=>null); if(!title.loop||n<4) return;
  let K=0,bd=-1; stops.forEach((st,i)=>{const d=dist(stops[0].lat,stops[0].lon,st.lat,st.lon); if(d>bd){bd=d;K=i;}});   // turnaround
  const T=[...Array(K+1).keys()], R=[]; for(let j=n-1;j>K;j--) R.push(j);   // way out in order, way back reversed
  const sc=(i,j)=>{ const d=dist(stops[i].lat,stops[i].lon,stops[j].lat,stops[j].lon); if(d>=120||!namesMatch(stops[i].name,stops[j].name)) return null;
    return 1+0.5*(1-d/120)+(stops[i].name===stops[j].name?0.25:0); };
  const D=[...Array(T.length+1)].map(()=>new Float64Array(R.length+1));
  for(let a=1;a<=T.length;a++) for(let b=1;b<=R.length;b++){ const v=sc(T[a-1],R[b-1]);
    D[a][b]=Math.max(D[a-1][b],D[a][b-1],v==null?-1:D[a-1][b-1]+v); }
  for(let a=T.length,b=R.length;a>0&&b>0;){ const v=sc(T[a-1],R[b-1]);
    if(v!=null&&Math.abs(D[a][b]-(D[a-1][b-1]+v))<1e-9){ STRIP_TWIN[T[a-1]]=R[b-1]; STRIP_TWIN[R[b-1]]=T[a-1]; a--; b--; }
    else if(D[a][b]===D[a-1][b]) a--; else b--; } }
function stripLayout(){
  if(stops.length<2){stripX0=null;return;}
  LOOPK=-1; SNAKE=false; computeTwins();
  if(title.loop&&stops.length>=LOOP_MIN_STOPS){ let k=-1,bd=0; stops.forEach((st,i)=>{const d=dist(stops[0].lat,stops[0].lon,st.lat,st.lon); if(d>bd){bd=d;k=i;}});
    if(k>=2&&k<=stops.length-3) LOOPK=k; }
  const w=[];
  for(let i=0;i<stops.length-1;i++){
    const dt=stops[i+1].off-stops[i].off, da=stops[i+1].along-stops[i].along;
    w.push(Math.max(0.35,Math.log1p(Math.max(0,da)/250)));   // spacing ~ log of the distance between stations (long highway legs compressed)
  }
  // long one-way lines: fold at the middle (by strip spacing) into a snake, so each station gets twice the width
  if(LOOPK<0&&!title.loop&&stops.length>=SNAKE_MIN_STOPS&&($("stripIn").clientWidth||360)/stops.length<24){ const tot=w.reduce((a,b)=>a+b,0); let u=0,k=0;   // only when crowded (not on a wide screen)
    while(k<w.length-1&&u+w[k]<=tot/2){u+=w[k];k++;} LOOPK=Math.max(2,Math.min(stops.length-3,k)); SNAKE=true; }
  stripFlip=LOOPK>=0?stops[LOOPK].lon<stops[0].lon:stops[stops.length-1].lon<stops[0].lon;   // like the map: west on the left
  if($("strip").classList.contains("loop")!==(LOOPK>=0)){ $("strip").classList.toggle("loop",LOOPK>=0); requestAnimationFrame(()=>setSheet(sheetIdx)); }   // strip height changed: re-fit the panel
  { const r=$("alignRow"); if(r) r.style.display=(LOOPK>=0&&!SNAKE&&STRIP_TWIN.some((t,i)=>t!=null&&i<=LOOPK))?"flex":"none"; }
  if(LOOPK>=0){ let u=0; stripU=[0]; for(const v of w){u+=v; stripU.push(u);}
    if(!SNAKE&&ALIGN_FACING) alignFacing();
    stripX0=stops.map((_,i)=>foldU(stripU[i]).x); stripRow=stops.map((_,i)=>i<=LOOPK?0:1);
    stripLo=LOOP_M; stripHi=100-LOOP_M; LG=loopGeom(); return; }
  LG=null;
  stripU=null; stripRow=null;
  const tot=w.reduce((a,b)=>a+b,0), M=3; let x=M; stripX0=[x];
  for(const v of w){x+=v/tot*(100-2*M); stripX0.push(x);}
  if(stripFlip) stripX0=stripX0.map(v=>100-v);
  stripLo=M; stripHi=100-M;
}
// racetrack: put each return-pass station under the outbound station it faces (when it has one); the others are
// spaced between those anchors as before. Only the bottom bar moves. Optional (setting), in case it reads oddly.
function alignFacing(){
  const K=LOOPK, n=stops.length, uK=stripU[K], uK1=stripU[K+1], uN=stripU[n-1];
  if(!(uK>0&&uN>uK1)) return;
  const anc=[[K+1,0]];   // [station, fraction along the bottom bar from the bend]
  for(let j=K+2;j<n-1;j++){ const i=STRIP_TWIN[j]; if(i==null||i>K) continue; const f=1-stripU[i]/uK;
    if(f>anc[anc.length-1][1]+0.01&&f<0.99) anc.push([j,f]); }   // keep the order (a twin out of order is skipped)
  anc.push([n-1,1]); if(anc.length<=2) return;
  const f0=stops.map((_,j)=>(stripU[j]-uK1)/(uN-uK1));
  // don't crush the stations between two anchors (e.g. a tail with no facing stops, as at the end of 62): drop the
  // anchor that squeezes a stretch below 65% of its normal spacing, until none does
  for(let changed=true;changed&&anc.length>2;){ changed=false;
    for(let a=0;a<anc.length-1;a++){ const [j0,g0]=anc[a],[j1,g1]=anc[a+1], nat=f0[j1]-f0[j0];
      if(nat>0&&(g1-g0)/nat<0.65){ anc.splice(a+1<anc.length-1?a+1:a,1); changed=true; break; } } }
  if(anc.length<=2) return;
  for(let a=0;a<anc.length-1;a++){ const [j0,g0]=anc[a],[j1,g1]=anc[a+1];
    for(let j=j0;j<=j1;j++){ const t=(f0[j]-f0[j0])/((f0[j1]-f0[j0])||1); stripU[j]=uK1+(g0+t*(g1-g0))*(uN-uK1); } }
}
// racetrack: unfolded coordinate (cumulative spacing) -> position on the top (row 0) or bottom (row 1) bar
function foldU(u){
  const K=LOOPK, uK=stripU[K], uK1=stripU[K+1], uN=stripU[stripU.length-1], M=LOOP_M, W=100-2*M; let x,row;
  if(u<=uK){ x=M+u/(uK||1)*W; row=0; }
  else if(u<uK1){ x=100-M; row=(u-uK)/((uK1-uK)||1)<.5?0:1; }      // on the turnaround leg: the rounded end
  else { x=100-M-(u-uK1)/((uN-uK1)||1)*W; row=1; }
  return {x:stripFlip?100-x:x,row};
}
// Lens: while a finger is on the strip, a 1-D fisheye (Sarkar & Brown) spreads stations near the finger
// and compresses the rest; order is preserved and it relaxes smoothly on release.
let lensF=50, lensK=0, lensAnim=0;
function lensX(x){ return lensGen(x,stripLo,stripHi); }
// Local lens. Inside a window (~±150 px around the finger, slid inward at the ends of the line) the spacing is
// redistributed: a core of ±30 px around the finger is magnified M×, the rest of the window shrinks evenly (never
// below 45%) to make room; outside the window nothing moves. Piecewise linear, so always in order (no crossings or
// pile-ups). M adapts to the local spacing: just enough for ~LENS_TARGET px between stations, 1 (no lens) where they
// already are that far apart (wide screens, sparse lines).
const LENS_CORE=30, LENS_WIN=150, LENS_TARGET=44, LENS_MMAX=3.5, LENS_QMIN=0.45;
let lensGainF=null, lensGainV=1, lensSpread=1;   // lensSpread: <1 while the lens deflates on release
function lensUnits(){ const loop=LOOPK>=0&&LG; return {loop, ppu:loop?1:($("stripIn").clientWidth||360)/100}; }
function lensMag(){   // wanted magnification at the finger
  if(lensGainF===lensF) return lensGainV; lensGainF=lensF;
  const {loop,ppu}=lensUnits(), xs=stops.map((_,i)=>loop?loopP(stripU[i]):stripX0[i]);
  const near=xs.map(x=>[Math.abs(x-lensF),x]).sort((a,b)=>a[0]-b[0]).slice(0,4).map(z=>z[1]).sort((a,b)=>a-b);
  const g=near.length>1?(near[near.length-1]-near[0])/(near.length-1)*ppu:Infinity;
  lensGainV=Math.max(1,Math.min(LENS_MMAX,LENS_TARGET/Math.max(1,g))); if(lensGainV<1.15) lensGainV=1;
  return lensGainV; }
function lensGen(x,lo,hi){
  if(lensK<=0||!stripX0||x<=lo||x>=hi) return x;
  const M0=lensMag(); if(M0<=1) return x;
  const {ppu}=lensUnits(), c=LENS_CORE*lensSpread/ppu, w=Math.min(LENS_WIN*lensSpread/ppu,(hi-lo)/2), f=Math.max(lo,Math.min(hi,lensF));
  let a=f-w, b=f+w; if(a<lo){b+=lo-a;a=lo;} if(b>hi){a-=b-hi;b=hi;} a=Math.max(lo,a);   // slide the window inside the line
  if(x<=a||x>=b) return x;
  const c0=Math.max(a,f-c), c1=Math.min(b,f+c), C=c1-c0, rest=(b-a)-C; if(C<=0) return x;
  let M=1+(M0-1)*lensK, q=rest>0?((b-a)-M*C)/rest:1;
  if(q<LENS_QMIN){ q=LENS_QMIN; M=((b-a)-q*rest)/C; }
  const t=x<c0?(x-a)*q:x<c1?(c0-a)*q+(x-c0)*M:(c0-a)*q+C*M+(x-c1)*q;
  return a+t; }
// while the lens is on, names away from the finger fade, so the magnified ones read clearly
function lensFar(i){ if(lensK<=0||lensMag()<=1) return false; const {loop,ppu}=lensUnits(); const x=loop?loopP(stripU[i]):stripX0[i];
  return Math.abs(x-lensF)*ppu>LENS_CORE*lensSpread*1.6; }
const SX=i=>LOOPK>=0&&LG?loopAt(stripU[i]).x/LG.W*100:lensX(stripX0[i]);       // station position on screen (%), lens applied
function stripX(a){ return LOOPK>=0&&stripU?stripPos(a).x:lensX(stripXraw(a)); }
function stripPos(a){ if(LOOPK<0||!LG) return {x:lensX(stripXraw(a)),row:0};
  const q=loopAt(stripUraw(a)); return {x:q.x/LG.W*100,y:q.y,row:q.lo?1:0}; }
// ---- racetrack geometry (px): one continuous track. Top straight (start → turnaround), the bend (turnaround leg),
// bottom straight back; the closing bend (end → start) is drawn dashed. The lens works on the distance along this
// track, so under the lens stations slide around the bend from one side to the other, as on a circle.
let LG=null;
function loopGeom(){ const W=$("stripIn").clientWidth||360, xa=W*LOOP_M/100, r=11, S=W-2*xa, Lb=Math.PI*r;
  return {W,xa,xb:W-xa,r,yT:104,S,Lb,Lline:2*S+Lb}; }
function loopP(u){ const G=LG, K=LOOPK, uK=stripU[K], uK1=stripU[K+1], uN=stripU[stripU.length-1];
  return u<=uK?u/(uK||1)*G.S:u<uK1?G.S+(u-uK)/((uK1-uK)||1)*G.Lb:G.S+G.Lb+(u-uK1)/((uN-uK1)||1)*G.S; }
function loopXY(P){ const G=LG; let x,y;
  if(P<=G.S){x=G.xa+P;y=G.yT;} else if(P<=G.S+G.Lb){const f=(P-G.S)/G.r; x=G.xb+G.r*Math.sin(f); y=G.yT+G.r*(1-Math.cos(f));}
  else {x=G.xb-(P-G.S-G.Lb); y=G.yT+2*G.r;}
  if(stripFlip) x=G.W-x; return {x,y,lo:y>G.yT+G.r+0.01}; }
const loopLens=P=>lensGen(P,0,LG.Lline);
const loopAt=u=>loopXY(loopLens(loopP(u)));
function loopProj(px,py){ const G=LG, x=stripFlip?G.W-px:px, cx=Math.max(G.xa,Math.min(G.xb,x));   // finger -> distance along the track
  const c=[[Math.hypot(x-cx,py-G.yT),cx-G.xa],[Math.hypot(x-cx,py-G.yT-2*G.r),G.S+G.Lb+(G.xb-cx)]];
  if(x>G.xb){ const dx=x-G.xb, dy=py-G.yT-G.r, f=Math.max(0,Math.min(Math.PI,Math.atan2(dx,-dy))); c.push([Math.abs(Math.hypot(dx,dy)-G.r),G.S+f*G.r]); }
  c.sort((a,b)=>a[0]-b[0]); return c[0][1]; }
function stripUraw(a){   // loop lines: along-route metres -> unfolded coordinate
  if(a<=stops[0].along) return 0;
  for(let i=0;i<stops.length-1;i++){const A=stops[i].along,B=stops[i+1].along;
    if(a<=B){const f=B>A?(a-A)/(B-A):0; return stripU[i]+f*(stripU[i+1]-stripU[i]);}}
  return stripU[stripU.length-1];
}
function stripXraw(a){
  if(!stripX0) return 0;
  if(LOOPK>=0&&stripU) return foldU(stripUraw(a)).x;
  if(a<=stops[0].along) return stripX0[0];
  for(let i=0;i<stops.length-1;i++){const A=stops[i].along,B=stops[i+1].along;
    if(a<=B){const f=B>A?(a-A)/(B-A):0; return stripX0[i]+f*(stripX0[i+1]-stripX0[i]);}}
  return stripX0[stripX0.length-1];
}
// ---- Label thinning (both strip and map): priority + collision detection, as map libraries do. Labels are placed in
// priority order; one that would overlap an already placed label is left out. Priorities: From/To (always), names under
// the lens, the followed bus's next stop, the two ends of the line, the first stop of each run on the same street, then
// the other same-street stops. Ties go in route order, so the choice is stable.
function runFirsts(){ return stops.map((s,i)=>i===0||shortName(stops[i-1].name)!==shortName(s.name)); }
function labPri(i,nextI,firsts,useLens){ const s=stops[i];
  if(s.code===MY_STOP||s.code===TO_STOP) return 0;
  if(useLens&&lensK>0&&!lensFar(i)) return 1;
  if(i===nextI) return 2; if(i===0||i===stops.length-1) return 3; return firsts[i]?4:5; }
// All names lean the same way (up-right above the line, down-right below), at 40°; a name that would run off the
// right edge stands up steeper instead (up to 85°), so names never point at each other and cross.
// (Flipping direction, at the middle or at the edge, made neighbours cross.)
const labAngle=(x,w,W)=>{ const room=W-2-x; if(room>=w*Math.cos(40*Math.PI/180)) return 40; return Math.min(85,Math.acos(Math.max(0,Math.min(1,room/w)))*180/Math.PI); };
let LAB_A=[];
const LAB_ANG=40*Math.PI/180, LAB_H=9; let labCtx=null; const labWc=new Map();   // LAB_H: collision height a bit under the 12 px line box (touching ascenders are fine)
function labWidth(text,bold){ const k=(bold?"b":"n")+text; let w=labWc.get(k);
  if(w==null){ if(labCtx===null){ try{ labCtx=document.createElement("canvas").getContext("2d")||false; }catch(_){ labCtx=false; } }
    if(labCtx){ labCtx.font=`${bold?700:400} 11px ${getComputedStyle(document.body).fontFamily}`; w=labCtx.measureText(text).width+4; }
    else w=text.length*(bold?6.3:5.8)+4;   // no canvas: estimate
    labWc.set(k,w); }
  return w; }
// the slanted box a strip label covers (matches the .slab CSS: 40°, anchored at the station end, above or below the line)
const stripRowLo=i=>LOOPK>=0&&LG?loopAt(stripU[i]).lo:false;
function labQuad(ax,ay,w,right,low,deg){ const A=deg!=null?deg*Math.PI/180:LAB_ANG, c=Math.cos(A), s=Math.sin(A);
  const u=low?(right?[c,-s]:[c,s]):(right?[c,s]:[c,-s]), n=low?(right?[s,c]:[-s,c]):(right?[s,-c]:[-s,-c]);
  const p=right?[ax-w*u[0],ay-w*u[1]]:[ax,ay], q=[p[0]+w*u[0],p[1]+w*u[1]];
  return [p,q,[q[0]+LAB_H*n[0],q[1]+LAB_H*n[1]],[p[0]+LAB_H*n[0],p[1]+LAB_H*n[1]]]; }
function quadsOverlap(a,b){   // separating-axis test for two convex quads
  for(const P of [a,b]) for(let k=0;k<4;k++){ const p=P[k], q=P[(k+1)%4], nx=q[1]-p[1], ny=p[0]-q[0], L=Math.hypot(nx,ny)||1;
    let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;
    for(const v of a){ const d=(v[0]*nx+v[1]*ny)/L; a0=Math.min(a0,d); a1=Math.max(a1,d); }
    for(const v of b){ const d=(v[0]*nx+v[1]*ny)/L; b0=Math.min(b0,d); b1=Math.max(b1,d); }
    if(a1<=b0+1||b1<=a0+1) return false; }
  return true; }
// cands: [{i,pri,w,qf:w=>quad}] -> Map station index -> label width (px)
function placeLabels(cands){ const placed=[], out=new Map();
  for(const c of [...cands].sort((x,y)=>x.pri-y.pri||x.i-y.i)){
    if(c.pri===0){ const q=c.qf(c.w); placed.push(q); out.set(c.i,c.w); continue; }
    const q=c.qf(c.w); if(!placed.some(p=>quadsOverlap(p,q))){ placed.push(q); out.set(c.i,c.w); } }
  return out; }
// @route-model
const shortName=n=>String(n).split("/")[0].replace(/^ת\. ?רכבת /,"").replace(/^ת\.רק''ל /,"").replace(/^ת\. מרכזית /,"").trim();
// A bus on screen never moves backward along the route. The Bayesian median can fall behind what was shown, most often
// right after the page opens: the bus is first placed by the Classic estimate, which runs ahead, until the worker's
// first answer. The bus then holds its place until the median catches up (it is still inside its band, which runs
// forward from the last report). A median far behind (BACK_RESET m: a corrected report) moves it back at once.
const shownAt=new Map(), BACK_RESET=500;
function busNowAlong(b){
  if(b.planned) return b.along;   // a selected timetable trip: no report to project from (plannedBus places it)
  const key=b.ref==null?null:[DIR_GEN,b.start,typeof trafficRoadKey==="function"?trafficRoadKey():""].join("/"), held=key&&shownAt.get(b.ref);
  const prior=held&&held.key===key?held.a:null;
  let a=typeof tracking!=="undefined"?tracking.position(b):null;
  if(a!=null){ if(prior!=null&&a<prior&&prior-a<BACK_RESET) a=prior; }   // Bayesian: hold, never back
  else{ const age=Math.max(0,(Date.now()-goT(b))/1000); a=b.stale?quietAlong(b):projectedAlong(b.along,b.sp,age); }
  if(key) shownAt.set(b.ref,{key,a});
  return a; }
// A quiet bus is drawn where the bus-traffic model puts it now, counted from its last report (the same model and start
// as its countdown); without traffic data, where the timetable puts it, shifted by its delay when last seen. Never behind
// its last report, and not past the stop its countdown is about: it is due there, not known to have passed.
function quietAlong(b){
  let a;
  if(haveTraffic()) a=advance(b.along,Math.max(0,(Date.now()-goT(b))/1000));
  else{ if(b.start==null) return b.along; a=alongAtOff((Date.now()-b.start)/1000-(b.delay||0)*60); if(a==null) return b.along; }
  const t=typeof busTarget==="function"?busTarget(b):null;
  return Math.max(b.along,t?Math.min(a,t.along):a); }
// @end-route-model
// selected bus (tap a bus tag on the strip or a bus on the map); null = automatic
// Tapping a bus selects it: the headline at the bottom switches to that bus (no card opens); tapping the selected bus
// again unselects it. Its stop-by-stop times are behind the Details button under the headline.
let SEL_BUS=window.MAP_CARRY?.selected??null, DETAILS=false;
function selectBus(ref){ openPicker(false); RIDE=null;
  if(ref==null){ SEL_BUS=null; DETAILS=false; toast("Unselected"); render(); return; }
  ref=String(ref);
  if(ref===SEL_BUS){ SEL_BUS=null; DETAILS=false; toast("Unselected"); render(); return; }
  SEL_BUS=ref; DETAILS=false;
  const b=selBusOf(lastModel);
  toast(`Selected ${title.num}${b&&b.start!=null?" "+hm(b.start):""}${b&&b.planned?(b.start>Date.now()?" · not on the road yet":" · no bus reported"):""}`);
  if(b&&HAVE_MAP){ browseMap(); map.panTo(pointAt(busNowAlong(b)),{animate:true}); }
  render(); }
// Riding: the selected bus, once my location has moved with it (RIDE) or once it has
// passed my boarding stop. The headline is then my arrival at my getting-off stop (else the end of the line). Any change
// of selection ends it (the location trail is kept, so riding on is found again at the next fix).
let RIDE=null; const meTrail=[];
function riding(b){ if(!b||b.ref!==SEL_BUS) return false;
  if(RIDE===b.ref) return "gps";
  const s=myStop(); return s&&passedStop(b,s)?"passed":false; }
// Called on each location fix: moving with the selected bus = 400 m or more forward along the route within the last
// 3 minutes (faster than walking) and now within 400 m (or the GPS accuracy) of the bus. True when riding starts.
function rideCheck(){
  if(!ME||meIsOld()) return false;
  const a=meAlong(); if(a==null) return false;
  if(!meTrail.length||meTrail[meTrail.length-1].t<ME.t) meTrail.push({t:ME.t,a});
  while(meTrail.length&&ME.t-meTrail[0].t>180000) meTrail.shift();
  const sb=SEL_BUS&&lastModel.find(b=>b.ref===SEL_BUS);
  if(!sb||sb.stale||RIDE===SEL_BUS) return false;
  const moved=a-Math.min(...meTrail.map(x=>x.a)), near=Math.abs(a-busNowAlong(sb))<=Math.max(400,ME.acc||0);
  if(moved<400||!near) return false;
  RIDE=SEL_BUS; log(`riding: location moved ${Math.round(moved)} m with bus ${SEL_BUS}`); return true; }
// The stop a bus's countdown is about, one choice for its map and strip label, its map tooltip, the headline and the
// line diagram: my boarding stop until the bus passes it (with none picked: my getting-off stop); for the selected bus
// while I ride it, my getting-off stop (if I picked none: the end of the line, but only when my location shows I'm on
// it). null: no countdown for this bus (it passed my stop, or I picked no stop).
function busTarget(b){
  const s=myStop(), ts=toStop(), ride=riding(b);
  if(ride){ const d=ts||(ride==="gps"?stops[stops.length-1]:null); return d&&!passedStop(b,d)?d:null; }
  if(s) return passedStop(b,s)?null:s;
  return ts&&!passedStop(b,ts)?ts:null;
}
// Details of the selected bus: my stops first (boarding, getting off), then its next stops; one time per stop, the same
// prediction as the headline and the labels (no second source beside it).
function renderBusDetails(model){ const el=$("s-bus"); if(!el) return;
  const b=selBusOf(model);
  if(!b){ el.hidden=true; if(SEL_BUS&&(model.length||isPlanKey(SEL_BUS))){ SEL_BUS=null; DETAILS=false; } return; }
  if(!DETAILS){ el.hidden=true; return; }
  const mine=[myStop(),toStop()].filter(s=>s&&!passedStop(b,s)), next=stops.filter(s=>s.along>b.along+30&&!mine.includes(s)).slice(0,6);
  const row=s=>{ const p=selAt(b,s), t=p&&p!=="passed"?p.t:null, r=t?tracking.range(p):"";
    const tag=s.code===MY_STOP?" <span class=\"mut\">· your stop</span>":s.code===TO_STOP?" <span class=\"mut\">· get off</span>":"";
    return `<tr${s.code===MY_STOP?' class="mine"':s.code===TO_STOP?' class="dest"':""}><td><span class="rtl">${esc(s.name)}</span>${tag}</td><td class="tr">${t?`<b>${hm(t)}</b> <span class="mut">${esc(inTxt(t))}</span>${r?`<div class="mut">${esc(r)}</div>`:""}`:"–"}</td></tr>`; };
  $("busHd").innerHTML=`${esc(title.num)}${b.start!=null?" "+hm(b.start):""} · stop by stop${b.planned?" · timetable trip, no bus reported":b.stale?` · no live data since ${hm(tms(b.r))}`:""}`;
  $("busStops").innerHTML=mine.length||next.length?`<table>${mine.map(row).join("")}${mine.length&&next.length?`<tr class="sep"><td colspan="2">Next stops</td></tr>`:""}${next.map(row).join("")}</table>`:`<div class="mut">At the end of the line.</div>`;
  el.hidden=false;
}
function focusBus(model){ // the selected bus; else the bus coming to my stop (else the leading active bus)
  if(SEL_BUS){ const sb=selBusOf(model); if(sb) return sb; }
  const p=myStop()?myStopPredictions(model):[]; const r=p.find(x=>x.ref&&model.some(b=>b.ref===x.ref));
  return r?model.find(b=>b.ref===r.ref):model.find(b=>!b.stale)||null;
}
const PKB=`<svg class="pkb" width="16" height="8" viewBox="-8 -3.2 16 8" aria-hidden="true"><path fill="currentColor" d="M-8 -3H2Q8 -3 8 .5V3H-8Z"/><g fill="#fff" opacity=".92"><rect x="-6.6" y="-1.8" width="2.3" height="1.9" rx=".5"/><rect x="-3.6" y="-1.8" width="2.3" height="1.9" rx=".5"/><rect x="-.6" y="-1.8" width="2.3" height="1.9" rx=".5"/><path d="M2.4 -1.8H3.6Q6 -1.8 6 -.2Q6 .1 5.6 .1H2.4Z"/></g><circle cx="-4" cy="3.2" r="1.1" fill="currentColor"/><circle cx="4" cy="3.2" r="1.1" fill="currentColor"/></svg>`;   // tiny side-view bus, drawn only in the minimised view
function renderStrip(model){
  const el=$("stripIn"); if(!el) return;
  stripLayout(); if(!stripX0){el.innerHTML="";return;}
  if(LOOPK>=0&&LG){ renderLoopStrip(model); staggerStrip(); return; }
  const fb=focusBus(model), busA=fb?fb.along:-1;
  // grey out whole stretches only once the bus has cleared them: up to the last station it has passed
  const passedA=fb&&SEL_BUS?Math.max(-1,...stops.filter(s=>passedStop(fb,s)).map(s=>s.along)):-1;   // stations the followed bus has actually left behind
  const nextIdx=fb?stops.map((s,i)=>i).filter(i=>stops[i].along>busA+30).slice(0,4):[];
  const L=(a0,a1)=>{const x0=stripX(a0),x1=stripX(a1);return {l:Math.min(x0,x1),w:Math.max(.3,Math.abs(x1-x0))};};
  let h="";
  // line: traffic colour where measured; jams striped; passed part dimmed
  for(let i=0;i<stops.length-1;i++){
    const A=stops[i].along,B=stops[i+1].along; let pieces=[];
    if(prof&&B>A){ let cur=null;
      for(let k=Math.floor(A/prof.C);k<prof.n&&k*prof.C<B;k++){const lv=cellLevel(k), sp=lv!=null&&cellSparse(k), a0=Math.max(A,k*prof.C), a1=Math.min(B,(k+1)*prof.C);
        if(cur&&cur.lv===lv&&cur.sp===sp) cur.a1=a1; else { if(cur) pieces.push(cur); cur={lv,sp,a0,a1}; } }
      if(cur) pieces.push(cur); }
    if(!pieces.length) pieces=[{lv:null,a0:A,a1:B}];
    for(const p of pieces){
      // split at the focus bus: before it = passed (dimmed)
      const parts=(passedA>p.a0&&passedA<p.a1)?[{...p,a1:passedA,past:true},{...p,a0:passedA,past:false}]:[{...p,past:p.a1<=passedA}];
      for(const q of parts){ const g=L(q.a0,q.a1);
        const bg=q.lv==null?"var(--acc)":q.lv===2?"repeating-linear-gradient(135deg,#c62828 0 4px,#7f0000 4px 7px)":LEVEL_COLOR[q.lv];
        h+=`<i class="sl${q.lv===2?" jam":q.lv===1?" slow":""}${q.sp&&q.lv!=null?" sp":""}${q.past?" past":""}" style="left:${g.l}%;width:${g.w}%;background:${bg};${q.lv==null&&!q.past?"opacity:.5;":""}"></i>`; }
    }
    const gx=Math.abs(SX(i+1)-SX(i));
    if(gx>7){   // direction: the same chevron on the track as on the folded strip and the map
      const A=stops[i].along,B=stops[i+1].along, k=prof?Math.floor(((A+B)/2)/prof.C):-1, lv=prof&&k<prof.n?cellLevel(k):null;
      h+=`<svg class="lchev${B<=passedA?" past":lv==null?" nodata":""}" aria-hidden="true" viewBox="-5 -5 10 10" style="left:${(SX(i)+SX(i+1))/2}%;transform:translate(-50%,-50%)${stripFlip?" rotate(180deg)":""}"><path d="M-1.8 -2.4 L1.4 0 L-1.8 2.4"/></svg>`; }
  }
  // remaining travel time of the followed bus to my getting-off stop (our estimate), between the bus and that stop
  { const t=toStop();
    if(t&&fb&&!fb.stale&&busA<t.along-30){ const eta=bestPred(fb,t);
      if(eta!=null){ const m=minsTo(eta);
        const gx=(stripX(Math.max(0,passedA))+SX(stops.indexOf(t)))/2;
        h+=`<span class="sgap" style="left:${gx}%" title="time left for this bus to reach your getting-off stop">~${m} min left</span>`; } } }
  // stations, all named (angled); my stop with its ETA
  const p=myStop()?myStopPredictions(model):[], my=myStop(), selB=selBusOf(model), selF=selB?selAt(selB,my):null;
  const myEta=selB?(selF&&selF!=="passed"?selF.t:null):(p.length?p[0].t:null), myDash=selB&&selF==="passed";
  const shownL=(()=>{ const W=$("stripIn").clientWidth||360, firsts=runFirsts();
    return placeLabels(stops.map((s,i)=>{ const mine=s.code===MY_STOP, x=SX(i)*W/100;
      const txt=shortName(s.name)+(mine&&(myEta||myDash)?" · 00′":"");
      const w=labWidth(txt,mine||s.code===TO_STOP||nextIdx.includes(i)), a=LAB_A[i]=labAngle(x,w,W);
      return {i,pri:labPri(i,nextIdx[0],firsts,true),w,qf:ww=>labQuad(x,44,ww,false,false,a)}; })); })();
  stops.forEach((s,i)=>{
    const mine=s.code===MY_STOP, past=passedA>=0&&s.along<=passedA+30&&i<stops.length-1, nx=nextIdx.includes(i);
    const dest=s.code===TO_STOP;
    h+=`<b class="sd${mine?" mine":dest?" dest":""}${past?" past":""}${nx?" next":""}${stopCls(s)}" data-code="${esc(s.code)}" style="left:${SX(i)}%" title="${esc(s.name)}${stopNote(s)?" ("+stopNote(s)+")":""}" role="button" tabindex="0" aria-label="${mine?"Boarding: ":dest?"Getting off: ":"Station: "}${esc(s.name)}"></b>`;
    const lab=esc(shortName(s.name))+(mine&&myEta?` · ${waitTxt(myEta,true)}`:mine&&myDash?" · --":"");
    if(shownL.has(i)) h+=`<span class="slab${mine?" mine":dest?" dest":""}${past?" past":""}${nx?" next":""}${lensFar(i)?" far":""}" style="left:${SX(i)}%${lensFar(i)?`;opacity:${(1-.82*lensK).toFixed(2)}`:""}"><span${LAB_A[i]>40.5?` style="transform:rotate(${(stripRowLo(i)?1:-1)*LAB_A[i]}deg)"`:""}>${lab}</span></span>`;
  });
  // destination
  h+=`<span class="sdest${stripFlip?" l":""}">${stripFlip?"◀ ":""}${esc(title.to||shortName(stops[stops.length-1].name))}${stripFlip?"":" ▶"}</span>`;
  // buses below the line: last fix (dot) and position now (pill)

  for(const b of model){
    const cls=(b.stale?"old":b.live?"live":"")+(goneBus(b)?" gone":"");
    if(tracking.showFix(b)||b.stale) h+=`<i class="sfix ${cls}" style="left:${stripX(b.along)}%" title="${b.stale?`last reported here at ${hm(tms(b.r))}`:"last reported here"}"></i>`;
    h+=`<span class="sbus ${cls}${SEL_BUS===b.ref?" focus":""}${faceLeft(b)?" fl":""}" id="sb-${esc(b.ref)}" style="left:${stripX(busNowAlong(b))}%">${busTagHtml(b,false)}${PKB}</span>`;
  }
  { const a=meAlong(); if(a!=null) h+=`<i class="smedot${meOldCls()}" style="left:${stripX(a)}%;top:52px" title="${meTitle()}"></i>`; }
  for(const t of upcomingTrips(model))  h+=`<span class="sbus up ${SX(0)<50?"upL":"upR"}${SEL_BUS===planKey(t)?" focus":""}" id="sb-${planKey(t)}" style="left:${SX(0)}%" title="scheduled, not on the road yet · tap to follow">${hm(t)}<small>dep</small>${PKB}</span>`;
  for(const g of ghostTrips()) h+=`<span class="sbus old ghost${ghostGone(g)?" gone":""}${SEL_BUS===g.key?" focus":""}" id="sb-${g.key}" style="left:${stripX(g.along)}%" title="${ghostTitle(g)}">${ghostTagHtml(g)}${PKB}</span>`;
  replaceStrip(el,h);
}
// a timetable trip with no bus seen: countdown to my stop by its prediction (dashed: not live), else its departure time
function ghostTagHtml(g){ const s=myStop(), t=s&&g.along<s.along-30?plannedPrediction(g.start,s):null;
  return t?`~${esc(waitTxt(t.t,true).replace(/^now$/,"<1′"))}<small>${minsTo(t.t)<120?hm(t.t):""}</small>`:`${hm(g.start)}<small>no data</small>`; }
const ghostTitle=g=>`${hm(g.start)} departure · no bus reported · estimated position if it left on time · tap to follow`;
const ghostGone=g=>{ const lim=toStop()||myStop(); return g.key!==SEL_BUS&&!!lim&&g.along>lim.along+30; };
// the next scheduled departures that no bus on the road matches yet (Stride lists a trip only ~5 min before it leaves):
// up to 2 within the next hour, as hollow tags at the first station
// my location on the strip (when location is on): same blue dot as on the map, where I am along the route
// (nearest point of the road; only if within 300 m of it, or within the GPS accuracy)
let ME=null;
// the phone's last fix ({lat,lon,acc,t}); older than 30 s it is drawn gray (ui.js restarts a watch that went quiet)
const meIsOld=()=>!!ME&&Number.isFinite(ME.t)&&Date.now()-ME.t>30000;
const meOldCls=()=>meIsOld()?" old":"";
const meTitle=()=>meIsOld()?`Your location ${Math.max(1,Math.round((Date.now()-ME.t)/60000))} min ago`:"You are here";
function meAlong(){ if(!ME||routePts.length<2) return null; const c=snapCands(ME.lat,ME.lon); if(!c.length) return null;
  const b=c.reduce((m,x)=>x.d<m.d?x:m); return b.d<=Math.max(300,ME.acc||0)?b.along:null; }
// Always the next one, however far ahead (an hourly line's next bus is often more than an hour away), a second one
// within the hour, and the selected trip while it waits.
function upcomingTrips(model){
  const now=Date.now(), f=tripClaims(model).free.filter(t=>t>now-60000);
  const out=f.filter((t,i)=>i===0||(i<2&&t<=now+3600000));
  if(isPlanKey(SEL_BUS)){ const st=planStart(SEL_BUS); if(f.includes(st)&&!out.includes(st)) out.push(st); }
  return out;
}
function renderLoopStrip(model){
  const el=$("stripIn"), G=LG, pc=v=>v/G.W*100, now=Date.now();
  const fb=focusBus(model), busA=fb?fb.along:-1;
  const passedA=fb&&SEL_BUS?Math.max(-1,...stops.filter(s=>passedStop(fb,s)).map(s=>s.along)):-1;   // stations the followed bus has actually left behind
  const nextIdx=fb?stops.map((s,i)=>i).filter(i=>stops[i].along>busA+30).slice(0,4):[];
  const PL=a=>loopLens(loopP(stripUraw(a)));
  const poly=(a0,a1)=>{ const P0=PL(a0),P1=PL(a1),n=Math.max(1,Math.ceil(Math.abs(P1-P0)/5)), pts=[];
    for(let j=0;j<=n;j++){const q=loopXY(P0+(P1-P0)*j/n); pts.push(q.x.toFixed(1)+","+q.y.toFixed(1));} return pts.join(" "); };
  const xa=stripFlip?G.W-G.xa:G.xa;
  let svg=SNAKE?"":`<path class="close" d="M${xa} ${G.yT+2*G.r} A${G.r} ${G.r} 0 0 ${stripFlip?0:1} ${xa} ${G.yT}"/>`, h="";
  let chev="";
  if(SNAKE){ const e=loopXY(G.Lline); svg+=`<path class="snEnd" d="M${e.x+(stripFlip?7:-7)} ${e.y-7} v14"/>`; }   // end of the line
  for(let i=0;i<stops.length-1;i++){
    const A=stops[i].along,B=stops[i+1].along; let pieces=[];
    if(prof&&B>A){ let cur=null;
      for(let k=Math.floor(A/prof.C);k<prof.n&&k*prof.C<B;k++){const lv=cellLevel(k), sp=lv!=null&&cellSparse(k), a0=Math.max(A,k*prof.C), a1=Math.min(B,(k+1)*prof.C);
        if(cur&&cur.lv===lv&&cur.sp===sp) cur.a1=a1; else { if(cur) pieces.push(cur); cur={lv,sp,a0,a1}; } }
      if(cur) pieces.push(cur); }
    if(!pieces.length) pieces=[{lv:null,a0:A,a1:B}];
    for(const p of pieces){
      const parts=(passedA>p.a0&&passedA<p.a1)?[{...p,a1:passedA,past:true},{...p,a0:passedA,past:false}]:[{...p,past:p.a1<=passedA}];
      for(const q of parts){ const pts=poly(q.a0,q.a1);
        if(q.past){ svg+=`<polyline class="past" points="${pts}"/>`; continue; }
        const sp=q.sp?" sp":"";   // seen by 1-2 buses: same colour, thinner line
        if(q.lv===2){ svg+=`<polyline class="jam${sp}" points="${pts}" style="stroke:#c62828"/><polyline class="jam${sp}" points="${pts}" style="stroke:#7f0000;stroke-dasharray:3 4"/>`; continue; }
        svg+=`<polyline class="${q.lv===1?"slow":""}${q.lv!=null?sp:""}" points="${pts}" style="stroke:${q.lv==null?"var(--acc)":LEVEL_COLOR[q.lv]};${q.lv==null?"opacity:.5":""}"/>`; } }
    // direction: a small white chevron ON the track in the middle of each segment with room for it (follows the bends)
    const P0=PL(A),P1=PL(B);
    if(P1-P0>22){ const m=(P0+P1)/2, a=loopXY(m-2), c=loopXY(m+2), q=loopXY(m), ang=Math.atan2(c.y-a.y,c.x-a.x)*180/Math.PI;
      const passedSeg=B<=passedA, lvM=(()=>{ if(!prof) return null; const k=Math.floor(((A+B)/2)/prof.C); return k<prof.n?cellLevel(k):null; })();
      // white on a coloured track; on grey (passed) or pale (no data) the white would vanish: use a darker stroke
      chev+=`<path class="chev${passedSeg?" past":lvM==null?" nodata":""}" d="M-1.8 -2.4 L1.4 0 L-1.8 2.4" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)}) rotate(${ang.toFixed(0)})"/>`; }
  }
  // remaining travel time of the followed bus to my getting-off stop, inside the track between the bus and the stop
  { const t=toStop();
    if(t&&fb&&!fb.stale&&busA<t.along-30){ const eta=bestPred(fb,t);
      if(eta!=null){ const m=minsTo(eta), q=loopXY((PL(Math.max(0,passedA))+PL(t.along))/2);
        const gx=Math.max(G.xa+24,Math.min(G.xb-24,q.x));
        h+=`<span class="sgap" style="left:${pc(gx)}%;top:${G.yT+G.r-6}px" title="time left for this bus to reach your getting-off stop">~${m} min left</span>`; } } }
  const p=myStop()?myStopPredictions(model):[], my=myStop(), selB=selBusOf(model), selF=selB?selAt(selB,my):null;
  const myEta=selB?(selF&&selF!=="passed"?selF.t:null):(p.length?p[0].t:null), myDash=selB&&selF==="passed";
  const shownL=(()=>{ const firsts=runFirsts();
    return placeLabels(stops.map((s,i)=>{ const mine=s.code===MY_STOP, q=loopAt(stripU[i]);
      const txt=shortName(s.name)+(mine&&(myEta||myDash)?" · 00′":"");
      const w=labWidth(txt,mine||s.code===TO_STOP||nextIdx.includes(i)), a=LAB_A[i]=labAngle(q.x,w,G.W);
      return {i,pri:labPri(i,nextIdx[0],firsts,true),w,qf:ww=>labQuad(q.x,q.lo?q.y+8:q.y-8,ww,false,q.lo,a)}; })); })();
  stops.forEach((s,i)=>{
    const mine=s.code===MY_STOP, past=passedA>=0&&s.along<=passedA+30&&i<stops.length-1, nx=nextIdx.includes(i), dest=s.code===TO_STOP;
    const q=loopAt(stripU[i]), x=pc(q.x), cl=`${mine?" mine":dest?" dest":""}${past?" past":""}${nx?" next":""}`;
    h+=`<b class="sd${cl}" data-code="${esc(s.code)}" style="left:${x}%;top:${q.y}px" title="${esc(s.name)}" role="button" tabindex="0" aria-label="${mine?"Boarding: ":dest?"Getting off: ":"Station: "}${esc(s.name)}"></b>`;
    const lab=esc(shortName(s.name))+(mine&&myEta?` · ${waitTxt(myEta,true)}`:mine&&myDash?" · --":"");
    if(shownL.has(i)) h+=`<span class="slab${cl}${q.lo?" lo":""}${lensFar(i)?" far":""}" style="left:${x}%;top:${q.lo?q.y+8:q.y-8}px${lensFar(i)?`;opacity:${(1-.82*lensK).toFixed(2)}`:""}"><span${LAB_A[i]>40.5?` style="transform:rotate(${(stripRowLo(i)?1:-1)*LAB_A[i]}deg)"`:""}>${lab}</span></span>`;
  });
  for(const b of model){
    const cls=(b.stale?"old":b.live?"live":"")+(goneBus(b)?" gone":""), f=loopAt(stripUraw(b.along)), n=loopAt(stripUraw(busNowAlong(b)));
    if(tracking.showFix(b)||b.stale) h+=`<i class="sfix ${cls}" style="left:${pc(f.x)}%;top:${f.y}px" title="${b.stale?`last reported here at ${hm(tms(b.r))}`:"last reported here"}"></i>`;
    h+=`<span class="sbus ${cls}${SEL_BUS===b.ref?" focus":""}${n.lo?" lo":""}${faceLeft(b)?" fl":""}" id="sb-${esc(b.ref)}" data-y="${n.y}" style="left:${pc(n.x)}%">${busTagHtml(b,false)}${PKB}</span>`;
  }
  { const a=meAlong(); if(a!=null){ const q=loopAt(stripUraw(a)); h+=`<i class="smedot${meOldCls()}" style="left:${pc(q.x)}%;top:${q.y}px" title="${meTitle()}"></i>`; } }
  { const q=loopAt(0); for(const t of upcomingTrips(model)) h+=`<span class="sbus up ${pc(q.x)<50?"upL":"upR"}${SEL_BUS===planKey(t)?" focus":""}" id="sb-${planKey(t)}" data-y="${q.y}" style="left:${pc(q.x)}%" title="scheduled, not on the road yet · tap to follow">${hm(t)}<small>dep</small>${PKB}</span>`; }
  for(const g of ghostTrips()){ const n=loopAt(stripUraw(g.along));
    h+=`<span class="sbus old ghost${ghostGone(g)?" gone":""}${SEL_BUS===g.key?" focus":""}${n.lo?" lo":""}" id="sb-${g.key}" data-y="${n.y}" style="left:${pc(n.x)}%" title="${ghostTitle(g)}">${ghostTagHtml(g)}${PKB}</span>`; }
  replaceStrip(el,`<svg class="strk" width="${G.W}" height="240" aria-hidden="true">${svg}${chev}</svg>`+h);
}
// Strip markup is rebuilt on each report. Carry the visible tag position
// through replacement so a posterior correction can glide in either direction.
function replaceStrip(el,html){
  const before=new Map();
  if(!REDUCE.matches&&!lensK&&el.animate){
    for(const tag of el.querySelectorAll(".sbus[id]")) before.set(tag.id,tag.getBoundingClientRect());
  }
  el.innerHTML=html; stackTags();
  if(!before.size) return;
  for(const tag of el.querySelectorAll(".sbus[id]")){
    const old=before.get(tag.id); if(!old) continue;
    const rect=tag.getBoundingClientRect(),dx=old.left-rect.left+(old.width-rect.width)/2,dy=old.top-rect.top;
    if(Math.abs(dx)+Math.abs(dy)>.2) tag.animate([{translate:dx+"px "+dy+"px"},{translate:"0 0"}],
      {duration:950,easing:"cubic-bezier(.35,0,.25,1)"});
  }
}
function faceLeft(b){ const a=busNowAlong(b), q0=stripPos(a); let d=stripPos(a+40).x-q0.x; if(Math.abs(d)<=.01) d=q0.x-stripPos(a-40).x; return d<-.01; }   // the tiny bus faces the way it travels
function tickStrip(){ if(document.hidden||!stripX0) return;
  // Each tag glides from where it is drawn to its new place by a compositor animation (translate), not by a CSS
  // transition on left, which laid the page out again on every frame. The step comes from the old and new left (no
  // reading back the drawn place). As before: minimised, small steps only and not with reduced motion (the tiny buses
  // move < 1 px per second: a transform keeps them sub-pixel); otherwise not while lensing or dragging the panel.
  const sh=$("sheet"), peek=sh.classList.contains("peek"), host=$("stripIn"), W=host?host.clientWidth:0;
  const still=$("strip").classList.contains("lensing")||sh.classList.contains("glide");
  for(const b of lastModel){const e=document.getElementById("sb-"+b.ref); if(e){ const q=stripPos(busNowAlong(b)), d=(parseFloat(e.style.left)-q.x)/100*W; e.style.left=q.x+"%";
    if(e.animate&&Math.abs(d)>.02&&(peek?!REDUCE.matches&&Math.abs(d)<40:!still))
      e.animate([{translate:d+"px 0"},{translate:"0 0"}],{duration:1000,easing:"linear",composite:"add"});   // add: chains with a glide still running
    e.classList.toggle("lo",q.row===1); e.classList.toggle("fl",faceLeft(b)); if(q.y!=null) e.dataset.y=q.y; }}
  stackTags(); }
// bus tags: first row; a tag that would overlap its left neighbour drops to the second row
function stackTags(){
  const peekOn=$("sheet").classList.contains("peek"), host=$("stripIn"), W=host?host.clientWidth:0; if(!W) return;
  // all reads before the writes below (a read after a write lays the page out again): tag widths, destination and gap labels
  const widths=new Map([...host.querySelectorAll(".sbus")].map(e=>[e,e.offsetWidth]));
  const d=host.querySelector(".sdest"), dr=d&&d.getBoundingClientRect(), gaps=d?[...host.querySelectorAll(".sgap")].map(g=>g.getBoundingClientRect()):[];
  for(const sel of [".sbus:not(.lo)",".sbus.lo"]){   // each bar of a racetrack stacks its own tags
    // horizontal extent from the CSS anchoring (not the live rect: tags glide): centred, except the hollow "dep" tags, which hang right/left of the first station
    const ext=e=>{ const c=parseFloat(e.style.left)/100*W, w=widths.get(e)||60;
      return e.classList.contains("upL")?[c-7,c-7+w]:e.classList.contains("upR")?[c+7-w,c+7]:[c-w/2,c+w/2]; };
    const tags=[...host.querySelectorAll(sel)].map(e=>{ const [l,r]=ext(e); return {e,c:parseFloat(e.style.left)/100*W,l,r}; }).sort((a,b)=>a.l-b.l);
    const end=[-1e9,-1e9];
    for(const t of tags){ const l=t.l, row=l>=end[0]+4?0:(l>=end[1]+4?1:(end[0]<=end[1]?0:1));
      end[row]=t.r; t.e.classList.toggle("r2",row===1);
      if(LOOPK>=0&&LG){ const y=+t.e.dataset.y||LG.yT, lo=t.e.classList.contains("lo"), top=peekOn?Math.round(y-15):(lo?LG.yT+2*LG.r+72+row*16:22-row*18);
        t.e.style.top=top+"px"; t.e.style.setProperty("--ph",Math.max(4,lo?top-y:y-top-14)+"px"); } } }
  // the destination label gives way to the "~N min left" label
  if(d){ let hide=false;
    for(const gr of gaps){ if(gr.right>dr.left-4&&gr.left<dr.right+4) hide=true; }
    d.style.visibility=hide?"hidden":""; }
}
setInterval(tickStrip,1000);
setInterval(()=>{ if(!document.hidden&&lastModel) renderStrip(lastModel); },30000);   // keep dimming / ETA current

