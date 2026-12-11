// Stream one causal replay case per JSON line. Input contract in BAYES.md.
// Scores paired forecasts only. Classic is the traffic-only projection.
const readline=require("node:readline");
const {roadClock,filter,forecast}=require("../../pluribus/bayes.js");
const groups=new Map();
function add(key,trip,classic,bayes,covered,width){
  if(!groups.has(key)) groups.set(key,{trips:new Set(),n:0,classic:0,bayes:0,covered:0,width:0});
  const g=groups.get(key);g.trips.add(trip);g.n++;
  g.classic+=Math.abs(classic);g.bayes+=Math.abs(bayes);g.covered+=+covered;g.width+=width;
}
async function main(){
  for await(const line of readline.createInterface({input:process.stdin})){
    const {route,trip,at,legs,stops,fixes,actual,classic,targets}=JSON.parse(line);
    if(fixes.some(f=>f.t>at)) throw Error("Future observation");
    const clock=roadClock(legs,stops),post=filter(clock,stops,fixes),age=(at-post.t)/1000;
    const r=forecast(clock,stops,post,age+5),u=age/r.step,i=Math.floor(u),f=r.frames[i];
    const median=f.a+(r.frames[i+1].a-f.a)*(u-i);
    if(Number.isFinite(actual)&&Number.isFinite(classic)){
      const bands=f.bands[1];
      add(route+" position (m)",trip,classic-actual,median-actual,bands.some(([a,b])=>a<=actual&&actual<=b),
        bands.reduce((s,[a,b])=>s+b-a,0));
    }
    for(const {i,truth,baseline} of targets){
      if(!Number.isFinite(baseline)||!Number.isFinite(truth)) continue;
      const xs=r.arrivals[i],q=p=>Math.max(0,xs[Math.floor(xs.length*p)]-age);
      add(route+" ETA (s)",trip,baseline-truth,q(.5)-truth,q(.1)<=truth&&truth<=q(.9),q(.9)-q(.1));
    }
  }
  for(const [key,g] of groups) console.log(key,{trips:g.trips.size,n:g.n,...Object.fromEntries(
    ["classic","bayes","covered","width"].map(k=>[k,+(g[k]/g.n).toFixed(3)]))});
}
main().catch(e=>{console.error(e);process.exitCode=1});
