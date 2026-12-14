"use strict";
window.__appStarted=window.__appParts===11;   // the boot guard in index.html: every app file before this one started
// ---------- start ----------
setSheet(0);   // start minimal: most of the screen for the map
// the normal (Glance) height is measured from the content, which isn't there yet at start: re-fit as it arrives,
// until the user moves the panel
let sheetTouched=false; addEventListener("pointerdown",e=>{ if(e.target.closest&&e.target.closest("#grab,#hero")) sheetTouched=true; },true);
const refitSheet=()=>{ if(!sheetTouched&&sheetIdx===1) setSheet(1); };
if(document.fonts&&document.fonts.ready) document.fonts.ready.then(refitSheet);
// opened without a line (the home screen icon, a bookmark of the bare address): start on home, where your saved
// lines and stops and the stops near you are; the default line still loads behind it
if(!qs.get("line")) openPicker(true,true);
(async()=>{
  if(REF===19094){useBuiltin();drawStops();renderTitle();render();refresh();}   // known line: draw at once, start polling
  bootFromSnapshot();
  if(await loadLine()) loadTwins(); setUrl(); drawStops(); render(); requestAnimationFrame(refitSheet);
  if(!okCount&&!inFlight) refresh();
  await loadRoad(); refitSheet(); setTimeout(refitSheet,1500);   // the quick road at once (cache / relay); the snapshot brings the traced one
  if(restoreSavedProf()) render();   // last congestion picture, until fresh data arrives
  if(!rides.length&&!stops.length&&!LINE_FAIL){$("heroTxt").textContent=`Line ${LINE} not found today. Tap the line name at the top to pick another.`;}
  checkVersion();
})();
