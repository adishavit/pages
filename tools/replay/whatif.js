// "What if" replay for buses with no live data, using the app's own traffic model (pluribus/index.html in jsdom, as replay.js).
// Two situations, both scored against when the bus really passed each station (interpolated between two of its own reports
// <= 3 min apart, so only where it was seen):
//  pre:   a trip that has NOT left its first station. Prediction moments T = scheduled start - L, L = 0/10/20/30 min.
//         Stored per station: the trip's own GTFS time, start + the app's stop offset, and the app's travelTime(first stop ->
//         station) from the profile published by T (and a variant with the first TERM_M at the timetable's pace). Also the
//         trip's real departure (passing 300 m past the first stop).
//  quiet: the bus goes quiet. For fixes t0 along the trip (one every QSTEP min) and gaps G = 5/10/15 min, the profile is
//         rebuilt at T = t0+G from what was published by T, without this bus's reports after t0 (it is silent), and
//         travelTime(X -> station) is stored with the timetable at X and at the station.
// The methods (timetable + delay, traffic from the fix, traffic from now, plain timetable, shifts) are combined in score-whatif.py.
// Usage: NODE_USE_ENV_PROXY=1 DATA=<dir with raw/ and tt/> node whatif.js <line> <line_ref> <day> [<day> ...]
//   raw/<day>.jsonl.gz from fetchraw.py, tt/<ref>-<day>.json from ttfetch.py (a missing day borrows the nearest day's
//   timetable by time of day, flagged ttBorrowed). Writes <DATA>/whatif/<line>-<ref>.jsonl (appends).
//   Env: QSTEP (min between quiet fixes, default 4), MAXTRIPS (per day), ONLY=pre|quiet, TAG (output file suffix), OUTDIR.
const {JSDOM}=require("jsdom"), fs=require("fs"), zlib=require("zlib"), path=require("path"), crypto=require("crypto");
const [LINE,REF,...DAYS]=process.argv.slice(2);
const APP=process.env.APP||path.join(__dirname,"../../pluribus/index.html");
const LAG=60e3, MAXGAP=180e3, TERM_M=1000, LEADS=[0,10,20,30], GAPS=[5,10,15], QSTEP=+(process.env.QSTEP||4)*60e3, DEP_M=300;
const DATA=process.env.DATA||__dirname, CACHE=path.join(DATA,"cache"), OUTDIR=process.env.OUTDIR||path.join(DATA,"whatif"); fs.mkdirSync(CACHE,{recursive:true}); fs.mkdirSync(OUTDIR,{recursive:true});
const ONLY=process.env.ONLY||"";

let html=require("../pluribus-page.js")(APP);
const boot=html.lastIndexOf("// ---------- start ----------");
if(boot<0) throw Error("Replay startup marker missing");
html=html.slice(0,boot)+`render=()=>{};renderLineOpts=()=>{};drawStops=layoutRoute;
window.routeReady=(async()=>{
  if(!await loadLine()) throw Error("Replay timetable unavailable: "+LINE_FAIL);
  drawStops(); await loadRoad(); await loadStopZones();
})();window.routeReady.catch(()=>{});</script></body></html>`;
async function cachedFetch(u,o={}){
  if(/version\.json/.test(u)) return {ok:true,status:200,headers:{get:()=>null},json:async()=>({version:"lab"}),text:async()=>"{}"};
  if(/siri_vehicle_locations\/list\?(?!.*siri_rides__ids)/.test(u)||/workers\.dev\/\d+$/.test(u))
    return {ok:true,status:200,headers:{get:()=>null},json:async()=>[],text:async()=>"[]"};
  const key=crypto.createHash("sha1").update((o.method||"GET")+u+(o.body||"")).digest("hex"), f=path.join(CACHE,key);
  let body;
  if(fs.existsSync(f)) body=fs.readFileSync(f,"utf8");
  else { const r=await fetch(u,{method:o.method||"GET",body:o.body,headers:o.headers});
    body=await r.text(); if(!r.ok) return {ok:false,status:r.status,headers:{get:()=>null},json:async()=>JSON.parse(body),text:async()=>body};
    fs.writeFileSync(f,body); }
  return {ok:true,status:200,type:"cors",headers:{get:()=>null},json:async()=>JSON.parse(body),text:async()=>body};
}
const dom=new JSDOM(html,{url:`https://videocortex.io/pages/pluribus/?line=${LINE}&ref=${REF}`,runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ w.SVGSVGElement.prototype.createSVGRect=()=>({}); w.fetch=cachedFetch; w.console.log=()=>{}; }});
const w=dom.window, E=s=>w.eval(s);

