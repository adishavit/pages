// v281: arrivals at stations are counted before the dwell, and the arrival
// forecast shown at a given age uses the same silence evidence as the map.
const assert=require("node:assert/strict");
const B=require("../../pluribus/bayes.js");
const {roadClock,filter,forecast}=B;
// Moving a stop by 2 m must not move its arrival by a whole dwell. Before
// v281 the station cell was rounded to the nearest road second; when that
// rounded down, the sampler logged the arrival after the dwell (+13-16 s).
const legs=Array.from({length:30},(_,i)=>({to:100*(i+1),pace:.1,dwell:0}));
const median=along=>{
  const stops=[{code:"A",along:0},{code:"S",along},{code:"Z",along:3000}];
  const clock=roadClock(legs,stops);
  const post=filter(clock,stops,[{t:0,a:0,off:5},{t:60000,a:600,off:5}]);
  return forecast(clock,stops,post,null,2048).arrivals[1][1024];
};
for(const [a,b] of [[1004,1006],[1504,1506]]){
  const lo=median(a),hi=median(b);
  assert.ok(Math.abs(hi-lo)<2,`stop at ${a} m vs ${b} m: ${lo} s vs ${hi} s`);
}
// The arrival forecast shown at age dt and the map position at dt use the
// same silence evidence. Before v281 the jam.json bus (Karlebach queue) was
// 50% "reached" after 164 s while the map median got there after 844 s.
const jam=require("../../pluribus/jam.json");
const fixes=jam.fixes.filter(f=>f.available<=jam.at).map(f=>({t:f.t,a:f.a,off:f.o,code:f.code,order:f.order}));
const r=B.predict({legs:jam.legs,stops:jam.stops,fixes});
const frames=r.eta[jam.target].length/5,stop=jam.stops[jam.target].along;
const mapAt=r.medians.findIndex(a=>a>=stop)*r.medianStep;
let etaAt=-1;
for(let c=0;c<frames;c++)if(r.eta[jam.target][c*5+3]>=.5){etaAt=c*r.step;break;}
assert.ok(mapAt>0&&etaAt>0&&Math.abs(etaAt-mapAt)<=.1*mapAt,`map ${mapAt} s vs ETA ${etaAt} s`);
// At the report itself nothing is weighed: the summary equals the samples.
for(const [i,e] of r.eta.entries()){
  const xs=r.arrivals[i];
  assert.deepEqual([e[0],e[1],e[2]],[204,1024,1843].map(k=>Math.fround(xs[k])));
  for(let c=0;c<frames;c++){
    const o=c*5;
    assert.ok(e[o]<=e[o+1]&&e[o+1]<=e[o+2]&&e[o+3]<=e[o+4]&&e[o+4]<=1);
    if(c)assert.ok(e[o+1]>=e[o-4],"more silence never brings the median forward");
  }
}
// Without stations nothing is weighed (advance() applies no silence there).
const plain=B.predict({legs:[{to:8000,pace:.1}],stops:[{along:0},{along:4000}],fixes:[{t:0,a:500},{t:60000,a:1100}]});
assert.equal(plain.eta[1][(frames-1)*5+1],Math.fround(plain.arrivals[1][1024]));
console.log({mapAt,etaAt});
console.log("Harness passed");
