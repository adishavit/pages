// Experimental one-dimensional Bayes filter. Pure functions shared by the
// browser Worker and offline replay. All times are seconds except report.t (ms).
"use strict";
// Movement in road seconds per four wall seconds. A short stop and a
// persistent queue can explain the same single fix. Repeated tiny advances
// favor the latter. These transition priors are experimental, not fitted.
const STEP=4, MOVE=[0,.045,.24,1,4,6,8], MEMORY=[40,1200,480,65,38,42,43];
const DRAW=[.09,.00035,.004,.11,.53565,.16,.10], K=MOVE.length;
const RETAIN=MEMORY.map(m=>Math.exp(-STEP/m));
const weights=DRAW.map((v,k)=>v/(1-RETAIN[k]));
const PRIOR=weights.map(v=>v/weights.reduce((a,b)=>a+b,0));
const N=512, FRAME=5, HORIZON=900;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function lower(xs,x){
  let l=0,r=xs.length;
  while(l<r){const m=(l+r)>>>1;if(xs[m]<x) l=m+1;else r=m;}
  return l;
}
// Change coordinates to expected running seconds. A step through a jam covers
// fewer metres. Flat portions represent dwell, after arrival at that stop.
function roadClock(legs){
  const time=[0],metres=[0];
  for(const {to,pace,dwell} of legs){
    const dx=to-metres.at(-1);
    if(!(dx>0&&Number.isFinite(pace)&&pace>0)) throw Error("Invalid road leg");
    time.push(time.at(-1)+dx*pace); metres.push(to);
    if(dwell>0){time.push(time.at(-1)+dwell); metres.push(to);}
  }
  const end=Math.ceil(time.at(-1));
  if(!end||end>43200) throw Error("Unsupported route duration");
  function interpolate(x,from,to){
    const j=lower(from,x);
    if(!j) return 0;
    if(j===from.length) return to.at(-1);
    return to[j-1]+(to[j]-to[j-1])*(x-from[j-1])/(from[j]-from[j-1]);
  }
  const x=Float64Array.from({length:end+1},(_,i)=>interpolate(i,time,metres));
  return {x,end,arrival:a=>interpolate(a,metres,time)};
}
// Joint posterior p(road second, motion mode). Each transition conserves mass.
// A moving bus can stop anywhere. Persistence lets repeated slow fixes change
// the speed forecast without a driver identity. Prune negligible numerical tails.
function propagate(p,tmp,dt){
  const last=p.length-K;
  while(dt>0){
    const step=Math.min(STEP,dt), keep=step===STEP?RETAIN:MEMORY.map(m=>Math.exp(-step/m));
    tmp.fill(0);
    for(let i=0;i<=last;i+=K){
      let redraw=0;
      for(let k=0;k<K;k++) redraw+=(1-keep[k])*p[i+k];
      if(redraw<1e-15) continue;
      for(let k=0;k<K;k++){
        const dx=MOVE[k]*step/STEP, whole=Math.floor(dx), f=dx-whole;
        const mass=keep[k]*p[i+k]+redraw*DRAW[k];
        const j=Math.min(last,i+whole*K);
        tmp[j+k]+=mass*(1-f);
        tmp[Math.min(last,j+K)+k]+=mass*f;
      }
    }
    [p,tmp]=[tmp,p]; dt-=step;
  }
  return p;
}
// MonitoredCall behaved like the last reached stop on 484. Other feeds can
// lead or lag. Never give zero likelihood to either side of a station.
function stationSpan(f,stops){
  if(f.code==null) return null;
  const matches=stops.map((s,i)=>String(s.code)===String(f.code)?i:-1).filter(i=>i>=0);
  const i=matches.length===1?matches[0]:matches.find(i=>i+1===f.order);
  return i==null?null:[stops[i].along,stops[i+1]?.along??Infinity];
}
function filter(clock,stops,observations){
  // Fixed-lag replay in measurement order also handles late arrivals. Never
  // count a repeated fix from a second transport as independent evidence.
  const byTime=new Map();
  for(const f of observations){
    if(!Number.isFinite(f.t)||!Number.isFinite(f.a)) continue;
    const prev=byTime.get(f.t);
    if(!prev||(!prev.code&&f.code)) byTime.set(f.t,f);
  }
  const fixes=[...byTime.values()].sort((a,b)=>a.t-b.t);
  if(!fixes.length) throw Error("No usable observations");
  const {x}=clock, a=new Float64Array(x.length*K), b=new Float64Array(a.length);
  let p=a, last=null;
  for(const f of fixes){
    const gap=last==null?Infinity:(f.t-last)/1000;
    // Small uniform relocation prior makes recovery possible even when every
    // previously likely trajectory overshot. Reinitialize after long outages.
    const reset=gap>300?1:.008;
    if(reset<1) p=propagate(p,p===a?b:a,gap);
    const span=stationSpan(f,stops), scale=Math.hypot(22,Math.min(100,f.off||0));
    let evidence=0;
    for(let i=0;i<x.length;i++){
      const d=(x[i]-f.a)/scale;
      let likelihood=1/((1+d*d)*(1+d*d)); // heavy-tailed GPS residual
      if(span){
        const outside=Math.max(0,span[0]-x[i],x[i]-span[1]);
        likelihood*=.22+.78/(1+(outside/65)**2);
      }
      for(let k=0;k<K;k++){
        const j=i*K+k;
        p[j]=likelihood*((1-reset)*p[j]+reset*PRIOR[k]/x.length);
        evidence+=p[j];
      }
    }
    if(!(evidence>0)) throw Error("Invalid observation likelihood");
    for(let j=0;j<p.length;j++) p[j]/=evidence;
    last=f.t;
  }
  return {p,t:last};
}
// Highest-density sets in metres, not road seconds. Smooth only the display
// histogram by one bin. Keep separated modes as disjoint route segments.
function regions(samples,end,width=35){
  const mass=new Map(), last=Math.max(0,Math.ceil(end/width)-1);
  for(const a of samples){
    const i=Math.floor(a/width);
    for(const d of [-1,0,1]){
      const j=clamp(i+d,0,last);
      mass.set(j,(mass.get(j)||0)+(d===0?2:1));
    }
  }
  const ranked=[...mass].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
  return [.5,.9].map(level=>{
    let total=0,threshold=Infinity;
    const bins=[];
    for(const [i,m] of ranked){
      if(total>=level*4*samples.length&&m<threshold) break;
      bins.push(i); total+=m; threshold=m;
    }
    const ranges=[];
    for(const i of bins.sort((a,b)=>a-b)){
      const right=Math.min(end,(i+1)*width);
      if(ranges.at(-1)?.[1]===i*width) ranges.at(-1)[1]=right;
      else ranges.push([i*width,right]);
    }
    return ranges;
  });
}
// Forward simulation only approximates the predictive distribution. Filtering
// above sums over every grid state. Stratification and a fixed seed keep
// identical reports reproducible across phones and redraws.
function forecast(clock,stops,posterior,horizon=HORIZON){
  const {x,end}=clock,{p,t}=posterior;
  let seed=0x47e51;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)+.5)/4294967296;
  const frames=Array.from({length:1+Math.ceil(horizon/FRAME)},()=>new Float64Array(N));
  const targets=stops.map(s=>clock.arrival(s.along)), arrivals=targets.map(()=>new Float64Array(N));
  let j=0,cdf=p[0];
  for(let n=0;n<N;n++){
    while(cdf<(n+.5)/N&&j<p.length-1) cdf+=p[++j];
    let pos=Math.floor(j/K),mode=j%K,elapsed=0,si=0,fi=0;
    while(si<targets.length&&targets[si]<=pos) arrivals[si++][n]=0;
    // Sample the same transition as propagate. Skip whole constant-speed
    // runs. Fractional speeds use stochastic rounding at each grid step.
    let remaining=Math.floor(-Math.log(random())*MEMORY[mode]/STEP);
    while(si<targets.length||fi<frames.length){
      if(!remaining){
        let u=random(); mode=0;
        while(mode<K-1&&u>DRAW[mode]) u-=DRAW[mode++];
        remaining=1+Math.floor(-Math.log(random())*MEMORY[mode]/STEP);
      }
      const integer=Number.isInteger(MOVE[mode]), steps=integer?remaining:1;
      const duration=STEP*steps, speed=(integer?MOVE[mode]:Math.floor(MOVE[mode]+random()))/STEP;
      const to=pos+duration*speed;
      remaining-=steps;
      while(si<targets.length&&targets[si]<=to){
        arrivals[si][n]=elapsed+(targets[si]-pos)/speed; si++;
      }
      while(fi<frames.length&&fi*FRAME<=elapsed+duration){
        const q=Math.min(end,pos+(fi*FRAME-elapsed)*speed), left=Math.floor(q);
        frames[fi++][n]=x[left]+(x[Math.min(end,left+1)]-x[left])*(q-left);
      }
      pos=to; elapsed+=duration;

    }
  }
  return {t,step:FRAME,frames:frames.map(xs=>{
    xs.sort();
    return {a:xs[N/2],bands:regions(xs,x[end])};
  }),arrivals:arrivals.map(xs=>xs.sort())};
}
function predict({legs,stops,fixes}){
  const clock=roadClock(legs);
  return forecast(clock,stops,filter(clock,stops,fixes));
}
if(typeof module!=="undefined") module.exports={roadClock,filter,forecast,regions,predict};
else self.onmessage=({data})=>{
  const {id}=data;
  try{ self.postMessage({id,result:predict(data)}); }
  catch(error){ self.postMessage({id,error:error.message}); }
};
