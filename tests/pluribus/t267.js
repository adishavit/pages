const assert=require("node:assert/strict");
const {roadClock,filter,propagate,forecast,predict,spatialMass,smoothMass,surface,bound,K}=require("../../pluribus/bayes");
const sum=a=>a.reduce((s,x)=>s+x,0);
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+" vs "+b);
const components=(a,level)=>a.reduce((n,x,i)=>n+(x>=level&&(!i||a[i-1]<level)),0);
const weights=xs=>{
  const p=new Float64Array(xs.length*K);
  xs.forEach((v,i)=>p[i*K]=v);
  return p;
};
// A 40 m road cell must populate all four 10 m bins it overlaps.
assert.deepEqual([...spatialMass([0,40,80],weights([0,1,0]))],[0,0,.25,.25,.25,.25,0,0]);
const atoms=spatialMass([0,50,50,50,105],weights([.2,0,.5,0,.3]));
near(sum(atoms),1);near(atoms[5],.5);near(atoms.at(-1),.3);
assert.equal(surface([0,105],weights([0,1])).a,105);
for(const radius of [1,5,100])near(sum(smoothMass(atoms,radius)),1);
// Two well-separated hypotheses retain an empty valley.
const peaks=surface([0,100,100,100,2900,2900,2900,3000],weights([0,0,.5,0,0,.5,0,0]));
assert.equal(components(peaks.values,Math.max(...peaks.values)/2),2);
near(peaks.values[150-peaks.first],0);
const legs=[{to:20000,pace:.05}],stops=[{along:0},{along:20000}];
for(const gap of [30,60,90]){
  const fixes=[0,1,2].map(i=>({t:i*gap*1000,a:6000-(2-i)*gap*20}));
  const c=roadClock(legs),p=filter(c,stops,fixes);
  const mass=propagate(p.p.slice(),new Float64Array(p.p.length),120);
  near(sum(mass),1,1e-7);
  const fine=surface(c.x,mass,5),normal=surface(c.x,mass,10);
  assert.equal(fine.a,normal.a);
  assert.equal(components(normal.values,Math.max(...normal.values)/2),1,"uniform highway should have one dominant peak");
  const peak=Math.max(...normal.values);
  let delta=0;
  for(let i=0;i<normal.values.length;i++){
    const j=2*(i+normal.first)-fine.first;
    delta=Math.max(delta,Math.abs((normal.values[i]-(fine.values[j]||0)-(fine.values[j+1]||0))/peak));
  }
  assert.ok(delta<.05,"density changes too much with resolution: "+delta);
  if(gap===60){
    const r=predict({legs,stops,fixes});
    const kept=bound(c.x,p.p.slice(),p.floor),moved=propagate(kept,new Float64Array(kept.length),120);
    assert.deepEqual(r.frames[120/r.step],surface(c.x,moved,10,p.floor));
    assert.equal(r.arrivals[1].length,2048);
    const old=forecast(c,stops,p,120);
    console.log("120 s highway replay, old regions",old.frames[24].bands[0].length,"new peaks",components(normal.values,Math.max(...normal.values)/2),"max density change",delta);
  }
}
// A held bus and a moving one should still propagate differently.
function minuteForecast(speed){
  const fixes=Array.from({length:6},(_,i)=>({t:i*60000,a:8000-(5-i)*60*speed}));
  const r=predict({legs,stops,fixes}),c=roadClock(legs),posterior=filter(c,stops,fixes);
  for(const seconds of [60,120,300,900]){
    const p=propagate(posterior.p.slice(),new Float64Array(posterior.p.length),seconds);
    assert.equal(r.medians[seconds/r.medianStep],surface(c.x,p).a);
  }
  assert.ok(r.medians.every((a,i)=>!i||a>=r.medians[i-1]));
  return r.medians[60/r.medianStep]-r.medians[0];
}
assert.ok(minuteForecast(0)<100);
assert.ok(minuteForecast(20)>1000);
console.log("Harness passed");
