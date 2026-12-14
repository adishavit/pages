// Experimental one-dimensional Bayes filter. Pure functions shared by the
// browser Worker and offline replay. All times are seconds except report.t (ms).
"use strict";
// Movement in road seconds per four wall seconds. A short stop and a
// persistent queue can explain the same single fix. Repeated tiny advances
// favor the latter. These transition priors are experimental, not fitted.
// The last mode is a dwell at a station. It is only entered on reaching a
// station and lasts wall seconds, never road seconds. Fitted on 30 Nov 2026
// (54 directions): a separate long-hold state worsened every score.
const STEP=4, MOVE=[0,.045,.24,1,4,6,8,0];
const STOP={capture:.75,dwell:20,folded:1,guard:40,leak:.01,slack:150};
const SILENCE={grace:75,hazard:1/60,latency:30};
const MEMORY=[40,1200,480,65,38,42,43,STOP.dwell];
const DRAW=[.09,.00035,.004,.11,.53565,.16,.10,0], K=MOVE.length, DWELL=7;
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
// With stations, dwell is a state of the bus instead: remove the legs' dwell
// and the stop time folded into measured pace, keeping the expected total.
function roadClock(legs,stations){
  const time=[0],metres=[0];
  const stops=stations?stations.slice(1,-1).map(s=>s.along).filter(a=>a>0&&a<legs.at(-1)?.to):[];
  const run=legs.map((l,j)=>Math.max(0,l.to-(j?legs[j-1].to:0))*l.pace);
  if(stops.length){
    const expected=STOP.capture*STOP.dwell;
    for(const a of stops){
      let left=expected*STOP.folded;
      // Take it from measured running in the 300 m before the station, never
      // faster than 0.05 s/m (72 km/h).
      for(let j=legs.length-1;j>=0&&left>0;j--){
        const from=j?legs[j-1].to:0, to=legs[j].to;
        if(from>=a)continue;
        if(to<=a-300)break;
        if(!legs[j].measured)continue;
        const part=Math.min(to,a)-Math.max(from,a-300);
        const take=Math.min(left,part*(legs[j].pace-.05));
        if(take>0){run[j]-=take;left-=take;}
      }
    }
  }
  legs.forEach(({to,pace,dwell},j)=>{
    const dx=to-metres.at(-1);
    if(!(dx>0&&Number.isFinite(pace)&&pace>0)) throw Error("Invalid road leg");
    time.push(time.at(-1)+run[j]); metres.push(to);
    if(dwell>0&&!stops.length){time.push(time.at(-1)+dwell); metres.push(to);}
  });
  const end=Math.ceil(time.at(-1));
  if(!end||end>43200) throw Error("Unsupported route duration");
  function interpolate(x,from,to){
    const j=lower(from,x);
    if(!j) return 0;
    if(j===from.length) return to.at(-1);
    return to[j-1]+(to[j]-to[j-1])*(x-from[j-1])/(from[j]-from[j-1]);
  }
  const x=Float64Array.from({length:end+1},(_,i)=>interpolate(i,time,metres));
  // next[i]: the first station cell after cell i (end+1 when none). Round
  // up: a bus captured at the cell has reached the stop, so its arrival is
  // counted before the dwell, not after it.
  const next=new Int32Array(end+2).fill(end+1);
  for(const c of stops.map(a=>clamp(Math.ceil(interpolate(a,metres,time)-1e-9),1,end)))
    for(let i=c-1;i>=0&&next[i]>c;i--) next[i]=c;
  return {x,end,next:stops.length?next:null,arrival:a=>interpolate(a,metres,time)};
}
// Joint posterior p(road second, motion mode). Each transition conserves mass.
// A moving bus can stop anywhere. Persistence lets repeated slow fixes change
// the speed forecast without a driver identity. Prune negligible numerical tails.
// A bus reaching a station stops there with probability STOP.capture: a dwell,
// Only the first station of each step can capture.
function propagate(p,tmp,dt,next=null){
  const last=p.length-K, cells=p.length/K;
  while(dt>0){
    const step=Math.min(STEP,dt), keep=step===STEP?RETAIN:MEMORY.map(m=>Math.exp(-step/m));
    tmp.fill(0);
    for(let i=0;i<=last;i+=K){
      let redraw=0,present=0;
      for(let k=0;k<K;k++){redraw+=(1-keep[k])*p[i+k];present+=p[i+k];}
      if(present<1e-15) continue;
      const stop=next?next[i/K]:cells;
      for(let k=0;k<K;k++){
        const dx=MOVE[k]*step/STEP, whole=Math.floor(dx), f=dx-whole;
        const mass=keep[k]*p[i+k]+redraw*DRAW[k];
        if(!mass) continue;
        const j=Math.min(last,i+whole*K), j2=Math.min(last,j+K);
        let near=mass*(1-f), far=mass*f;
        if(stop<cells&&stop*K<=j2&&(f||stop*K<=j)){
          // Arrival precedes dwell: captured mass waits at the station itself.
          const reach=stop*K<=j?near+far:far, c=reach*STOP.capture;
          tmp[stop*K+DWELL]+=c;
          if(stop*K<=j){near-=near*STOP.capture;far-=far*STOP.capture;} else far-=c;
        }
        tmp[j+k]+=near; tmp[j2+k]+=far;
      }
    }
    [p,tmp]=[tmp,p]; dt-=step;
  }
  return p;
}
// Buses report about once a minute. A longer silence is evidence of a held
// bus: across 126 directions, report intervals over 105 s averaged under 60%
// of the usual town speed. Weigh down full-speed modes for silent time past
// the grace period, and keep the total mass at one.
function advance(p,tmp,dt,clock,silent=0){
  const a=p,b=tmp;
  while(dt>0){
    const step=Math.min(STEP,dt);
    p=propagate(p,p===a?b:a,step,clock.next);
    silent+=step; dt-=step;
    if(clock.next&&silent>SILENCE.grace){
      const w=Math.exp(-SILENCE.hazard*Math.min(step,silent-SILENCE.grace));
      let total=0;
      for(let j=0;j<p.length;j++){ if(MOVE[j%K]>=4) p[j]*=w; total+=p[j]; }
      for(let j=0;j<p.length;j++) p[j]/=total;
    }
  }
  return p;
}
// MonitoredCall names the station the bus is at or last served. Across 117
// directions (26 Nov to 1 Dec) it flipped a median 74 m before the station,
// and the bus was past the following station in 0.5% of reports. Operators
// that flip it early make only the forward bound firm.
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
  let p=a, last=null, floor=-Infinity;
  for(const f of fixes){
    const gap=last==null?Infinity:(f.t-last)/1000;
    // Small uniform relocation prior makes recovery possible even when every
    // previously likely trajectory overshot. Reinitialize after long outages.
    const reset=gap>300?1:.008;
    if(reset<1) p=advance(p,p===a?b:a,gap,clock);
    const span=stationSpan(f,stops), scale=Math.hypot(22,Math.min(100,f.off||0));
    let evidence=0;
    for(let i=0;i<x.length;i++){
      const d=(x[i]-f.a)/scale;
      let likelihood=1/((1+d*d)*(1+d*d)); // heavy-tailed GPS residual
      if(span&&clock.next){
        const behind=Math.max(0,span[0]-STOP.slack-x[i]), beyond=Math.max(0,x[i]-span[1]+STOP.guard);
        likelihood*=(.22+.78/(1+(behind/65)**2))*(STOP.leak+(1-STOP.leak)*Math.exp(-beyond/30));
      }else if(span){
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
    last=f.t; floor=f.a-scale;
  }
  // A bus never drives backwards: nothing can lie behind the newest report by
  // more than that report's own position error.
  return {p,t:last,floor};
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
// identical reports reproducible across phones and redraws. With silence
// ({step,frames}) also return eta: arrival summaries per display age that
// weigh each trajectory by the same silence evidence as the position frames.
function forecast(clock,stops,posterior,horizon=HORIZON,count=N,silence=null){
  const {x,end}=clock,{p,t}=posterior;
  let seed=0x47e51;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)+.5)/4294967296;
  // The lab retains the original v265 sampled position baseline. Production
  // only samples first crossings and propagates position mass directly.
  const frames=Array.from({length:horizon==null?0:1+Math.ceil(horizon/FRAME)},()=>new Float64Array(count));
  const targets=stops.map(s=>clock.arrival(s.along)), arrivals=targets.map(()=>new Float64Array(count));
  // fast[n*frames+c]: seconds trajectory n spends in full-speed modes after
  // the grace period, up to age c*step. advance() weighs exactly these.
  const quiet=SILENCE.grace+SILENCE.latency, fast=silence&&clock.next?new Float64Array(count*silence.frames):null;
  let j=0,cdf=p[0];
  for(let n=0;n<count;n++){
    while(cdf<(n+.5)/count&&j<p.length-1) cdf+=p[++j];
    let pos=Math.floor(j/K),mode=j%K,elapsed=0,si=0,fi=0;
    while(si<targets.length&&targets[si]<=pos) arrivals[si++][n]=0;
    // Sample the same transition as propagate. Skip whole constant-speed
    // runs. Fractional speeds use stochastic rounding at each grid step.
    let remaining=Math.floor(-Math.log(random())*MEMORY[mode]/STEP);
    while(si<targets.length||fi<frames.length){
      if(!remaining){
        let u=random(); mode=0;
        while(mode<DWELL-1&&u>DRAW[mode]) u-=DRAW[mode++];
        remaining=1+Math.floor(-Math.log(random())*MEMORY[mode]/STEP);
      }
      const integer=Number.isInteger(MOVE[mode]), steps=integer?remaining:1;
      const speed=(integer?MOVE[mode]:Math.floor(MOVE[mode]+random()))/STEP;
      let duration=STEP*steps, to=pos+duration*speed;
      // The same station capture as propagate: the run ends at the station.
      let stopped=false;
      if(clock.next&&speed>0)
        for(let s=clock.next[Math.min(end,Math.floor(pos))];s<=Math.min(to,end);s=clock.next[s])
          if(s>pos&&random()<STOP.capture){to=s;duration=(s-pos)/speed;stopped=true;break;}
      remaining-=steps;
      while(si<targets.length&&targets[si]<=to){
        arrivals[si][n]=elapsed+(targets[si]-pos)/speed; si++;
      }
      while(fi<frames.length&&fi*FRAME<=elapsed+duration){
        const q=Math.min(end,pos+(fi*FRAME-elapsed)*speed), left=Math.floor(q);
        frames[fi++][n]=x[left]+(x[Math.min(end,left+1)]-x[left])*(q-left);
      }
      if(fast&&MOVE[mode]>=4){
        const from=Math.max(elapsed,quiet),until=elapsed+duration;
        for(let c=Math.floor(from/silence.step)+1;c<silence.frames&&from<until;c++)
          fast[n*silence.frames+c]+=Math.min(until,c*silence.step)-from;
      }
      pos=to; elapsed+=duration;
      if(stopped){
        mode=DWELL;
        remaining=1+Math.floor(-Math.log(random())*MEMORY[mode]/STEP);
      }
    }
  }
  return {t,step:FRAME,frames:frames.map(xs=>{
    xs.sort();
    return {a:xs[Math.floor(count/2)],bands:regions(xs,x[end])};
  }),eta:silence?etaFrames(arrivals,fast,silence):undefined,arrivals:arrivals.map(xs=>xs.slice().sort())};
}
// For each stop and display age c*step: [P10, P50, P90] of the arrival (s
// after the last report), P(reached by then) and P(reached within 5 min),
// given that no newer report was published by then. Weighted quantiles take
// the first sorted trajectory whose cumulative weight exceeds q.
function etaFrames(arrivals,fast,{step,frames}){
  const count=arrivals[0]?.length||0,w=new Float64Array(count);
  const out=arrivals.map(()=>new Float32Array(frames*5));
  const order=arrivals.map(xs=>Uint32Array.from(xs.keys()).sort((a,b)=>xs[a]-xs[b]));
  for(let c=0;c<frames;c++){
    let total=0;
    for(let n=0;n<count;n++)total+=w[n]=fast?Math.exp(-SILENCE.hazard*fast[n*frames+c]):1;
    const age=c*step;
    arrivals.forEach((xs,i)=>{
      const o=c*5,e=out[i],q=[.1,.5,.9];
      let cum=0,k=0,now=0,soon=0;
      for(const n of order[i]){
        cum+=w[n];
        while(k<3&&cum>q[k]*total)e[o+k++]=xs[n];
        if(xs[n]<=age)now=cum;
        if(xs[n]<=age+300)soon=cum;
        else if(k===3)break;
      }
      e[o+3]=now/total;e[o+4]=soon/total;
    });
  }
  return out;
}
// Each road-clock cell represents an interval in metres. Integrate its mass
// over overlapping bins. Dwell plateaus and the absorbing endpoint are atoms.
function spatialMass(x,p,width=10){
  const end=x.at(-1),bins=new Float64Array(Math.max(1,Math.ceil(end/width)));
  for(let i=0;i<x.length;i++){
    let mass=0;
    for(let k=0;k<K;k++)mass+=p[i*K+k];
    if(!mass)continue;
    const lo=i?(x[i-1]+x[i])/2:0,hi=i+1<x.length?(x[i]+x[i+1])/2:end;
    if(hi===lo||i===x.length-1){
      bins[Math.min(bins.length-1,Math.floor(x[i]/width))]+=mass;
      continue;
    }
    for(let j=Math.floor(lo/width);j<Math.ceil(hi/width);j++)
      bins[j]+=mass*(Math.min(hi,(j+1)*width)-Math.max(lo,j*width))/(hi-lo);
  }
  return bins;
}
// Three sliding box convolutions approximate a smooth kernel in linear time.
// Reflect mass at both route ends. Only the display is smoothed.
function smoothMass(bins,radius){
  const n=bins.length,r=Math.min(radius,n-1),scale=1/(2*r+1);
  let a=bins.slice(),b=new Float64Array(n);
  const reflect=i=>i<0?-i-1:i>=n?2*n-1-i:i;
  for(let pass=0;pass<3;pass++){
    let sum=0;
    for(let j=-r;j<=r;j++)sum+=a[reflect(j)];
    for(let i=0;i<n;i++){
      b[i]=Math.max(0,sum*scale);
      if(i+1<n)sum+=a[reflect(i+r+1)]-a[reflect(i-r)];
    }
    [a,b]=[b,a];
  }
  return a;
}
// Drop mass behind the floor and renormalize. Movement only goes forward, so
// the floor holds for every later frame too.
function bound(x,p,floor){
  if(!(floor>-Infinity)) return p;
  let kept=0;
  for(let i=0;i<x.length;i++) for(let k=0;k<K;k++){
    const j=i*K+k;
    if(x[i]<floor) p[j]=0; else kept+=p[j];
  }
  if(kept>0) for(let j=0;j<p.length;j++) p[j]/=kept;
  return p;
}
function surface(x,p,width=10,floor=-Infinity){
  const bins=spatialMass(x,p,width);
  let total=0;
  for(const m of bins)total+=m;
  function quantile(q){
    let remaining=q*total;
    for(let i=0;i<bins.length;i++){
      if(bins[i]>0&&remaining<=bins[i])return Math.min(x.at(-1),(i+remaining/bins[i])*width);
      remaining-=bins[i];
    }
    return x.at(-1);
  }
  // Resolve narrow fresh fixes. Suppress small ripples in broad forecasts
  // without joining distant modes. Bandwidth is a display choice in metres.
  const spread=quantile(.9)-quantile(.1);
  const density=smoothMass(bins,Math.max(1,Math.round(clamp(.075*spread,30,180)/width)));
  // The display kernel is symmetric; keep its smear from reaching behind the floor.
  for(let i=0;i<density.length&&(i+1)*width<=floor;i++) density[i]=0;
  // Keep mass and ranking density in common units across frames. Trim only
  // negligible tails outside the posterior and its smoothed footprint.
  let first=0,last=density.length-1;
  while(first<last&&density[first]<1e-12&&bins[first]<1e-12)first++;
  while(last>first&&density[last]<1e-12&&bins[last]<1e-12)last--;
  const values=Float32Array.from(density.subarray(first,last+1),v=>v/total);
  const mass=Float32Array.from(bins.subarray(first,last+1),v=>v/total);
  // Keep the marker independent of display resolution, including point mass
  // at stops and at the terminus.
  return {a:medianPosition(x,p,total),first,width,values,mass};
}
function medianPosition(x,p,total){
  let remaining=total/2;
  for(let i=0;i<p.length;i++){
    remaining-=p[i];
    if(remaining<=0)return x[Math.floor(i/K)];
  }
  return x.at(-1);
}
function predict({legs,stops,fixes}){
  const clock=roadClock(legs,stops),posterior=filter(clock,stops,fixes);
  bound(clock.x,posterior.p,posterior.floor);
  const step=8,frames=[],a=posterior.p.slice(),b=new Float64Array(a.length);
  const {t,arrivals,eta}=forecast(clock,stops,posterior,null,2048,{step,frames:1+Math.ceil(HORIZON/step)});
  let p=a;
  // Include the frame bracketing the final usable second for interpolation.
  const medians=new Float64Array(1+Math.ceil(HORIZON/step)*step/STEP);
  for(let i=0;i<medians.length;i++){
    // A frame shown at age dt also knows that no newer report was published.
    if(i)p=advance(p,p===a?b:a,STEP,clock,(i-1)*STEP-SILENCE.latency);
    const dt=i*STEP;
    if(dt%step===0){
      const frame=surface(clock.x,p,10,posterior.floor);
      frames.push(frame);
      medians[i]=frame.a;
    }else{
      medians[i]=medianPosition(clock.x,p,p.reduce((s,v)=>s+v,0));
    }
  }
  return {t,step,frames,arrivals,eta,medians,medianStep:STEP};
}
// Offline fitting only: replace stop and silence parameters.
function tune(stop={},silence={}){
  Object.assign(STOP,stop);Object.assign(SILENCE,silence);
  MEMORY[DWELL]=STOP.dwell;
  MEMORY.forEach((m,k)=>{RETAIN[k]=Math.exp(-STEP/m);});
}
if(typeof module!=="undefined") module.exports={roadClock,filter,forecast,regions,predict,spatialMass,smoothMass,surface,bound,propagate,advance,K,tune};
else self.onmessage=({data})=>{
  const {id}=data;
  try{ self.postMessage({id,result:predict(data)}); }
  catch(error){ self.postMessage({id,error:error.message}); }
};