function loadDay(day,keep){
  const p=path.join(DATA,"raw",day+".jsonl.gz"); if(!fs.existsSync(p)) return null;
  const buf=zlib.gunzipSync(fs.readFileSync(p)), out=[]; let i=0;
  while(i<buf.length){ let j=buf.indexOf(10,i); if(j<0) j=buf.length; if(j>i){ const r=JSON.parse(buf.toString("utf8",i,j)); if(keep(r)) out.push(r); } i=j+1; }
  return out;
}
// the trip's own timetable; a day Stride has none for borrows the nearest day's trips with the same time of day
function timetable(day){
  const f=d=>path.join(DATA,"tt",`${REF}-${d}.json`);
  if(fs.existsSync(f(day))) return {TT:JSON.parse(fs.readFileSync(f(day),"utf8")),borrowed:null};
  const have=fs.existsSync(path.join(DATA,"tt"))?fs.readdirSync(path.join(DATA,"tt")).filter(x=>x.startsWith(REF+"-")).map(x=>x.slice(REF.length+1,-5)):[];
  if(!have.length) return {TT:null,borrowed:null};
  const D=Date.parse(day), src=have.sort((a,b)=>Math.abs(Date.parse(a)-D)-Math.abs(Date.parse(b)-D))[0], sh=D-Date.parse(src);
  const T0=JSON.parse(fs.readFileSync(f(src),"utf8")), TT={};
  for(const[k,v]of Object.entries(T0)){ const o={}; for(const[c,t]of Object.entries(v)) o[c]=t+sh; TT[String(+k+sh)]=o; }
  return {TT,borrowed:src};
}

