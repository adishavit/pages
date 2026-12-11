// Stations as a bus state (v277): dwell in wall seconds, the stop
// field's forward bound, and silence after the usual report interval.
const assert=require("node:assert/strict");
const B=require("../../pluribus/bayes.js");
const {roadClock,filter,propagate,advance,forecast,surface,K}=B;
const sum=a=>a.reduce((s,x)=>s+x,0);
const stations=[{code:"A",along:0},{code:"B",along:2000},{code:"C",along:4000}];
const run=(clock,obs,age,silent=true)=>{
  const post=filter(clock,stations,obs),a=post.p.slice(),b=new Float64Array(a.length);
  let p=a;
  for(let s=4,k=1;s<=age;s+=4,k++)p=advance(p,p===a?b:a,4,clock,silent?(k-1)*4-30:-1e9);
  return p;
};
const beyond=(clock,p,metres)=>{let m=0;for(let i=0;i<clock.x.length;i++)if(clock.x[i]>metres)for(let k=0;k<K;k++)m+=p[i*K+k];return m;};

// Stop time folded into measured pace moves to the station; a timetable
// plateau is replaced by the dwell state. Without stations nothing changes.
const measured=[{to:4000,pace:.1,measured:1}];
assert.equal(roadClock(measured).end,400);
assert.ok(roadClock(measured,stations).end<400,"measured pace gives back the expected stop time");
const planned=[{to:2000,pace:.1,dwell:20},{to:4000,pace:.1}];
assert.equal(roadClock(planned).end,420);
assert.equal(roadClock(planned,stations).end,400,"the plateau becomes a bus state");
assert.equal(roadClock(planned).next,null);

// Capture conserves mass and holds arriving buses at the station.
const clock=roadClock([{to:4000,pace:.1}],stations);
const moving=[0,1,2].map(i=>({t:i*30000,a:1700+i*90}));
let p=filter(clock,stations,moving).p;
const settled=propagate(p.slice(),new Float64Array(p.length),60,clock.next);
assert.ok(Math.abs(sum(settled)-1)<1e-9,"capture conserves mass");
const station=Math.round(clock.arrival(2000));
const held=settled[station*K+7];
assert.ok(held>.2,"arriving buses dwell at the station: "+held);
const free=roadClock([{to:4000,pace:.1}]);
const through=propagate(filter(free,stations,moving).p,new Float64Array(free.x.length*K),60);
assert.ok(beyond(clock,settled,2100)<beyond(free,through,2100),"fewer buses run straight through");

// The station named by the feed bounds the bus ahead: past the next station
// in 0.5% of 1.79 M reports. A GPS fix beyond it still wins (lagging feed).
const named=run(clock,[{t:0,a:1900,code:"A"}],0);
assert.ok(beyond(clock,named,1990)<.05,"stop field caps progress at the next station");
const contrary=surface(clock.x,run(clock,[{t:0,a:2300,code:"A"}],0)).a;
assert.ok(contrary>2200,"a contradicting GPS fix is not trapped: "+contrary);

// Silence after the usual report interval favours a held bus.
const quiet=surface(clock.x,run(clock,moving,180)).a, loud=surface(clock.x,run(clock,moving,180,false)).a;
assert.ok(quiet<loud,"silence slows the forecast: "+quiet+" vs "+loud);
assert.equal(surface(clock.x,run(clock,moving,40)).a,surface(clock.x,run(clock,moving,40,false)).a,"no effect within the grace period");

// The sampled arrivals obey the same capture: the median arrival at C agrees
// with the time the propagated mass passes C.
const post=filter(clock,stations,moving),f=forecast(clock,stations,post,null,2048);
const sampled=f.arrivals[2][1024];
let q=post.p.slice(),tmp=new Float64Array(q.length),t=0;
while(beyond(clock,q,3999)<.5&&t<1200){q=propagate(q,tmp,4,clock.next);tmp=q===tmp?post.p.slice().fill(0):tmp;t+=4;}
assert.ok(Math.abs(sampled-t)<=.1*t+8,"sampler "+sampled+" vs grid "+t);

// Regression: line 157, 11 Dec 2026, 09:10 trip. Last fix 09:25:11 just past
// stop 7; the bus reached stop 8 at 09:26:06 and held there 4+ minutes. The
// v276 ribbon showed stop 10 at 150 s and gave stop 8 under 5%.
const H=require("../../pluribus/held.json");
const at=(c,age)=>{
  const post=filter(c,H.stations,H.fixes),a=post.p.slice(),b=new Float64Array(a.length);
  let p=a;
  for(let s=4,k=1;s<=age;s+=4,k++)p=c.next?advance(p,p===a?b:a,4,c,(k-1)*4-30):propagate(p,p===a?b:a,4);
  return 1-beyond(c,p,H.later[1].a+10);
};
const stop8=at(roadClock(H.legs,H.stations),150), before=at(roadClock(H.legs),150);
assert.ok(stop8>before,"the held bus keeps more probability at stop 8: "+stop8.toFixed(3)+" vs "+before.toFixed(3));
console.log({held,named:beyond(clock,named,1990),quiet,loud,sampled,grid:t,stop8,before});
console.log("Harness passed");
