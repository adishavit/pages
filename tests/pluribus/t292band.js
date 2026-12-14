// The drawn position band never starts behind the newest report by more than that report's position error:
// a bus does not drive backwards. (Line 15, 14 Dec 2026: the band reached ~150 m behind the last report.)
const assert=require("node:assert/strict");
const {predict}=require("../../pluribus/bayes");
const legs=[{to:3000,pace:.12},{to:20000,pace:.08}];
const stops=[{along:0,code:1},{along:2400,code:2},{along:2900,code:3},{along:4000,code:4},{along:20000,code:5}];
const cases={
  "slow bus near a stop":[{t:0,a:2100,code:2,order:2},{t:60000,a:2250,code:2,order:2},{t:120000,a:2380,code:2,order:2}],
  "fix off the road":[{t:0,a:5000,off:60},{t:30000,a:5300,off:80}],
  "single fix":[{t:0,a:9000}],
  "stopped bus":[{t:0,a:6000},{t:60000,a:6000},{t:120000,a:6005}],
};
for(const [name,fixes] of Object.entries(cases)){
  const last=fixes.at(-1),gps=Math.hypot(22,Math.min(100,last.off||0)),r=predict({legs,stops,fixes});
  r.frames.forEach((f,i)=>{
    const start=f.first*f.width;                     // the band's lowest edge in metres
    assert.ok(start>=last.a-gps-f.width,`${name}, frame ${i*r.step} s: band starts at ${start} m, report at ${last.a} m`);
    let below=0; for(let j=0;j<f.mass.length&&(f.first+j+1)*f.width<=last.a-gps;j++) below+=f.mass[j];
    assert.ok(below<1e-9,`${name}: posterior mass ${below} behind the report`);
  });
}
console.log("Harness passed");