(async()=>{
  await w.routeReady;
  E("clearTimeout(timer); window.refresh=()=>{}; probeBusy=true; probeAt=Date.now()+1e10; vehicles.clear();");
  E(`(()=>{ const memo=new Map(), orig=snapHint;
    snapHint=function(lat,lon,prev,brg,strict){ const k=lat+","+lon+","+(prev==null?"-":Math.round(prev))+","+(brg==null?"-":Math.round(brg))+","+!!strict;
      let v=memo.get(k); if(!v){ v=orig(lat,lon,prev,brg,strict); if(memo.size>2e6) memo.clear(); memo.set(k,v); } return {...v}; }; })()`);
  const L=E("routeLen()"), B=JSON.parse(E("JSON.stringify(sections.map(s=>s.box))"));
  const inBox=(la,lo)=>B.some(([a,b,c,d])=>la>=a&&la<=b&&lo>=c&&lo<=d);
  const st=JSON.parse(E("JSON.stringify(stops.map(s=>({code:s.code,along:s.along,off:s.off||0})))"));
  const HIST=E("HISTORY_MIN")*60000;
  process.stderr.write(`${LINE} ref ${REF}: route ${Math.round(L)} m, ${st.length} stops, ${B.length} boxes\n`);
  const OUT=path.join(OUTDIR,`${LINE}-${REF}${process.env.TAG||""}.jsonl`); let buf=[];   // written trip by trip (the loop never yields to a stream)
  const out={write:s=>buf.push(s)}, flush=()=>{ if(buf.length) fs.appendFileSync(OUT,buf.join("")); buf=[]; };
  for(const day of DAYS){
    const raw=loadDay(day,r=>inBox(r[5],r[6]));
    if(!raw){ process.stderr.write(`${day}: no raw data\n`); continue; }
    const rows=raw.map((r,i)=>({recorded_at_time:new Date(r[0]).toISOString(),_t:r[0],_av:r[1]+LAG,lat:r[5],lon:r[6],bearing:r[7],siri_ride__vehicle_ref:r[2],
      distance_from_siri_ride_stop_meters:r[9],_line:r[3],_trip:r[4]}));
    rows.sort((a,b)=>a._av-b._av); rows.forEach((r,i)=>r.id=i);
    const {TT,borrowed}=timetable(day);
    if(!TT) process.stderr.write(`${day}: no timetable for ${REF}: GTFS columns left empty\n`);
    // the profile as the app would have it at T, from what was published by T; silent = [vehicle, t0]: its reports after t0 don't exist
    const profileAt=(T,silent)=>{
      let lo=0,hi=rows.length; while(lo<hi){const m=(lo+hi)>>1; if(rows[m]._av<=T) lo=m+1; else hi=m;}
      const win=E(`probeWindow(${T})`), probe=[], own=[];
      for(let i=lo-1;i>=0;i--){ const row=rows[i]; if(row._av<T-HIST) break;
        if(silent&&row.siri_ride__vehicle_ref===silent[0]&&row._t>silent[1]) continue;
        if(row._t>=win.from&&row._t<=Math.min(T,win.to)) probe.push(row);
        if(String(row._line)===String(REF)&&row._t>=T-HIST&&row._t<=T) own.push(row); }
      w.__own=own; w.__probe=probe;
      E(`probeRows=__probe; vehicles.clear(); newestMs=null; strideNewestMs=null; merge(__own); prof=null; buildProfile(${T});`);
    };
    // travel seconds from one point to several, on the current profile
    const travel=(from,tos)=>{ w.__q=tos; return JSON.parse(E(`JSON.stringify(__q.map(x=>{const r=travelTime(${from},x); return [Math.round(r.t),r.probe?1:0];}))`)); };
    const preCache=new Map();   // pre-departure moments share one profile per minute (nobody is silenced)
    const trips=new Map(); for(const r of rows){ if(String(r._line)!==String(REF)) continue; const k=r.siri_ride__vehicle_ref+"|"+r._trip;
      (trips.get(k)||trips.set(k,[]).get(k)).push(r); }
    const keys=[...trips.keys()].sort((a,b)=>+a.split("|")[1]-+b.split("|")[1]);
    const MAXT=+(process.env.MAXTRIPS||1e9), every=Math.max(1,Math.ceil(keys.length/MAXT));
    let nTrips=0,nPre=0,nQuiet=0;
    for(const [ki,k] of keys.entries()){ if(ki%every) continue;
      const fx=trips.get(k).slice().sort((a,b)=>a._t-b._t); if(fx.length<10) continue;
      w.__fx=fx; E("for(const r of __fx) r._a=snap(r.lat,r.lon).along");
      if(Math.max(...fx.map(r=>r._a))<0.5*L) continue;
      const pass=along=>{ for(let i=1;i<fx.length;i++){ const p=fx[i-1],q=fx[i];
        if(p._a<along&&q._a>=along&&q._t-p._t<=MAXGAP&&q._a-p._a<3000) return p._t+(along-p._a)/(q._a-p._a)*(q._t-p._t); } return null; };
      const truth=st.map((s,i)=>i===0?null:pass(s.along));
      if(!truth.some(x=>x!=null)) continue;
      const s0=fx[0]._trip, dep=pass(st[0].along+DEP_M), sched=TT&&TT[String(s0)]||null;
      const gtfs=st.map(s=>sched&&sched[s.code]!=null?sched[s.code]:null);
      const ttAt=a=>{ // the trip's scheduled time at a point (interpolated between its stations)
        let p=null; for(let i=0;i<st.length;i++){ if(gtfs[i]==null) continue; const q={a:st[i].along,t:gtfs[i]};
          if(q.a>=a) return p==null||q.a===p.a?q.t:p.t+(a-p.a)/(q.a-p.a)*(q.t-p.t); p=q; } return null; };
      nTrips++;
      const base={line:LINE,ref:REF,day,trip:k,s0,dep,ttBorrowed:borrowed};
      // ---- pre: not left yet ----
      if(ONLY!=="quiet") for(const Lm of LEADS){ const T=s0-Lm*60e3, key=Math.floor(T/60e3);
        let tr=preCache.get(key); if(!tr){ profileAt(T,null); const a1=st[0].along+TERM_M;
          // travelTerm: the first TERM_M out of the terminal at the timetable's pace (its probes are buses manoeuvring there), traffic after
          const plan=a=>E(`offAtAlong(${a})??0`)-E(`offAtAlong(${st[0].along})??0`), far=travel(a1,st.map(s=>Math.max(a1,s.along)));
          tr=travel(st[0].along,st.map(s=>s.along)).map((x,i)=>[...x,Math.round(st[i].along<=a1?plan(st[i].along):plan(a1)+far[i][0])]); preCache.set(key,tr); }
        st.forEach((s,i)=>{ if(i===0||truth[i]==null) return;
          out.write(JSON.stringify({...base,q:"pre",L:Lm,T,hour:(new Date(T).getUTCHours()+2)%24,k:i,code:s.code,to:Math.round(s.along),truth:Math.round(truth[i]),
            gtfs:gtfs[i],off:s0+s.off*1000,travel:tr[i][0],probe:tr[i][1],travelTerm:tr[i][2]})+"\n"); nPre++; }); }
      // ---- quiet: the bus stops reporting after t0 ----
      if(ONLY!=="pre"){ let last=-Infinity;
        for(const f of fx){ if(f._t-last<QSTEP) continue;
          const ahead=st.map((s,i)=>i).filter(i=>i>0&&truth[i]!=null&&st[i].along>f._a+100&&truth[i]>f._t); if(!ahead.length) continue;
          last=f._t;
          const atStart=f._a<st[0].along+DEP_M, sX=ttAt(f._a);
          for(const G of GAPS){ const T=f._t+G*60e3, live=ahead.filter(i=>truth[i]>T); if(!live.length) continue;
            profileAt(T,[f.siri_ride__vehicle_ref,f._t]);
            const tr=travel(f._a,live.map(i=>st[i].along));
            live.forEach((i,j)=>{ out.write(JSON.stringify({...base,q:"quiet",t0:f._t,X:Math.round(f._a),atStart,G,T,hour:(new Date(T).getUTCHours()+2)%24,
              k:i,code:st[i].code,to:Math.round(st[i].along),truth:Math.round(truth[i]),gtfs:gtfs[i],gtfsX:sX==null?null:Math.round(sX),off:s0+st[i].off*1000,
              offX:Math.round(s0+1000*E(`offAtAlong(${f._a})??0`)),travel:tr[j][0],probe:tr[j][1],passedInGap:ahead.length-live.length})+"\n"); nQuiet++; }); } } }
      flush(); process.stderr.write(`  ${day} ${k}: pre ${nPre}, quiet ${nQuiet}\n`);
    }
    process.stderr.write(`${day}: ${trips.size} trips seen, ${nTrips} scored; ${nPre} pre rows, ${nQuiet} quiet rows; timetable ${borrowed?"borrowed from "+borrowed:TT?"own":"none"}\n`);
  }
  flush(); process.exit(0);
})().catch(e=>{ console.error(e); process.exit(1); });
