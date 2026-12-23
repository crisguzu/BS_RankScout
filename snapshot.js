"use strict"
// Offline files only contain the same redacted data as the private dashboard.
const fs=require("node:fs"),path=require("node:path"),{view}=require("./site")
const read=name=>fs.readFileSync(path.join(__dirname,name),"utf8")
const dir=path.join(__dirname,"ranked-local")
function atomic(file,text,durable=false){
  const tmp=file+"."+process.pid+".tmp"
  fs.writeFileSync(tmp,text,{mode:0o600,flush:durable})
  fs.renameSync(tmp,file)
}
function snapshot(saved,root=dir){
  const model=view(saved,{active:false,phase:"offline",message:"Saved copy · Open the live site for automatic updates."})
  const wire=JSON.stringify(model).replaceAll("<","\\u003c")
  const html=read("web/index.html")
    .replaceAll('"/brand/','"../web/brand/')
    .replace('<link rel="stylesheet" href="/style.css">',()=>'<style>'+read("web/style.css")+'</style>')
    .replace(/<script defer src="\/(maps|catalog|art|evidence|lineup|loadouts|board|draft|app)\.js"><\/script>/g,"")
    .replace("</body>",()=>'<script>window.savedReview='+wire+';\n'+["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"].map(file=>read("web/"+file+".js")).join(";\n")+'</script></body>')
  atomic(path.join(root,"Review.html"),html)
  atomic(path.join(root,"Draft.html"),html.replace("window.savedReview=", "window.startDraft=true;window.savedReview=").replace("RankScout · Brawl Stars","Draft now · RankScout"))
  const gemFort='<!doctype html><meta charset="utf-8"><title>Gem Fort · RankScout</title><link rel="icon" href="../web/brand/scout-icon-64.png"><meta http-equiv="refresh" content="0;url=Draft.html#draft/gem-fort"><a href="Draft.html#draft/gem-fort">Open Gem Fort in RankScout</a>'
  atomic(path.join(root,"GemFort.html"),gemFort)
}
if(require.main===module)snapshot(JSON.parse(read("ranked-local/history.json")))
module.exports={snapshot,atomic}
