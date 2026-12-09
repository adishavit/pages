// Shared by offline replay, the diagnostic browser worker and Cloudflare shadow.
// Distance in metres, timestamps in ms, durations in seconds.
"use strict";
const ParticleTracker=(()=>{
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const density=x=>1/(1+x*x);
  function upper(xs,x){
    let a=0,b=xs.length;
    while(a<b){const m=(a+b)>>>1;if(xs[m]<=x)a=m+1;else b=m;}
    return a;
  }
  function interpolate(xs,ys,x){
    const j=upper(xs,x);
    if(!j)return ys[0];
    if(j===xs.length)return ys[j-1];
    return ys[j-1]+(x-xs[j-1])*(ys[j]-ys[j-1])/(xs[j]-xs[j-1]);
  }
  function road(legs){
    const a=[0],t=[0];
    for(const l of legs){
      const dt=(l.to-a.at(-1))*l.pace;
      if(!(l.to>a.at(-1)&&dt>0&&Number.isFinite(dt)))throw Error("Invalid road");
      a.push(l.to);t.push(t.at(-1)+dt);
    }
    return {end:a.at(-1),at:x=>interpolate(t,a,x),time:x=>interpolate(a,t,x),
      pace:x=>legs[Math.min(legs.length-1,upper(a,x)-1)].pace};
  }
  function systematic(ps,random,count=ps.length){
    let j=0,sum=ps[0].w;
    const u=random();
    return Array.from({length:count},(_,i)=>{
      while(sum<(u+i)/count&&j<ps.length-1)sum+=ps[++j].w;
      return {...ps[j],w:1/count};
    });
  }
  function infer(input,fit={},options={}){
    const {legs,stops,start}=input,N=options.n||300,disabled=new Set(options.without||[]);
    let seed=options.seed??17321;
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
    const exp=mean=>-mean*Math.log(rand());
    const sample=q=>q[Math.floor(rand()*q.length)];
    const clock=road(legs),dist=stops.map(s=>s.along),end=clock.end;
    if(!end||!dist.length||dist.some((a,i)=>!Number.isFinite(a)||a<0||a> end+1||i&&a<dist[i-1]))throw Error("Invalid stops");
    const byTime=new Map();
    for(const f of input.fixes){
      if(f.available>input.at||!Number.isFinite(f.t)||!Number.isFinite(f.a)||f.t>input.at)continue;
      const prev=byTime.get(f.t);
      if(!prev||f.o!=null&&prev.o==null)byTime.set(f.t,f);
    }
    const observations=[...byTime.values()].sort((a,b)=>a.t-b.t);
    if(!observations.length)throw Error("No usable report");
    const last=observations.at(-1),at=input.at??last.t;
    const fixes=observations.filter(f=>last.t-f.t<=1800000);
    const hasO=f=>!disabled.has("odometer")&&Number.isFinite(f.o)&&f.o>=0;
    // A positive distance can appear while a bus is still driving IN.
    // Require a recent off-route zero and a measured return toward the origin.
    // Release as soon as it starts moving away from the closest approach.
    const inbound=new Set();
    let approach=null,nearest=Infinity;
    for(const f of fixes){
      if(hasO(f)&&f.o===0&&f.off>300&&f.origin>400&&start&&Math.abs(f.t-start)<1800000){
        if(!approach||f.origin>approach.origin){approach=f;nearest=f.origin;}
      }
      if(!approach||!Number.isFinite(f.origin))continue;
      nearest=Math.min(nearest,f.origin);
      if(f.t-approach.t>900000||f.origin>nearest+180&&hasO(f)&&f.o>0){approach=null;continue;}
      if(f.origin+200<approach.origin)inbound.add(f);
    }
    const origin=f=>inbound.has(f)||hasO(f)&&f.o===0&&((f.origin??f.a)<160||start&&Math.abs(f.t-start)<1800000);
    if(last.off>200&&!origin(last))return {offRoute:true,t:last.t};
    const canHold=!disabled.has("held"),rate=canHold?(fit.holdN/fit.exposure||1/2400):0;
    const odoScale=Math.max(65,fit.odoAbs?.[5]||300);
    const odoWeight=Math.min(.32,35/odoScale);
    const velocityScale=Math.max(10,fit.velocityAbs?.[8]||30);
    const dwell=stops.map(s=>fit.dwell?.[s.code]);
    // Minute sampling detects long pauses but misses most short stops. Shrink
    // sparse long-pause frequencies and keep the profile's short dwell prior.
    const ordinary=new Map(legs.map(l=>[l.to,l.dwell||0]));
    function stopWait(i){
      if(disabled.has("dwell"))return ordinary.get(dist[i])||0;
      const [seen,held,q]=dwell[i]||[0,0,[]];
      // Redistribute the existing dwell budget. Adding every historical
      // pause on top of congestion would count the same delay twice.
      const mean=ordinary.get(dist[i])||0;
      if(!mean)return 0;
      const long=q.reduce((a,b)=>a+b,0)/(q.length||1);
      const chance=long?Math.min(held/(seen+15),.7*mean/long):0;
      if(rand()<chance)return sample(q);
      return rand()<.5?0:2*(mean-chance*long)/(1-chance);
    }
    // Integrate out the unknown total hold length. At each observation
    // draw the residual conditional on having survived the elapsed age.
    // The empirical component is discrete, the Pareto component continuous.
    const body=fit.holds?.length?fit.holds:[30,45,60,60,90,120,180];
    const tail=Math.max(90,body[Math.floor(body.length*.95)]);
    function residual(age){
      const j=upper(body,age),emp=.88*(1-j/body.length);
      const survival=.12*Math.min(1,(tail/Math.max(age,1))**1.25);
      const total=rand()*(emp+survival)<emp?body[j+Math.floor(rand()*(body.length-j))]:
        Math.max(age,tail)*rand()**(-.8);
      return Math.max(.01,Math.min(7200,total)-age);
    }
    const pace=()=>Math.exp((rand()+rand()+rand()-1.5)*.72);
    function state(a,mode="moving",left=0){
      a=clamp(a,0,end);
      return {a,x:clock.time(a),i:upper(dist,a),speed:pace(),mode,left,renew:exp(95),w:1/N};
    }
    function seedAt(f,stationary){
      if(!disabled.has("departure")&&origin(f)&&rand()<.84){
        const j=upper([150,400,1500,4000],f.origin??f.a),q=fit.waits?.[j];
        return state(0,"waiting",Math.max(0,((start||f.t)-f.t)/1000)+(q?.length?sample(q):[180,240,300,600,1320][j]));
      }
      const candidates=f.matches?.length?f.matches:[f.a];
      const a=sample(candidates)+(rand()-rand())*85;
      const p=state(a);
      if(canHold&&rand()<(stationary ? .90 : .12))queue(p);
      return p;
    }
    function queue(p){
      // A queue can creep past several GPS fixes. Infer its residual life
      // through survival, retaining slow and stationary alternatives.
      p.mode="held";p.age=0;p.left=residual(0);p.creep=rand()<.35?0:1.1*rand()**2;
    }
    // Event-driven propagation. Record first crossings before drawing dwell.
    function move(p,dt,cross){
      let elapsed=0;
      while(elapsed<dt&&p.a<end){
        if(p.left>0){
          const wait=Math.min(dt-elapsed,p.left);
          if(p.mode==="held")p.age+=wait;
          if(p.mode==="held"&&p.creep){
            const before=p.a;
            p.a=Math.min(end,p.a+wait*p.creep);p.x=clock.time(p.a);
            while(p.i<dist.length&&dist[p.i]<=p.a){
              cross?.(p.i,elapsed+Math.max(0,dist[p.i]-before)/p.creep);p.i++;
            }
          }
          p.left-=wait;elapsed+=wait;
          if(p.left>0)break;
          p.mode="moving";continue;
        }
        if(p.renew<=1e-8){p.speed=clamp(p.speed**.64*pace()**.76,.22,2.6);p.renew=exp(95);}
        const target=dist[p.i]??end,dx=Math.max(0,clock.time(target)-p.x);
        const jam=clamp(clock.pace(p.a)*5,.45,3);
        const pause=rate?exp(1/(rate*jam)):Infinity;
        const travel=dx/p.speed,step=Math.min(dt-elapsed,travel,p.renew,pause);
        elapsed+=step;p.renew-=step;p.x+=step*p.speed;
        if(step===travel){
          p.a=target;
          if(p.i<dist.length){
            cross?.(p.i,elapsed);
            p.left=stopWait(p.i++);if(p.left)p.mode="dwelling";
          }
        }else{
          p.a=clock.at(p.x);
          if(step===pause)queue(p);
        }
      }
    }
    let ps=[],previous=null,resets=0,updates=[],velocityTrust=1;
    for(const f of fixes){
      const dt=previous?(f.t-previous.t)/1000:Infinity;
      const slow=dt<180&&Math.abs(f.a-previous.a)<50;
      const scale=Math.hypot(28,Math.min(100,f.off||0));
      const candidates=f.matches?.length?f.matches:[f.a];
      const calls=stops.flatMap((s,i)=>f.code!=null&&String(s.code)===String(f.code)?[i]:[]);
      const index=calls.length===1?calls[0]:calls.find(i=>i+1===f.order);
      const gps=p=>Math.max(...candidates.map(a=>density((p.a-a)/scale)));
      const velocity=!disabled.has("velocity")&&Number.isFinite(f.v)&&f.v>=0&&f.v<150;
      // Derived speed tests sensor agreement only. It is never multiplied in
      // as another independent observation of the same two GPS fixes.
      if(velocity&&dt<180)velocityTrust=.8*velocityTrust+.2*density((f.v-3.6*(f.a-previous.a)/dt)/velocityScale);
      const weights={gps:1,odometer:hasO(f)&&f.o>0?odoWeight:0,
        stop:index!=null&&!disabled.has("stop") ? .32 : 0,velocity:velocity?velocityTrust*(f.v===0 ? .04 : .18):0};
      if(dt<=300)for(const p of ps)move(p,dt);
      const supported=ps.reduce((sum,p)=>sum+(gps(p)>.2||p.mode==="waiting"&&origin(f)?p.w:0),0);
      const reset=dt>300||supported<.005;
      if(reset){if(previous)resets++;ps=Array.from({length:N},()=>seedAt(f,slow));}
      // A bootstrap filter can lose every queue hypothesis. Mix a broad
      // road restart prior into each update. Sample that component near GPS
      // (Cauchy proposal), correcting for its proposal density below.
      if(!reset){
        const n=Math.floor(N*.14),prior=.025;
        for(const p of ps)p.w*=1-prior;
        for(let j=0;j<n;j++){
          const a=sample(candidates)+scale*Math.tan(Math.PI*(rand()-.5));
          if(a<0||a>end)continue;
          const p=state(a);
          if(canHold&&rand()<.45)queue(p);
          const proposal=candidates.reduce((s,x)=>s+density((a-x)/scale),0)/(candidates.length*Math.PI*scale);
          p.w=prior/(end*n*proposal);ps.push(p);
        }
      }
      let total=0;
      for(const p of ps){
        const waiting=p.mode==="waiting",g=waiting&&origin(f) ? .9 : gps(p);
        const o=weights.odometer?density((p.a-f.o)/odoScale):0;
        // Limit the influence of correlated position sources. A call only penalizes being
        // behind it. A lagging call must never cap forward motion.
        let likelihood=g*g*(1-weights.odometer*(1-o));
        if(weights.stop&&p.a<dist[index])likelihood*=1-weights.stop*(1-density((dist[index]-p.a)/65));
        if(weights.velocity){
          const v=p.mode==="moving"?3.6*p.speed/clock.pace(p.a):0;
          likelihood*=1-weights.velocity*(1-density((v-f.v)/velocityScale));
        }
        if(waiting&&hasO(f)&&f.o>0&&!inbound.has(f))likelihood*=.015;
        if(inbound.has(f)&&!waiting&&!disabled.has("departure"))likelihood*=.08;
        p.w*=Math.max(1e-12,likelihood);total+=p.w;
      }
      for(const p of ps)p.w/=total;
      const ess=1/ps.reduce((s,p)=>s+p.w*p.w,0);
      if(ess<N/2||ps.length>N)ps=systematic(ps,rand,N);
      for(const p of ps)if(p.mode==="held"){
        p.left=residual(p.age);
        p.creep=clamp(p.creep+.12*(rand()-rand()),0,1.1);
      }
      updates.push({t:f.t,ess,reset:!!previous&&reset,weights});
      previous=f;
    }
    const age=(at-last.t)/1000,arrivals=dist.map(()=>[]),departures=[],points=[],modes={};
    for(const p of systematic(ps,rand)){
      if(p.mode==="held")p.left=residual(p.age);
      const times=dist.map(()=>0);
      move(p,age,(i,t)=>times[i]=t);
      departures.push(p.mode==="waiting"?p.left:0);
      points.push({a:p.a,mode:p.mode});modes[p.mode]=(modes[p.mode]||0)+1/N;
      if(options.positionsOnly)continue;
      move(p,Infinity,(i,t)=>times[i]=age+t);
      for(let i=0;i<times.length;i++)arrivals[i].push(Math.max(0,times[i]-age));
    }
    const xs=points.map(p=>p.a).sort((a,b)=>a-b);
    for(const ts of arrivals)ts.sort((a,b)=>a-b);
    const bins=new Map();
    for(const a of xs){const k=Math.floor(a/60);bins.set(k,(bins.get(k)||0)+1);}
    const peak=[...bins].sort((a,b)=>b[1]-a[1])[0][0];
    const cluster=xs.filter(a=>Math.floor(a/60)===peak);
    return {at,t:last.t,departures:departures.sort((a,b)=>a-b),points,modes,updates,resets,arrivals,median:xs[N>>1],
      peak:cluster[cluster.length>>1],last};
  }
  return {infer,road};
})();
if(typeof module!=="undefined")module.exports=ParticleTracker;
