// A route can use both decks in either order. Match each visit by direction
// and location, even when the traffic colours and route order are reversed.
const assert=require("node:assert/strict"),fs=require("node:fs"),{JSDOM}=require("jsdom");
const html=fs.readFileSync(__dirname+"/../../pluribus/index.html","utf8").split("// ---------- start ----------")[0]+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=62",runScripts:"dangerously",pretendToBeVisual:true});
const run=s=>dom.window.eval(s);
try{
  // Golda Meir interchange, sampled route and OpenFreeMap z14 geometry.
  run(`
    window.ll=([x,y])=>[31.8022-y/111000,35.2052+x/94600];
    window.feature=(pts,props)=>({properties:props,geometry:{type:"LineString",coordinates:pts.map(p=>ll(p).reverse())}});
    window.deck=feature([[-21,72],[-22,-40]],{class:"motorway",brunnel:"bridge",layer:1});
    window.street=feature([[-73,-37],[-16,19]],{class:"primary"});
    window.ramp=feature([[-3,8],[-47,-35]],{class:"primary"});
    window.pts=[[-73,-37],[-16,19],[-3,52],[-37,107],[-80,160],[-32,139],[-21,72],[-21,16],[-22,-40],[40,-85],[100,-10],[37,22],[-3,8],[-47,-35]].map(ll);
    window.orders=()=>routeCrossings(routePts,routeCum).map(c=>crossingOrder(c,[street,deck,ramp])).filter(Boolean);
    setRoute(pts);
  `);
  assert.equal(run("orders().length"),2);
  assert(run("orders().some(c=>c.lower<c.upper)&&orders().some(c=>c.lower>c.upper)"));
  assert(run("setRoute([...pts].reverse());orders().length===2"));
  assert(run("deck.properties={class:'motorway'};orders().length===0"));
  assert(run("deck.properties.brunnel='tunnel';orders().length===2"));
  assert(run("routeCrossings(routePts,routeCum).every(c=>!crossingOrder(c,[deck]))"));
  assert(run("routeCrossings(routePts,routeCum).every(c=>!crossingOrder(c,[deck,street,ramp,{...deck,properties:{class:'motorway'}}]))"));
  assert.equal(run("JSON.stringify(visibleSpans(0,100,[[15,25],[20,30],[50,60]]))"),"[[0,15],[30,50],[60,100]]");
  run("window.loop=[[0,0,0],[50,10,50],[100,0,100],[50,-10,50]]");
  assert(run("contourPath(loop,[]).endsWith('Z')"));
  assert(run("!contourPath(loop,[[35,65]]).includes('Z')"));
  assert.equal(run("contourPath(loop,[[35,65]]).split('M').length"),3);
  assert.equal(run("contourPath(loop,[[-1,101]])"),"");
  console.log("Harness passed");
}finally{dom.window.close();}
