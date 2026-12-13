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
console.log("Harness passed");
