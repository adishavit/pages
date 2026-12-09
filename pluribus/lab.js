"use strict";
const $=id=>document.getElementById(id),put=(id,x)=>$(id).textContent=x;
const time=t=>new Date(t).toLocaleTimeString("en-GB",{timeZone:"Asia/Jerusalem",hour:"2-digit",minute:"2-digit"});
const pct=x=>Math.round(100*x)+"%",metres=x=>Math.round(x)+" m";
const colors={held:"#ad4f04",moving:"#3544cb",dwelling:"#008675",waiting:"#7841a3"};
const names={held:"Held or creeping",moving:"Moving",dwelling:"At a stop",waiting:"Awaiting departure"};
function canvas(el){
  const w=el.clientWidth,h=el.clientHeight,k=devicePixelRatio||1;
  if(el.width!==Math.round(w*k)||el.height!==Math.round(h*k)){el.width=w*k;el.height=h*k;}
  const c=el.getContext("2d");c.setTransform(k,0,0,k,0,0);c.clearRect(0,0,w,h);return c;
}
function dot(c,x,y,r,color,outline){
  c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=color;c.fill();
  if(outline){c.lineWidth=2;c.strokeStyle=outline;c.stroke();}
}
function line(c,points,color,width){
  c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
  c.strokeStyle=color;c.lineCap="round";c.lineWidth=width;c.stroke();
}
function dots(ts,at){
  const c=canvas($("dots")),w=$("dots").clientWidth,counts=new Map();
  const sample=Array.from({length:50},(_,i)=>ts[6*i+3]);
  const end=Math.max(300,Math.ceil(sample.at(-1)/60)*60);
  for(const t of sample){const i=Math.round(30*t/end);counts.set(i,1+(counts.get(i)||0));}
  const dy=Math.min(7,38/Math.max(...counts.values()));
  for(const [i,n] of counts)for(let j=0;j<n;j++)dot(c,8+(w-16)*i/30,41-j*dy,Math.min(3.2,dy*.45),"#394ab8");
  c.fillStyle="#52607a";c.font="12px system-ui";
  for(const [u,align] of [[0,"left"],[.5,"center"],[1,"right"]]){
    c.textAlign=align;c.fillText(time(at+1000*u*end),w*u,60);
  }
}
async function start(){
  const live=location.hash==="#current";
  const requested=new URLSearchParams(location.search).get("case");
  const example=["departure","overshoot"].includes(requested)?requested:"jam";
  $("case").hidden=live;$("case").value=example;
  $("case").onchange=()=>location.href="./lab.html?case="+$("case").value;
  const d=live?JSON.parse(sessionStorage.getItem("trackingLab")):await fetch("./"+example+".json?v=v266").then(r=>r.json());
  if(!d?.fixes?.length)throw Error("No reports in this snapshot. Open the lab again from a bus.");
  const map=L.map("map",{zoomControl:false,zoomAnimation:false});
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap",maxZoom:19}).addTo(map);
  L.polyline(d.road,{color:"white",weight:7}).addTo(map);
  L.polyline(d.road,{color:"#465571",weight:3}).addTo(map);
  const cum=[0];
  for(let i=1;i<d.road.length;i++)cum.push(cum.at(-1)+map.distance(d.road[i-1],d.road[i]));
  const end=cum.at(-1);
  function point(a){
    let i=1,h=cum.length-1;
    while(i<h){const m=(i+h)>>1;if(cum[m]<a)i=m+1;else h=m;}
    const f=Math.max(0,Math.min(1,(a-cum[i-1])/(cum[i]-cum[i-1]||1)));
    return d.road[i-1].map((x,j)=>x+(d.road[i][j]-x)*f);
  }
  const xy=a=>{const p=map.latLngToContainerPoint(point(a));return [p.x,p.y];};
  for(const [i,s] of d.stops.entries()){
    const label=document.createElement("span");label.textContent=s.name||s.code;
    L.circleMarker(point(s.along),{radius:6,weight:2,color:"#1966bb",fillColor:"white",fillOpacity:1}).addTo(map).bindTooltip(label);
    $("target").add(new Option(s.name||s.code,i));
  }
  const cloud=document.createElement("canvas");cloud.className="cloud";$("map").append(cloud);
  const ticks=[...new Set(d.fixes.map(f=>f.available??f.t))].sort((a,b)=>a-b);
  const first=ticks[0],last=Math.max(d.at,ticks.at(-1));
  Object.assign($("seek"),{min:first,max:last,step:1000,value:live?last:example==="jam"?d.start+28*60000:example==="overshoot"?d.start+17*60000:d.at});
  put("label",d.label);
  put("note",(live?"Frozen snapshot. Earlier receipt times are unknown.":example==="jam"?"Fixed 17:21 traffic profile. Estimated file times.":"Recorded GPS with timetable speeds. Estimated file times.")+
    " Ring = last route match. Dark dot = median. Shading = 50% and 90% regions. "+(live?"":"Cross = later GPS interpolation."));
  const worker=new Worker("./lab-worker.js?v=v266");
  let offMarker=null,placed=false,id=0,busy=false,pending=null,r=null,old=null,frame=0,started=0,follow=true,chosen=d.target!=null;
  if(chosen)$("target").value=d.target;
  map.on("dragstart zoomstart",()=>{follow=false;});
  function draw(now=performance.now()){
    if(!r)return;
    const c=canvas(cloud),s=canvas($("strip")),w=$("strip").clientWidth;
    const u=old?Math.min(1,Math.max(0,(now-started)/360)):1;
    const f=u*u*(3-2*u),mix=(a,b)=>a+(b-a)*f;
    const center=old?mix(old.median,r.median):r.median;
    const span=Math.min(end,Math.max(1200,...r.bands[1].flat().map(a=>2.4*Math.abs(a-r.median))));
    const left=Math.max(0,Math.min(end-span,center-span/2)),x=a=>10+(w-20)*(a-left)/span;
    line(s,[[10,24],[w-10,24]],"#c7cfdc",3);
    function bands(b,opacity){
      c.globalAlpha=s.globalAlpha=opacity;
      for(const k of [1,0])for(const [a,z] of b.bands[k]){
        const path=[a,...cum.filter(v=>v>a&&v<z),z];
        const color=k?"#4cb5ee88":"#7060e5aa";
        line(c,path.map(xy),color,k?29:18);line(s,[[x(a),24],[x(z),24]],color,k?24:15);
      }
      c.globalAlpha=s.globalAlpha=1;
    }
    if(old&&u<1)bands(old,1-f);bands(r,f);
    for(const st of d.stops)dot(s,x(st.along),24,4,"white","#1966bb");
    r.points.forEach((p,i)=>{
      const a=old?mix(old.points[i].a,p.a):p.a,color=colors[p.mode]+"88";
      const [px,py]=xy(a),j=(i*37%19)-9;
      dot(c,px+j*.75,py+j*.55,2.4,color);dot(s,x(a),24+j*.75,1.8,color);
    });
    for(const [ctx,loc] of [[c,xy],[s,a=>[x(a),24]]]){
      dot(ctx,...loc(r.last.a),8,"#ffffffbb","#101933");
      dot(ctx,...loc(center),6,"#151f3a","white");
      if(r.truth!=null){
        const [a,b]=loc(r.truth);
        for(const sign of [-1,1])line(ctx,[[a-6,b-6*sign],[a+6,b+6*sign]],"#008765",3);
      }
    }
  }
  function animate(now){draw(now);if(now-started<370)frame=requestAnimationFrame(animate);}
  function detail(){
    if(!r)return;
    const i=+$("target").value,leaves=i===0&&r.modes.waiting>.5,ts=leaves?r.departures:r.arrivals[i],at=r.at;
    const eta=t=>time(at+1000*t),m=Math.round(ts[150]/60),reached=ts.filter(t=>!t).length/ts.length;
    put("eta",leaves?"Leaves in "+m+" min":reached>=.5?"Likely reached":m?m+" min":"Due");
    put("range","80% · "+eta(ts[30])+"–"+eta(ts[270]));
    const mode=Object.keys(r.modes).sort((a,b)=>r.modes[b]-r.modes[a])[0];
    put("reason",names[mode]+" · "+pct(r.modes[mode])+" of trajectories"+(reached>.01?" · "+pct(reached)+" reached":""));
    const delta=old&&r.at>old.at?(at+ts[150]*1000-old.at-old.arrivals[i][150]*1000)/60000:0;
    put("change",Math.abs(delta)>=5?(delta>0?"Later":"Earlier")+" by "+Math.round(Math.abs(delta))+" min · "+
      (old.t===r.t?"more time since the same report":"new GPS at "+time(r.t))+
      (r.updates.at(-1).reset?" · estimate restarted":""):"");
    dots(ts,at);
    put("comparison",r.modes.waiting>.5?"Waiting at the origin or driving in. The forecast starts at the first stop.":"v265 estimates "+eta(r.grid.eta[i])+" · "+metres(Math.abs(r.grid.a-r.median))+" "+(r.grid.a>=r.median?"ahead of":"behind")+" the particle median.");
    const f=r.last,v=r.updates.at(-1);
    put("signals",[
      "Last GPS   "+(f.lat?.toFixed(5)??"?")+", "+(f.lon?.toFixed(5)??"?")+" · "+metres(f.a)+" along route",
      "Feed distance   "+(f.o==null?"unknown":metres(f.o))+" · stop "+(f.code??"unknown")+" · speed "+(f.v??"unknown"),
      "Likelihood coefficients (relative strengths)",
      Object.entries(v.weights).map(([k,x])=>k+" "+x.toFixed(2)).join(" · "),
      "Effective sample size   "+v.ess.toFixed(0)+" before resampling",
      "Restarts   "+r.resets+(v.reset?" · restarted on this report":""),
      "Densest 60 m bin near "+metres(r.peak)+" · median "+metres(r.median),
      ...Object.entries(names).map(([k,name])=>name+"   "+pct(r.modes[k]||0))
    ].join("\n"));
  }
  function pump(){if(!busy&&pending){busy=true;worker.postMessage(pending);pending=null;}}
  function change(){
    const at=+$("seek").value;put("time",time(at));
    $("prev").disabled=at<=first;$("next").disabled=at>=last;
    pending={id:++id,input:{...d,road:undefined,at}};pump();
  }
  worker.onerror=()=>put("error","The tracking worker could not load.");
  worker.onmessage=({data})=>{
    busy=false;pump();if(data.id!==id)return;
    offMarker?.remove();offMarker=null;put("error",data.error||"");
    if(data.error||data.r.offRoute){
      if(data.r?.offRoute){
        put("error","Off route. Last report shown without a forecast.");
        const f=d.fixes.filter(f=>(f.available??f.t)<=+$("seek").value).at(-1);
        if(f&&Number.isFinite(f.lat)&&Number.isFinite(f.lon)){
          const here=[f.lat,f.lon];
          if(!placed){map.setView(here,15);placed=true;}else map.panTo(here);
          offMarker=L.circleMarker(here,{color:"#7b480c",radius:8}).addTo(map);
        }
      }
      r=old=null;canvas(cloud);canvas($("strip"));canvas($("dots"));
      for(const k of ["eta","range","reason","change","signals","comparison","age","clock"])put(k,"");
      return;
    }
    old=r;r=data.r;
    const next=d.fixes.findIndex(x=>x.t>=r.at);
    if(!live&&next>0&&!(r.modes.waiting>.5)){const a=d.fixes[next-1],b=d.fixes[next];if(b.t-a.t<150000)r.truth=a.a+(b.a-a.a)*(r.at-a.t)/(b.t-a.t);}
    if(!chosen)$("target").selectedIndex=Math.max(0,d.stops.findIndex(s=>s.along>r.last.a));
    put("age","GPS "+Math.round((r.at-r.t)/1000)+" s old");put("clock",live?"Snapshot · Israel time":"Replay · Israel time");
    if(r.modes.waiting>.5&&r.last.origin>160){
      offMarker=L.circleMarker([r.last.lat,r.last.lon],{color:"#7841a3",radius:7}).addTo(map);
      put("age","GPS "+metres(r.last.origin)+" from origin · "+Math.round((r.at-r.t)/1000)+" s old");
    }
    if(!placed){
      if(offMarker)map.fitBounds([point(0),offMarker.getLatLng()],{padding:[28,28],maxZoom:16});
      else map.setView(point(r.median),16);
      placed=true;
    }
    else if(follow&&!map.getBounds().pad(-.24).contains(point(r.median)))map.panTo(point(r.median),{animate:true,duration:.45});
    detail();cancelAnimationFrame(frame);started=performance.now();
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)old=null;
    frame=requestAnimationFrame(animate);
  };
  for(const [k,name] of Object.entries(names)){
    const b=document.createElement("b");b.style.setProperty("--c",colors[k]);b.textContent=name;$("key").append(b);
  }
  map.on("move resize",()=>draw());window.addEventListener("resize",()=>{draw();detail();});
  $("target").onchange=()=>{chosen=true;detail();};
  $("seek").oninput=change;
  $("prev").onclick=()=>{$("seek").value=ticks.filter(t=>t<+$("seek").value-500).at(-1)??first;change();};
  $("next").onclick=()=>{$("seek").value=ticks.find(t=>t>+$("seek").value+500)??last;change();};
  change();
  const url="https://pluribus-snapshots.adishavit.workers.dev/shadow/v1/"+d.ref;
  fetch(url).then(x=>x.json()).then(days=>put("scores",days.map(s=>[
    s.day+" · "+s.samples+" sampled trips or updates",
    s.positions?"Mean position error · Classic "+metres(s.classicMetres/s.positions)+" · particles "+metres(s.particleMetres/s.positions)+" ("+s.positions+" matched)":"Waiting for later positions",
    s.arrivals?"Mean ETA error · Classic "+Math.round(s.classicSeconds/s.arrivals)+" s · particles "+Math.round(s.particleSeconds/s.arrivals)+" s · coverage "+pct(s.arrivalInside/s.arrivals)+" ("+s.arrivals+" matched)":"Waiting for stop crossings"
  ].join("\n")).join("\n\n")||"No paired results yet.")).catch(()=>put("scores","No live scores available."));
}
start().catch(e=>put("error",e.message));
