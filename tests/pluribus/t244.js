const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
const leaflet=fs.readFileSync(require.resolve("leaflet/dist/leaflet.js"),"utf8");
const html=require("../../tools/pluribus-page.js")()
  .replace(/<script src="https:\/\/unpkg\.com\/leaflet@[^>]*><\/script>/,()=>`<script>${leaflet}</script>`)
  .split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19095",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){
    w.localStorage.setItem("mapstyle3","osmL");
    w.SVGSVGElement.prototype.createSVGRect=()=>({});
  }});
const run=code=>dom.window.eval(code);
(async()=>{try{
  run(`road=[[32,34],[32,34.011]];
    setRoute(road);
    stops=[{name:"First",along:0},{name:"Last",along:routeLen()}];
    prof={C:100,n:6,pace:[.12,.12,.5,.1,.1,.06],plan:Array(6).fill(.048),conf:Array(6).fill(1),nv:[6,6,2,6,6,6],mt:[]};
    probeState="ok"; probeAt=Date.now();`);
  assert.equal(run("cellLevel(0)"),1,"40% of baseline is slow");
  assert.equal(run("cellLevel(5)"),0,"80% or more of baseline is green");
  assert.equal(run("cellLevel(2,true)"),null,"two buses do not confirm a jam");
  assert.equal(run("cellLevel(2)"),2,"a measured cell seen by two buses is still drawn, as the ETA uses it");
  assert.ok(run("cellSparse(2)")&&!run("cellSparse(1)"),"and drawn paler");
  assert.equal(run("trafficHotspots().length"),1,"a short gap does not split a jam into two badges");
  assert.ok(Math.abs(run("trafficHotspots()[0].delay.seconds")-24.8)<.001,"a gap contributes no delay");
  assert.ok(Math.abs(run("trafficDelay(350,450).seconds")-5.2)<.001,"count only the part still ahead of the bus and before its target");

  run(`window.clock=Date.UTC(2026,11,2,12);
    window.freeFlowKey="freeflow1:"+trafficRoadKey();
    for(let d=3;d>=1;d--){
      const observed=clock-d*FLOW_DAY;
      const sample={n:6,pace:[.06,.12,.12,.12,.12,.12],conf:Array(6).fill(1),nv:[6,6,2,6,6,6],mt:Array(6).fill(observed)};
      freeFlowPaces(sample,observed);
    }
    flowHistory=null;
    prof.mt=Array(6).fill(clock);
    prof.freeFlow=freeFlowPaces(prof,clock);`);
  assert.equal(run("prof.freeFlow[0]"),.06,"a baseline survives reloading and uses completed days");
  assert.equal(run("prof.freeFlow[2]"),0,"low-support cells never train a baseline");
  assert.equal(run("cellLevel(1)"),0,"ordinary running pace on a slow road stays green");
  assert.equal(run("trafficProfileData().freeFlow[0]"),.06,"the same baseline is sent with the shared profile");
  assert.ok(run("load(freeFlowKey)"),"only aggregate daily paces are persisted");

  run(`prof.pace[0]=prof.pace[1]=.6; renderTraffic(); renderHot();`);
  assert.match(run('$("traffic").textContent'),/\+2 min/);
  assert.match(run('$("traffic").textContent'),/bus free flow/);
  assert.equal(run("document.querySelectorAll('.hot').length"),0,"small delays do not get a map badge");
  run(`prof.pace[0]=prof.pace[1]=1.56; renderHot();`);
  assert.equal(run("document.querySelectorAll('.hot').length"),0,"an estimate below five minutes cannot round its way onto the map");
  run(`prof.pace[0]=prof.pace[1]=1.7; renderHot();`);
  assert.match(run("document.querySelector('.hot').textContent"),/\+5 min/);
  assert.match(run("hotLayer.getLayers().find(layer=>layer.getPopup()).getPopup().getContent()"),/5 min estimated traffic delay/);

  run(`{
    const rect=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
    const frame=map.getContainer();
    const toPoint=map.latLngToContainerPoint, getFrame=frame.getBoundingClientRect, getZoom=map.getZoom;
    map.getZoom=()=>14;
    const getSheet=$('sheet').getBoundingClientRect;
    const bus=document.createElement('div'); bus.className='bm'; frame.appendChild(bus);
    bus.getBoundingClientRect=()=>rect(134,80,166,120);
    frame.getBoundingClientRect=()=>rect(0,0,320,400);
    $('sheet').getBoundingClientRect=()=>rect(0,240,320,400);
    const label=delayBadges[0].marker.getElement().firstElementChild;
    Object.defineProperties(label,{offsetWidth:{value:70},offsetHeight:{value:24}});
    map.latLngToContainerPoint=()=>L.point(150,100);
    const anchor=delayBadges[0].marker.getLatLng();
    layoutMapLabels();
    window.movedForBus=Boolean(delayBadges[0].position?.dx||delayBadges[0].position?.dy);
    window.fixedOffsetTip=label.dataset.tip==='bottom'&&label.style.getPropertyValue('--dy')==='-42px'&&delayBadges[0].marker.getLatLng().equals(anchor);
    bus.getBoundingClientRect=()=>rect(0,0,320,240);
    layoutMapLabels();
    window.hiddenForBus=delayBadges[0].marker.getElement().style.visibility==='hidden';
    bus.remove(); layoutMapLabels();
    window.restoredWithoutBus=delayBadges[0].marker.getElement().style.visibility===''&&label.dataset.tip===''&&label.style.getPropertyValue('--dy')==='0px';
    map.latLngToContainerPoint=toPoint; frame.getBoundingClientRect=getFrame; map.getZoom=getZoom;
    $('sheet').getBoundingClientRect=getSheet;
  }`);
  assert.equal(run("movedForBus && fixedOffsetTip"),true,"slide the bubble away and point the tip toward the anchored route");
  assert.equal(run("hiddenForBus && restoredWithoutBus"),true,"restore a clear badge to the route without a tip");

  run(`{
    const station=(x,y)=>({gap:11,rect:{left:x-9,right:x+9,top:y-9,bottom:y+9},
      label:{offsetWidth:65,offsetHeight:13,dataset:{}}});
    const first=station(110,60), close=station(110,62), isolated=station(130,120);
    const occupied=[{left:124,right:165,top:46,bottom:74}];
    const bounds={left:0,right:280,top:0,bottom:180};
    placeStopLabels([first,close,isolated],bounds,occupied);
    window.stopLabelSides=[first.label.dataset.side,close.label.dataset.side,isolated.label.dataset.side];
    placeStopLabels([first],bounds,[]);
    window.stopLabelKeepsLeft=first.label.dataset.side==="left";
    placeStopLabels([first],bounds,[{left:48,right:92,top:52,bottom:68}]);
    window.stopLabelCanFlip=first.label.dataset.side==="right";
    const nearby=[station(110,116),station(110,130)];
    placeStopLabels(nearby,bounds,[]);
    window.nearbySides=nearby.map(mark=>mark.label.dataset.side);
  }`);
  assert.deepEqual([...run("stopLabelSides")],["left",undefined,"right"],
    "move a name clear of a bus, omit a blocked neighbor, and show the isolated station independently of the strip");
  assert.equal(run("stopLabelKeepsLeft"),true,"keep the visible label on the left when both sides fit");
  assert.equal(run("stopLabelCanFlip"),true,"move to the right if the left becomes blocked");
  assert.deepEqual([...run("nearbySides")],["right","right"],"one pixel is enough clearance between adjacent labels");

  run(`window.realZoom=map.getZoom;
    window.overview=()=>map.getPane('warnPane').classList.contains('delay-overview');
    window.originalBadge=delayBadges[0].marker.getElement();
    map.getZoom=()=>11.75; layoutMapLabels();`);
  assert.equal(run("overview()"),true,"overview zoom hides the delay badges");
  run(`map.getZoom=()=>12; layoutMapLabels(); map.fire('zoomstart');
    map.getZoom=()=>13; layoutMapLabels();`);
  assert.equal(run("overview()"),false,"zooming between detail levels leaves the badge visible");
  run("map.fire('zoomend')");
  await Promise.resolve();
  assert.equal(run("!overview() && originalBadge===delayBadges[0].marker.getElement()"),true,"zoom retains the same badge element");
  run("map.fire('zoomstart'); map.getZoom=()=>11.75; layoutMapLabels();");
  assert.equal(run("overview()"),false,"keep the previous visibility while a pinch can still reverse");
  run("map.fire('zoomend')");
  await Promise.resolve();
  assert.equal(run("overview()"),true,"settling below the cutoff hides the pane before the next frame");
  run("map.fire('zoomstart'); map.getZoom=()=>12; map.fire('zoomend');");
  await Promise.resolve();
  assert.equal(run("overview()"),false,"settling at the cutoff reveals the pane before the next frame");
  run("map.getZoom=realZoom");

  run(`{
    const previous=prof;
    const pace=[.2,.2,.4,.2,1.9,.8,.2,.2];
    prof={C:100,n:pace.length,pace,plan:pace.map(()=>.1),conf:pace.map(()=>1),nv:pace.map(()=>6)};
    renderHot();
    prof=previous;
  }`);
  assert.equal(run("delayBadges[0].a0"),400,"skip the weaker red patch");
  assert.equal(run("delayBadges[0].a1"),600,"try positions in the strongest red stretch first");
  assert.equal(run("Math.round(delayBadges[0].center)"),478,"pull the preferred position toward the slowest cells");

  run(`road=[[32.001,34],[32.001,34.011]]; setRoute(road);`);
  assert.equal(run("freeFlowPaces(prof,clock)[0]"),0,"a changed path cannot reuse the old cells' baselines");

  dom.window.traceShape="__c`|@_gez_A?ozD?ozD?owH";
  run(`window.matched=roadTraceAttributes({shape:traceShape,edges:[
      {begin_shape_index:0,end_shape_index:1,road_class:"motorway",use:"road",speed:96,speed_limit:110},
      {begin_shape_index:1,end_shape_index:2,road_class:"motorway",use:"ramp",speed:55,speed_limit:70},
      {begin_shape_index:2,end_shape_index:3,road_class:"primary",use:"road",speed:60,speed_limit:60}
    ]});
    const stations=[{lat:32,lon:34.0002},{lat:32,lon:34.0108}];
    const merged=mergeRoadTrace(matched,matched.points,stations);
    setTracedRoad(merged.points,merged.paces); setRoute(road);
    prof.mapFlow=mapReferencePaces(Math.ceil(routeLen()/100),100);
    prof.freeFlow=null;
    prof.pace[0]=.12; prof.plan[0]=.12;`);
  assert.ok(Math.abs(run("trafficReferencePace(prof,0)")-3.6/96)<1e-8,"the first road cell uses Valhalla's modeled speed");
  assert.equal(run("prof.mapFlow[3]"),0,"the motorway ramp cannot borrow a mainline speed");
  assert.equal(run("prof.mapFlow[7]"),0,"city streets still use the bus timetable until GPS history is available");
  assert.equal(run("cellLevel(0)"),2);
  assert.equal(run("delayBaseline(trafficDelay(0,100))"),"mapped road speed");
  run("prof.freeFlow=[.1];");
  assert.equal(run("cellLevel(0)"),0,"observed bus free flow takes priority over the map");
  assert.equal(run("trafficProfileData().mapFlow[0]"),run("prof.mapFlow[0]"));

  run(`setRoute([[32,34],[32,34.03]]);
    stops=[{name:"First",along:0},{name:"Last",along:routeLen()}];
    const pace=[1.2,1.2,1.2,.1,.1,1.6,1.6,1.6,.1,.1,1.8,1.8,1.8];
    prof={C:100,n:pace.length,pace,plan:pace.map(()=>.1),conf:pace.map(()=>1),nv:pace.map(()=>6)};
    renderHot();`);
  assert.equal(run("document.querySelectorAll('.hot').length"),2,"only the two largest qualifying delays get badges");
  assert.equal(run("[...document.querySelectorAll('.hot')].map(n=>n.textContent).join(',')"),"+9 min,+8 min");
  console.log("Harness passed");
}finally{dom.window.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
