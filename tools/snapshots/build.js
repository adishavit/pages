// Compile static JavaScript for Workers. The deployed module contains no DOM or dynamic evaluation.
const fs=require("node:fs"),path=require("node:path");
const app=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
const blocks=Array.from(app.matchAll(/^\/\/ @route-model\n([\s\S]*?)^\/\/ @end-route-model$/gm),m=>m[1]);
if(!blocks.length || blocks.some(block=>block.includes("// @route-model"))) throw Error("Invalid shared route declarations");
const template=fs.readFileSync(path.join(__dirname,"model.template.cjs"),"utf8");
// Label snapshots by the code that computes them, not by the app version: a
// release that only changes the page keeps the stored snapshots, so neither
// riders nor the deploy wait for a rebuild. Any model or Worker change relabels.
const sources=fs.readdirSync(__dirname).filter(f=>/\.(c?js|mjs)$/.test(f)&&!/^(build|verify)\.|\.test\.|\.generated\./.test(f)).sort();
const hash=require("node:crypto").createHash("sha256").update(blocks.join("\n"));
for(const f of sources)hash.update("\0"+f+"\0"+fs.readFileSync(path.join(__dirname,f),"utf8"));
const version=JSON.stringify("m"+hash.digest("hex").slice(0,10));
fs.writeFileSync(path.join(__dirname,"model.generated.cjs"),template.replace("// @insert-route-model",()=>"const VERSION="+version+";\n"+blocks.join("\n")).replace("MODEL_VERSION",()=>version));
