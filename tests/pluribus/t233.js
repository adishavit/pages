// v233: the version beside the panel handle; amber "old → new" when a newer one is published; tap reloads it
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), {JSDOM}=require("jsdom");
let html=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
html=html.slice(0,html.indexOf("// ---------- start ----------"))+"</script>";
const dom=new JSDOM(html,{url:"https://example.org/?line=484",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){ try{w.localStorage.setItem("mapstyle3","osmL");}catch(_){} }});
const w=dom.window, run=c=>w.eval(c);
(async()=>{ try{
  const tag=w.document.getElementById("vtag");
  assert.ok(tag && tag.closest("#grab"),"version tag not in the panel handle");
  assert.equal(tag.textContent,run("VERSION"));
  assert.ok(!tag.classList.contains("new"));
  run(`fetch=async()=>({ok:true,json:async()=>({version:"v999"})})`);
  await run("checkVersion()");
  assert.equal(tag.textContent,run("VERSION")+" → v999");
  assert.ok(tag.classList.contains("new"));
  assert.equal(tag.dataset.v,"v999");
  console.log("Harness passed");
}catch(e){ console.error(e); process.exitCode=1; } finally { w.close(); } })();
