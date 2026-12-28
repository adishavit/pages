// The travel clock and the moving marker must agree on the same route.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const html = require("../../tools/pluribus-page.js")();
const dom = new JSDOM(html.slice(0, html.indexOf("// ---------- start ----------")) + "</script>", {
  url: "https://example.org/?line=484", runScripts: "dangerously"
});
const run = code => dom.window.eval(code);
try {
  run(`routeCum=[0,450];
    stops=[-1000,0,100,250,450].map(along=>({along,off:along/10}));   // first station 1 km back: 0-450 m lie past the terminal stretch run at timetable pace (v305)
    prof={C:100,n:5,pace:[0.1,0.2,0.1,0.1,0.1],conf:[1,0,0,1,1]};`);
  assert.equal(run("travelTime(0,100).t"),10);
  assert.equal(run("advance(0,20)"),100); // dwell at the first unmeasured cell
  assert.equal(run("travelTime(0,101).t"),30.2);
  for (const from of [0,12,70,71,100,167,220,251]) {
    for (let to=from+1; to<=450; to++) {
      const actual=run(`advance(${from},travelTime(${from},${to}).t)`);
      assert.ok(Math.abs(actual-to)<1e-8, `from ${from} to ${to}: got ${actual}`);
    }
  }
  assert.equal(run("advance(0,1000)"),450);
  assert.equal(run("travelTime(100,100).t"),0);
  assert.equal(run("runTime(0,200).probe"),true);
  assert.equal(run("runTime(0,201).probe"),false);
  run("prof=null");
  assert.equal(run("advance(12,30)"),12);
  assert.equal(run("travelTime(0,450).probe"),false);
  assert.ok(run("travelTime(12,450).t>0"));
  console.log("Harness passed");
} finally {
  dom.window.close();
}
