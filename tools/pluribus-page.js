// The Pluribus page as one HTML string, for the jsdom harnesses and tools that run the app's own code in Node
// (tests/pluribus, tools/snapshots, tools/replay). pluribus/index.html loads its CSS and scripts from separate
// files; jsdom doesn't fetch them, so they are inlined here, in place and in order, each script still a separate
// <script> as in the browser. A page without local files (e.g. an old single-file index.html) is returned unchanged.
const fs=require("node:fs"),path=require("node:path");
const DEFAULT=path.join(__dirname,"../pluribus/index.html");
function pluribusPage(file=DEFAULT){
  const dir=path.dirname(file), read=rel=>fs.readFileSync(path.join(dir,rel.split("?")[0]),"utf8");
  const local=src=>!/^([a-z]+:)?\/\//i.test(src);
  return fs.readFileSync(file,"utf8")
    .replace(/<link rel="stylesheet" href="([^"]+)">/g,(m,href)=>local(href)?"<style>\n"+read(href)+"</style>":m)
    .replace(/<script src="([^"]+)"><\/script>/g,(m,src)=>local(src)?"<script>\n"+read(src)+"</script>":m);
}
module.exports=pluribusPage;
