"use strict"
const fs=require("node:fs"),path=require("node:path")
const Draft=require("./web/draft")
const latest=JSON.parse(fs.readFileSync(path.join(__dirname,"ranked-local/history.json"),"utf8"))
const model=require("./site").view(latest,{})
const args=process.argv.slice(2)
const first=args.includes("--first")
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,"")
const name=args.filter(s=>!s.startsWith("--")).join(" ")
const maps=Draft.match(name)
if(!maps.length){console.error("Unknown map. Try a name or initials.");process.exitCode=1}
for(const m of maps){
  const names=Object.keys(m.stats)
  const parse=key=>args.find(s=>s.startsWith("--"+key+"="))?.split("=")[1]?.split(",").map(norm)||[]
  const blocked=new Set(names.filter(n=>parse("out").includes(norm(n))))
  const locked=names.find(n=>parse("ban").includes(norm(n)))
  const {ban,bans,picks,mapSets}=Draft.evaluate(m,model,first,blocked,locked)
  const label=p=>p?.name||"—"
  console.log(m.name+"  |  "+(locked?"BANNED":"BAN")+" "+label(ban)+"  ·  PLAY "+label(picks[0])+"  ·  BACKUP "+label(picks[1]))
  if(maps.length===1){
    if(bans.length)console.log("Other bans · "+bans.map(label).join(" · "))
    if(picks.length>2)console.log("More picks · "+picks.slice(2,4).map(label).join(" · "))
    console.log(m.cue)
    console.log(mapSets.length+" decided set"+(mapSets.length===1?"":"s")+" on this map. All-rank figures checked Dec 21, 2026.")
    for(const p of [ban,...picks.slice(0,4),...bans].filter(Boolean))console.log(p.name,p.wr+"% wins,",p.pr+"% picked,",p.n+" public sets,",p.exact+" personal sets")
    console.log("https://draftlookout.com/maps/"+m.slug+"/")
  }
}
