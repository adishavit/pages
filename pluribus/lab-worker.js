"use strict";
importScripts("./bayes.js?v=v277","./particles.js?v=v266");
const fits=fetch("./motion.json?v=v266").then(r=>r.json());
self.onmessage=async({data:{id,input}})=>{
  try{
    const fixes=input.fixes.filter(f=>(f.available??f.t)<=input.at);
    const r=ParticleTracker.infer({...input,fixes},(await fits)[input.ref]);
    if(!r.offRoute){
      const xs=r.points.map(p=>p.a);
      r.bands=regions(xs,input.legs.at(-1).to);
      const clock=roadClock(input.legs,input.stops);
      const posterior=filter(clock,input.stops,fixes.filter(f=>f.t>=r.t-720000));
      const age=(input.at-r.t)/1000;
      const grid=forecast(clock,input.stops,posterior,age+5);
      r.grid={a:grid.frames[Math.floor(age/5)].a,eta:grid.arrivals.map(ts=>Math.max(0,ts[256]-age))};
    }
    postMessage({id,r});
  }catch(e){postMessage({id,error:e.message});}
};
