// Necessary replay checks only. A pass still requires independent days,
// paired live Classic observations and device timing before promotion.
const fs=require("node:fs");
const rows=fs.readFileSync(process.argv[2],"utf8").trim().split("\n").map(JSON.parse);
const models=new Map(rows.map(r=>[r.model,r]));
const refs=new Set(rows.map(r=>r.model.split("/")[0]));
let failed=false;
for(const ref of refs){
  const [p,g,t,b]=["particles","v265","traffic","persistence"].map(m=>models.get(ref+"/"+m));
  if(!p||!g||!t||!b)throw Error("Incomplete paired replay for "+ref);
  const problems=[];
  const calibrated=x=>Number.isFinite(x)&&x>=.75&&x<=.85;
  if(!(p.n>0&&[g,t,b].every(x=>x.n===p.n)))problems.push("unpaired samples");
  if(!(p.within>Math.max(.83,g.within,t.within)))problems.push("within 300 m");
  if(!(p.ahead<=Math.min(.06,g.ahead,t.ahead)))problems.push("ahead by over 300 m");
  if(!(p.passed<Math.min(g.passed,t.passed)))problems.push("false stop crossings");
  if(!calibrated(p.coverage))problems.push("position coverage");
  if(!p.unchanged||p.maxJump>300)problems.push("unchanged-evidence stability");
  if(!(p.eta.all.crps<Math.min(g.eta.all.crps,b.eta.all.crps)))problems.push("arrival CRPS");
  for(const h of ["5","15","30"]){
    const e=p.eta[h];
    if(!e||!calibrated(e.coverage))problems.push(h+" min coverage");
    if(!e||![g,t].every(x=>x.eta[h]?.n===e.n&&e.median<=x.eta[h].median&&e.p90<=x.eta[h].p90))
      problems.push(h+" min error");
  }
  if(problems.length)failed=true;
  console.log(ref,problems.length?"HOLD · "+problems.join(", "):"Replay checks passed · review shadow results");
}
process.exitCode=failed?1:0;
