// v283: one search box for lines and stops (js/search.js).
// Lines: instant suggestions and "no such line" from tt/lines.json; one block per line (operator + number) with a
// button per direction and other versions folded away; the line closest to the user first.
// Stops: tt/stops.json by name (no quote marks, final letters, abbreviations, a typo), city, or the sign's code; the two
// sides of a street as one place; opening it lists the lines that board there with the next departures; a tap opens
// that line with that stop as the boarding stop.
const assert=require("node:assert/strict"),{JSDOM}=require("jsdom");
let html=require("../../tools/pluribus-page.js")();
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484&ref=19094",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c), $=id=>w.document.getElementById(id);
const tick=ms=>new Promise(r=>setTimeout(r,ms||30));
(async()=>{ try{
  run(`
    window.d0=todayIL();
    const R=(ref,mkt,dir,alt,agency,ln,stops,n)=>({route:{line_ref:ref,route_short_name:"1",route_long_name:ln,route_mkt:mkt,route_direction:dir,route_alternative:alt,agency_name:agency},
      stops:stops.map((s,i)=>[i+1,s[0],s[1],s[2],s[3],s[4],i*120,0,0]),tables:[Array.from({length:n},(_,k)=>[k*1800,1800,1000+k])],days:{[d0]:0}});
    const jlm=[["100","הדסה עין כרם","ירושלים",31.765,35.15],["101","נווה יעקב","ירושלים",31.84,35.24]];
    const hfa=[["200","חוף הכרמל","חיפה",32.79,34.96],["201","טכניון","חיפה",32.776,35.02]];
    window.FILES={
      "lines.json":{lines:["1","10","12","18","100","480"]},
      "l/1.json":{line:"1",first:d0,last:d0,routes:[
        R(2001,"20001","1","#","אגד","חוף הכרמל-חיפה<->טכניון-חיפה-1#",hfa,30),
        R(2002,"20001","2","#","אגד","טכניון-חיפה<->חוף הכרמל-חיפה-2#",[...hfa].reverse(),30),
        R(1001,"10001","1","0","כפיר","הדסה עין כרם-ירושלים<->נווה יעקב-ירושלים-1",jlm,40),
        R(1002,"10001","2","0","כפיר","נווה יעקב-ירושלים<->הדסה עין כרם-ירושלים-2",[...jlm].reverse(),40),
        R(1003,"10001","1","4","כפיר","גבעת המבתר-ירושלים<->נווה יעקב-ירושלים-1",jlm,3)]},
      "l/480.json":{line:"480",first:d0,last:d0,routes:[R(4801,"30480","1","#","אגד","תחנה-ירושלים<->מרכז-תל אביב יפו-1#",[["21472","קניון עזריאלי/דרך מנחם בגין","תל אביב יפו",32.0746,34.7906],["300","ת. מרכזית ירושלים","ירושלים",31.789,35.203]],50)]},
      "l/7.json":{line:"7",first:d0,last:d0,routes:[R(7001,"10007","1","#","אגד","שזר-ירושלים<->הר הרצל-ירושלים-1#",[["301","שדרות שזר","ירושלים",31.7892,35.2034],["400","הר הרצל","ירושלים",31.77,35.18]],96)]},
      "net.json":{first:d0,routes:[[[0,5],[0,2]],[[1,2],[0,5]],[[3,-1],[0,4]],[[0,2],[0,5]],[[6,7],[0,10]]]},
      "stops.json":{first:d0,agencies:["אגד","כפיר"],cities:["תל אביב יפו","ירושלים"],
        routes:[[4801,"480",0,"ת. מרכזית ירושלים","ירושלים",0],[4802,"480",0,"מרכז","תל אביב יפו",0],[1001,"1",1,"נווה יעקב","ירושלים",0],[5001,"18",0,"רידינג","תל אביב יפו",0],[7001,"7",0,"הר הרצל","ירושלים",0]],
        stops:[["21472","קניון עזריאלי/דרך מנחם בגין",0,3207460,3479060,[0,3]],["21480","קניון עזריאלי/דרך מנחם בגין",0,3207480,3479080,[1]],
               ["20001","ת. רכבת תל אביב- סבידור/רציפים A",0,3208316,3479609,[3]],["100","הדסה עין כרם",1,3176500,3515000,[2]],
               ["22222","עזריאלי מודיעין",1,3190000,3501000,[]],["300","ת. מרכזית ירושלים",1,3178900,3520300,[-1]],
               ["301","שדרות שזר",1,3178920,3520340,[4]],["400","הר הרצל",1,3177000,3518000,[-5]]]}};
    window.asked=[]; window.switched=null;
    window.fetch=async url=>{ const k=String(url).replace(TT_BASE,""); asked.push(k); const v=FILES[k]; return {ok:!!v,status:v?200:404,json:async()=>JSON.parse(JSON.stringify(v))}; };
    getPages=async(label,url)=>{ const t=await fromTimetable(url); if(t) return t; asked.push("stride:"+label); return []; };
    switchTo=(ref,line,stop,to)=>{ switched={ref:String(ref),line,stop,to}; };
    ME={lat:31.77,lon:35.2};   // in Jerusalem
    openPicker(true);`);
  await tick(50);
  // 0. compact for a small phone: the box is the panel's first row, closed by Cancel beside it (no title row, no Find
  // button), and it has the focus as the panel opens, so the keyboard comes up in the same tap
  { const d=w.document, f=$("lineForm");
    assert.equal(d.activeElement,$("lineIn"),"the search box has the focus");
    assert.equal($("pick").firstElementChild,f,"the box is the first row");
    assert.equal($("pickX").parentElement,f,"close sits beside the box");
    assert.ok(![...f.querySelectorAll("button")].some(b=>/find/i.test(b.textContent)),"no Find button");
    assert.ok(!d.querySelector("#pick .hd"),"no title row"); }
  // 1. suggestions while typing a number, from the line list (no Stride)
  await run(`runSearch("1")`);
  assert.deepEqual([...w.document.querySelectorAll("#sugg .sug")].map(b=>b.textContent),["10","12","18","100"],"line numbers that start with 1");
  assert.ok(!run("asked").some(a=>a.startsWith("stride")),"no Stride call: "+run("JSON.stringify(asked)"));
  // 2. one row per line, Jerusalem's first (the user is there): both directions share it, a swap button between them,
  // the short version folded away
  const blocks=[...w.document.querySelectorAll("#lineOpts .lg")];
  assert.equal(blocks.length,2,"two lines numbered 1");
  assert.match(blocks[0].textContent,/כפיר/,"the closest line first: "+blocks[0].textContent);
  assert.match(blocks[0].textContent,/km|\d m\b/,"distance shown when location is on");
  const lrows=()=>[...blocks[0].querySelectorAll(":scope > .lrow")];
  assert.equal(lrows().length,2,"both directions in one block"); assert.equal(lrows().filter(r=>!r.hidden).length,1,"one shown at a time");
  assert.match(lrows()[0].textContent,/40 trips today/,"main version = most trips");
  assert.match(blocks[0].querySelector("details.more summary").textContent,/1 other version/);
  assert.ok(!/dir \d|alt/.test(w.document.getElementById("lineOpts").textContent),"no dir/alt codes");
  const shown=()=>lrows().find(r=>!r.hidden).dataset.ref;
  const first=shown(); blocks[0].querySelector(".swap").click(); const other=shown();
  assert.notEqual(first,other,"swap shows the other direction"); assert.deepEqual([first,other].sort(),["1001","1002"]);
  lrows().find(r=>!r.hidden).click(); assert.equal(run("JSON.stringify(switched)"),JSON.stringify({ref:other,line:"1"}),"tap opens the direction shown");
  // the direction shown first is the one with more of its route ahead: at Hadassah (first stop of 1001) that is 1001
  run(`ME={lat:31.765,lon:35.15}`); await run(`runSearch("1")`);
  assert.equal(w.document.querySelector("#lineOpts .lg .lrow:not([hidden])").dataset.ref,"1001");
  run(`ME={lat:31.84,lon:35.24}`); await run(`runSearch("1")`);
  assert.equal(w.document.querySelector("#lineOpts .lg .lrow:not([hidden])").dataset.ref,"1002","at Neve Yaakov, the way back");
  run(`ME={lat:31.77,lon:35.2}`);
  // 3. an unknown number: answered at once
  run("asked.length=0"); await run(`runSearch("9999")`);
  assert.equal($("searchMsg").textContent,"No line 9999 in the timetable");
  assert.ok(!run("asked").some(a=>a.startsWith("stride")),"no Stride wait");
  // 4. stop by name: both sides of the street as one place; the closest-matching words first
  await run(`runSearch("עזריאלי")`);
  let places=[...w.document.querySelectorAll("#stopOpts .sg")];
  assert.equal(places.length,2,"Azrieli mall (both sides) and the Modiin stop");
  assert.match(places[0].textContent,/קניון עזריאלי/);
  assert.match(places[0].textContent,/21472, 21480/,"both codes in one place");
  assert.deepEqual([...places[0].querySelectorAll(".lnum")].map(x=>x.textContent),["18","480"],"its line numbers");
  // 5. typo, final letters, missing quote marks, the abbreviation ת.
  for(const q of ["עזראלי","קניון עזריאלים","תחנת רכבת סבידור","סבידור תל אביב"]){
    await run(`runSearch(${JSON.stringify(q)})`);
    assert.ok(w.document.querySelectorAll("#stopOpts .sg").length>0,"found for "+q);
  }
  await run(`runSearch("תחנת רכבת סבידור")`);
  assert.match($("stopOpts").textContent,/סבידור/);
  await run(`runSearch("קניון זזזזזז")`);
  assert.equal(w.document.querySelectorAll("#stopOpts .sg").length,0,"every word must match");
  assert.match($("searchMsg").textContent,/Nothing found/);
  // 5b. the words first: "הר הרצל" finds Mount Herzl before Herzliya's busy station, which only starts with both words
  run(`window.HX=prepStops({first:d0,cities:["הרצליה","ירושלים"],routes:Array.from({length:600},(_,k)=>[k,"1",0,"x","",0]),
    stops:[["17034","הרצליה",0,3216000,3481000,Array.from({length:600},(_,k)=>-k-1)],["547","שדרות הרצל/הר הרצל",1,3177000,3518000,[0,1,2]]]})`);
  assert.equal(run(`findStops(HX,"הר הרצל",[32.16,34.81])[0].name`),"שדרות הרצל/הר הרצל","whole words beat a busy partial match, even far away");
  // 5c. two versions of a line from the same stop to the same place are one row, with both versions' departures
  assert.equal(run(`(()=>{ const keep=SEARCH_STOPS; SEARCH_STOPS=prepStops({first:d0,cities:["ירושלים"],routes:[[1,"28",0,"עין כרם","ירושלים",0],[2,"28",0,"עין כרם","ירושלים",0],[3,"33",0,"גילה","ירושלים",0]],
    stops:[["547","שדרות הרצל/הר הרצל",0,3177000,3518000,[0,1,2]]]}); const d=document.createElement("div"); d.innerHTML=stopLinesHtml({stops:SEARCH_STOPS.stops});
    SEARCH_STOPS=keep; return [...d.querySelectorAll(".dopt")].map(b=>b.dataset.line+":"+b.querySelector(".nx").dataset.nx).join(" "); })()`),"28:1,2|547 33:3|547");
  // 5d. the other direction of a line at that stop shares its row, behind a swap button
  assert.equal(run(`(()=>{ const keep=SEARCH_STOPS; SEARCH_STOPS=prepStops({first:d0,cities:["ירושלים"],routes:[[1,"28",0,"עין כרם","ירושלים",0],[2,"28",0,"גבעת שאול","ירושלים",0]],
    stops:[["547","שדרות הרצל/הר הרצל",0,3177000,3518000,[0]],["1222","שדרות הרצל/הר הרצל",0,3177010,3518010,[1]]]});
    const d=document.createElement("div"); d.innerHTML=stopLinesHtml({stops:SEARCH_STOPS.stops}); SEARCH_STOPS=keep;
    const l=d.querySelectorAll(".l1"), r=[...l[0].querySelectorAll(".lrow")];
    window.SLD=d; return [l.length,r.length,r.filter(b=>b.hidden).length,!!l[0].querySelector(".swap")].join(); })()`),"1,2,1,true","one row, two directions, one shown, a swap");
  // no class on these rows is one the map's other parts pin in place (v287 used "sl", the line diagram's segment)
  { const css=require("node:fs").readFileSync(__dirname+"/../../pluribus/css/pluribus.css","utf8").replace(/\/\*[^]*?\*\//g,""), pinned=new Set();
    for(const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if(/position:\s*(absolute|fixed)/.test(m[2]))
      for(const sel of m[1].split(",")){ const x=sel.trim().match(/^\.([\w-]+)$/); if(x) pinned.add(x[1]); }
    const used=new Set([...w.SLD.querySelectorAll("[class]")].concat(w.SLD).flatMap(e=>[...(e.classList||[])]));
    assert.deepEqual([...used].filter(c=>pinned.has(c)),[],"stop rows use no class the stylesheet positions absolutely"); }
  // 5e. the words as a phrase come first: Mount Herzl before Herzl Blvd at Mount Shomron
  run(`window.HY=prepStops({first:d0,cities:["אשדוד","ירושלים"],routes:[[1,"1",0,"x","",0]],
    stops:[["19370","שדרות הרצל/הר שומרון",0,3180000,3465000,[0]],["6185","הר הרצל",1,3177000,3518000,[0]]]})`);
  assert.equal(run(`findStops(HY,"הר הרצל",[31.8,34.65])[0].name`),"הר הרצל");
  // 6. the sign's code: the stop opens with its lines; the next departures fill in; a tap boards there
  await run(`runSearch("21472")`);
  const box=w.document.querySelector("#stopOpts .sgl");
  assert.equal(box.hidden,false,"a single code match opens at once");
  const rows=[...box.querySelectorAll(".dopt")];
  assert.deepEqual(rows.map(r=>r.dataset.line),["18","480"],"lines by number");
  assert.match(rows[1].textContent,/ירושלים/,"where it goes");
  await tick(80);
  assert.match(rows[1].querySelector(".nx").textContent,/^(\d\d:\d\d(, \d\d:\d\d)?|no more today)$/,"next departures or 'no more today': "+rows[1].textContent);
  rows[1].click(); assert.equal(run("JSON.stringify(switched)"),JSON.stringify({ref:"4801",line:"480",stop:"21472"}),"opens line 480 boarding at 21472");
  // 7. trips to a stop: from the user's location, direct lines from stops within a walk, by arrival time
  run(`ME={lat:32.0750,lon:34.7910}`);   // by Azrieli mall
  await run(`runSearch("מרכזית ירושלים")`);
  const pl=w.document.querySelector("#stopOpts .sgh"); pl.click();
  assert.match(pl.nextElementSibling.textContent,/no line|No line boards/i,"nothing boards at a last stop");
  pl.nextElementSibling.querySelector(".go").click(); await tick(80);
  const trips=[...pl.nextElementSibling.querySelectorAll(".trips .dopt")];
  assert.equal(trips.length,1,"line 480 from Azrieli: "+pl.nextElementSibling.textContent);
  assert.match(trips[0].textContent,/arrive \d\d:\d\d.*walk \d+ min to .*leaves \d\d:\d\d · 2 min ride/,trips[0].textContent);
  trips[0].click();
  assert.equal(run("JSON.stringify(switched)"),JSON.stringify({ref:"4801",line:"480",stop:"21472",to:"300"}),"opens 480 from Azrieli to the central station");
  // with one change: 480 to the central station, a short walk, then 7 to Mount Herzl (no line goes there directly)
  await run(`runSearch("הר הרצל")`);
  const pl3=w.document.querySelector("#stopOpts .sgh"); pl3.click(); pl3.nextElementSibling.querySelector(".go").click(); await tick(80);
  const ch=[...pl3.nextElementSibling.querySelectorAll(".trips .dopt")];
  assert.equal(ch.length,1,"one trip with a change: "+pl3.nextElementSibling.textContent);
  assert.match(ch[0].textContent,/480 → 7 arrive \d\d:\d\d.*leaves \d\d:\d\d · change at .*מרכזית ירושלים \(1 min walk to .*שזר\) to 7 at \d\d:\d\d/,ch[0].textContent);
  ch[0].click();
  assert.equal(run("JSON.stringify(switched)"),JSON.stringify({ref:"4801",line:"480",stop:"21472",to:"300"}),"opens the first ride, to where you change");
  // standing next to it: just walk
  run(`ME={lat:31.7891,lon:35.2031}`); await run(`runSearch("מרכזית ירושלים")`);
  const pl2=w.document.querySelector("#stopOpts .sgh"); pl2.click(); pl2.nextElementSibling.querySelector(".go").click(); await tick(50);
  assert.match(pl2.nextElementSibling.textContent,/about a 1 min walk/);
  // 8. empty box = home: this line's directions, the stops near you (the nearest open with its next buses), recent lines
  await run(`runSearch("")`); await tick(50);
  assert.equal($("sugg").innerHTML,""); assert.equal($("savedOpts").innerHTML,"","nothing saved yet");
  { const so=$("stopOpts"), hs=[...so.querySelectorAll(".sgh")];
    assert.equal(so.querySelector("h3").textContent,"Near you");
    assert.equal(hs[0].querySelector("bdi").textContent,"שדרות שזר","nearest first");
    assert.ok(hs.length>=1&&hs.every(h=>h.querySelector(".dist")),"with distances");
    assert.ok(!hs.some(h=>/הר הרצל/.test(h.textContent)),"a stop where nothing boards is left out");
    assert.equal(hs[0].getAttribute("aria-expanded"),"true","the nearest is open");
    await tick(50); assert.match(hs[0].nextElementSibling.querySelector(".nx").textContent,/\d\d:\d\d|no more today/,"with its next departures");
    assert.equal(run("nearPlaces(SEARCH_STOPS,[31.77,35.2]).length")<=4,true); }
  // 9. save a stop: its button in the open stop; it moves to "Saved" (with its next buses) and out of "Near you"
  { const sv=$("stopOpts").querySelector(".svs"); assert.equal(sv.textContent,"☆ Save"); sv.click();
    assert.equal(sv.getAttribute("aria-pressed"),"true"); assert.equal(sv.textContent,"★ Saved");
    assert.deepEqual(JSON.parse(w.localStorage.getItem("savedStops")).map(x=>x.codes),[["301"]]);
    await run(`runSearch("")`); await tick(80);
    const sd=$("savedOpts"); assert.equal(sd.querySelector("h3").textContent,"Saved");
    assert.match(sd.querySelector(".sgh").textContent,/★שדרות שזר/);
    assert.match(sd.querySelector(".nxs").textContent,/^Next: 7 at \d\d:\d\d$|^No more buses today$/,sd.querySelector(".nxs").textContent);
    assert.ok(![...$("stopOpts").querySelectorAll(".sgh")].some(h=>/שדרות שזר/.test(h.textContent)),"not twice");
    // opening it from Saved works like any stop, and the button there removes it
    const h=sd.querySelector(".sgh"); h.click(); const un=h.nextElementSibling.querySelector(".svs");
    assert.equal(un.textContent,"★ Saved"); un.click(); assert.equal(w.localStorage.getItem("savedStops"),"[]"); }
  // 10. save a line: a star on the line on the map (the direction shown); Saved lists it from your stop, a tap opens it
  run(`REF=1001; LINE="1"; MY_STOP="100"; title={num:"1",from:"הדסה עין כרם",to:"נווה יעקב"}; routeOpts=pickOpts=null;`);
  await run(`(async()=>{ const f=await ttFile("1"); routeOpts=f.routes.map(r=>r.route); })()`);
  await run(`runSearch("")`); await tick(80);
  { const st=$("lineOpts").querySelector(".star"); assert.ok(st,"a star on the current line"); assert.equal(st.getAttribute("aria-pressed"),"false");
    assert.ok(st.parentElement.querySelector(".lrow.cur:not([hidden])"),"on its row");
    st.click(); assert.equal(st.textContent,"★");
    assert.deepEqual(JSON.parse(w.localStorage.getItem("savedLines")),[{ref:"1001",line:"1",stop:"100",from:"הדסה עין כרם",to:"נווה יעקב"}]);
    st.parentElement.querySelector(".swap").click(); assert.equal(st.textContent,"☆","the other direction isn't saved");
    st.parentElement.querySelector(".swap").click(); assert.equal(st.textContent,"★");
    await run(`runSearch("")`); await tick(80);
    assert.ok(!$("savedOpts").querySelector(".sv"),"the line on the map isn't listed twice");
    run(`REF=1002`); await run(`runSearch("")`); await tick(80);
    const row=$("savedOpts").querySelector(".sv"); assert.ok(row,"the saved line");
    assert.match(row.textContent,/^1הדסה עין כרם ← נווה יעקב★ הדסה עין כרם · (\d\d:\d\d(, )?)+$|no more today$/,row.textContent);
    row.click(); assert.equal(run("JSON.stringify(switched)"),JSON.stringify({ref:"1001",line:"1",stop:"100"}),"opens it from your stop"); }
  // 11. no location yet: a button asks for it; a fix fills "Near you"; a small move doesn't redraw it, a big one does
  run(`ME=null; meStart=()=>{ window.meAsked=true; }; window.isSecureContext=true; if(!navigator.geolocation) Object.defineProperty(navigator,"geolocation",{value:{},configurable:true});`); await run(`runSearch("")`); await tick(50);
  { const b=$("stopOpts").querySelector(".nearOn"); assert.ok(b,"Show stops near me"); b.click(); assert.equal(run("window.meAsked"),true);
    run(`ME={lat:31.789,lon:35.203}; nearUpdate()`); await tick(80);
    assert.equal($("stopOpts").querySelector("h3").textContent,"Near you");
    const first=$("stopOpts").querySelector(".sgh bdi"); first.dataset.mark="x";
    run(`ME={lat:31.7891,lon:35.2031}; nearUpdate()`); await tick(50);
    assert.equal($("stopOpts").querySelector(".sgh bdi").dataset.mark,"x","a few metres: unchanged");
    run(`ME={lat:32.0746,lon:34.7906}; nearUpdate()`); await tick(80);
    assert.match($("stopOpts").querySelector(".sgh bdi").textContent,/עזריאלי/,"moved to Tel Aviv: redrawn");
    run(`ME={lat:30,lon:35}; nearUpdate()`); await tick(80);
    assert.match($("stopOpts").textContent,/No bus stop within 1 km/); }
  // 12. typing hides home; clearing brings it back
  await run(`runSearch("480")`); assert.equal($("savedOpts").innerHTML,"");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
