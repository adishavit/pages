// Compile static JavaScript for Workers. The deployed module contains no DOM or dynamic evaluation.
const fs=require("node:fs"),path=require("node:path");
const app=fs.readFileSync(path.join(__dirname,"../../pluribus/index.html"),"utf8");
const blocks=Array.from(app.matchAll(/^\/\/ @route-model\n([\s\S]*?)^\/\/ @end-route-model$/gm),m=>m[1]);
if(!blocks.length || blocks.some(block=>block.includes("// @route-model"))) throw Error("Invalid shared route declarations");
const version=app.match(/const VERSION=("[^"]+");/)[1];
const template=fs.readFileSync(path.join(__dirname,"model.template.cjs"),"utf8");
fs.writeFileSync(path.join(__dirname,"model.generated.cjs"),template.replace("// @insert-route-model",()=>"const VERSION="+version+";\n"+blocks.join("\n")).replace("MODEL_VERSION",()=>version));
