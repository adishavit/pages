// One JSON summary per route/model. Never tune on the acceptance set.
const {infer,road}=require("../../../pluribus/particles");
const grid=require("../../../pluribus/bayes"),fits=require("../../../pluribus/motion.json");
const q=(a,p)=>a[Math.floor(a.length*p)];
const sorted=a=>a.sort((a,b)=>a-b);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function crps(xs,y){
  const n=xs.length;
  return xs.reduce((s,x,i)=>s+Math.abs(x-y)-(2*i+1-n)*x/n,0)/n;
}
const groups=new Map();
function score(d,name,a,xs,arrival,ms){
  const key=d.ref+"/"+name;
  if(!groups.has(key))groups.set(key,{trips:new Set(),pos:[],cover:[],passed:[],ms:[],eta:{},prev:new Map(),jumps:[]});
  const g=groups.get(key);
  g.trips.add(d.trip);g.pos.push(a-d.actual);g.ms.push(ms);
  if(xs)g.cover.push(+(q(xs,.1)<=d.actual&&d.actual<=q(xs,.9)));
  g.passed.push(+d.stops.some(s=>s.along>d.actual&&a>s.along+30));
  for(const {i,truth:y} of d.targets){
    const ts=arrival(i),med=q(ts,.5),k=d.trip+"/"+i,p=g.prev.get(k);
    if(p&&d.at-p.at===60000&&p.fix===d.fixes.at(-1).t&&p.profile===d.profileAt)g.jumps.push(Math.abs(med+60-p.med));
    g.prev.set(k,{at:d.at,fix:d.fixes.at(-1).t,profile:d.profileAt,med});
    for(const bucket of ["all",...[5,15,30].filter(m=>Math.abs(y/60-m)<=2.5)]){
      (g.eta[bucket]??=[]).push([Math.abs(med-y),crps(ts,y),+(q(ts,.1)<=y&&y<=q(ts,.9)),q(ts,.9)-q(ts,.1),
        (mean(Array.from(ts,x=>+(x<=300)))-+(y<=300))**2]);
    }
  }
}
async function main(){
  for await(const line of require("node:readline").createInterface({input:process.stdin})){
    const d=JSON.parse(line),f=d.fixes.at(-1),age=(d.at-f.t)/1000;
    if(d.profileAt>d.at||d.fixes.some(x=>x.t>d.at||x.available>d.at))throw Error("Future evidence");
    const c=grid.roadClock(d.legs),clock=road(d.legs),t=clock.time(f.a);
    const a=c.x[Math.min(c.end,Math.round(c.arrival(f.a)+age))];
    score(d,"traffic",a,null,i=>[Math.max(0,c.arrival(d.stops[i].along)-c.arrival(f.a)-age)],0);
    const timetable=road(d.stops.slice(1).flatMap((s,i)=>{
      const prev=d.stops[i];return s.along>prev.along?[{to:s.along,pace:Math.max(1,s.off-prev.off)/(s.along-prev.along)}]:[];
    }));
    for(const [name,elapsed] of [["schedule",(d.at-d.start)/1000],["persistence",timetable.time(f.a)+age]])
      score(d,name,timetable.at(elapsed),null,i=>[Math.max(0,timetable.time(d.stops[i].along)-elapsed)],0);
    if(!process.env.SKIP_GRID){
      const start=performance.now();
      const g=grid.roadClock(d.legs,d.stops),p=grid.filter(g,d.stops,d.fixes.filter(x=>x.t>=f.t-720000));
      const r=grid.forecast(g,d.stops,p,age+5),u=age/r.step,j=Math.floor(u);
      score(d,"v265",r.frames[j].a+(r.frames[j+1].a-r.frames[j].a)*(u-j),null,i=>r.arrivals[i].map(x=>Math.max(0,x-age)),performance.now()-start);
    }
    for(const omit of ["","odometer","velocity","held","dwell","departure","stop"]){
      const start=performance.now(),r=infer(d,fits[d.ref],{without:[omit]});
      if(r.offRoute)throw Error("Unpaired off-route case");
      const ms=performance.now()-start,xs=sorted(r.points.map(p=>p.a));
      score(d,omit?"without-"+omit:"particles",r.median,xs,i=>r.arrivals[i],ms);
      if(!omit)score(d,"peak",r.peak,xs,i=>r.arrivals[i],ms);
    }
  }
  for(const [model,g] of groups){
    const frac=pred=>mean(g.pos.map(x=>+pred(x)));
    const eta=Object.fromEntries(Object.entries(g.eta).map(([k,v])=>{
      const err=sorted(v.map(x=>x[0])),avg=i=>mean(v.map(x=>x[i]));
      return [k,{n:v.length,median:q(err,.5),p90:q(err,.9),crps:avg(1),coverage:avg(2),width:avg(3),brier:avg(4)}];
    }));
    console.log(JSON.stringify({model,trips:g.trips.size,n:g.pos.length,within:frac(x=>Math.abs(x)<=300),ahead:frac(x=>x>300),
      behind:frac(x=>x< -300),passed:mean(g.passed),coverage:mean(g.cover),ms:q(sorted(g.ms),.5),
      unchanged:g.jumps.length,maxJump:g.jumps.length?Math.max(...g.jumps):null,eta},(_,x)=>typeof x==="number"?+x.toFixed(5):x));
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={crps};
