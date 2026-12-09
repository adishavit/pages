const {infer}=require("../../../pluribus/particles");
const fits=require("../../../pluribus/motion.json");
const inputs=["jam","departure","overshoot"].map(name=>require("../../../pluribus/"+name+".json"));
const times=[];
for(let i=0;i<11;i++){
  const start=performance.now();
  for(let j=0;j<30;j++){
    const d=inputs[j%3];
    infer({...d,at:d.at+j*1000},fits[d.ref]);
  }
  if(i)times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
console.log("30 complete forecasts, median ms",times[5].toFixed(1),"worst",times.at(-1).toFixed(1));
