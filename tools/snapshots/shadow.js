// Only demand for a normal full snapshot can start a sample. Never poll on
// behalf of the experiment. Keep trip keys private and expose daily sums only.
const {infer}=require("../../pluribus/particles.js");
const fits=require("../../pluribus/motion.json");
const DAY=86400000,day=t=>new Date(t).toISOString().slice(0,10);
const key=(ref,t)=>"shadow/v1/"+ref+"/"+day(t);
function crossing(fixes,test,interpolate){
  const rows=fixes.filter(f=>f.off<100).sort((a,b)=>a.t-b.t);
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],dt=b.t-a.t;
    if(dt<=0||dt>150000||Math.abs(b.a-a.a)>dt*.04||!test(a,b))continue;
    return interpolate(a,b);
  }
  return null;
}
function settle(p,fixes,s){
  if(!p.done){
    const x=crossing(fixes,(a,b)=>a.t<=p.at&&b.t>=p.at,(a,b)=>a.a+(b.a-a.a)*(p.at-a.t)/(b.t-a.t));
    if(x!=null){
      s.positions++;s.classicMetres+=Math.abs(p.classic-x);s.particleMetres+=Math.abs(p.a-x);
      s.inside+=+(x>=p.lo&&x<=p.hi);s.classicAhead+=+(p.classic>x+300);s.particleAhead+=+(p.a>x+300);
      p.done=true;
    }
  }
  p.targets=p.targets.filter(q=>{
    const t=crossing(fixes,(a,b)=>a.a<q.x&&b.a>=q.x,(a,b)=>a.t+(b.t-a.t)*(q.x-a.a)/(b.a-a.a));
    if(t==null)return true;
    if(t<p.at){s.alreadyPassed++;return false;}
    s.arrivals++;s.classicSeconds+=Math.abs(q.classic-t)/1000;s.particleSeconds+=Math.abs(q.t-t)/1000;
    s.arrivalInside+=+(t>=q.lo&&t<=q.hi);s.widthSeconds+=(q.hi-q.lo)/1000;
    return false;
  });
}
function createShadow(cache){
  const recent=new Map();
  function sample(snapshot,inputs){
    const {ref,asOf:at}=snapshot;
    if(!fits[ref]||at-(recent.get(ref)||0)<60000)return;
    recent.set(ref,at);
    const rows=inputs(),pendingKey="shadow/pending/"+ref;
    const s=cache.get(key(ref,at),at)||{day:day(at),samples:0,positions:0,classicMetres:0,particleMetres:0,inside:0,
      classicAhead:0,particleAhead:0,arrivals:0,classicSeconds:0,particleSeconds:0,arrivalInside:0,widthSeconds:0,alreadyPassed:0,expired:0};
    const pending=(cache.get(pendingKey,at)||[]).filter(p=>{
      const row=rows.find(b=>b.key===p.key);
      if(row)settle(p,row.fixes,s);
      if(p.done&&!p.targets.length)return false;
      if(at-p.at>5400000){s.expired++;return false;}
      return true;
    });
    const b=rows[s.samples%rows.length];
    if(b&&Number.isFinite(b.classic)){
      const input=b.input(),r=infer(input,fits[ref]);
      if(!r.offRoute){
        const xs=r.points.map(p=>p.a).sort((a,b)=>a-b);
        const vehicle=b.key.split("/")[0];
        const classic=new Map(snapshot.arrivals.find(([v])=>v===vehicle)?.[1]||[]);
        const targets=input.stops.flatMap((stop,i)=>{
          const t=classic.get(stop.code)?.t,ts=r.arrivals[i];
          if(!Number.isFinite(t)||stop.along<=r.last.a||input.stops.filter(x=>x.code===stop.code).length!==1)return [];
          return [{x:stop.along,classic:t,t:at+1000*ts[150],lo:at+1000*ts[30],hi:at+1000*ts[270]}];
        });
        pending.push({key:b.key,at,classic:b.classic,a:r.median,lo:xs[30],hi:xs[270],targets});
        s.samples++;
      }
    }
    cache.put(pendingKey,pending,at+5400000);
    cache.put(key(ref,at),s,at+7*DAY);
  }
  function report(ref,now){
    return Array.from({length:8},(_,i)=>cache.get(key(ref,now-i*DAY),now)).filter(Boolean);
  }
  return {sample,report};
}
module.exports={createShadow,settle};
