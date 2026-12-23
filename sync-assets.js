"use strict"
// Refresh public reference data independently of the private Supercell collector.
const fs=require("node:fs"),path=require("node:path")
const {setTimeout:pause}=require("node:timers/promises")
const ranked=require("./web/maps")
const web=path.join(__dirname,"web"),dir=path.join(web,"art")
const norm=s=>s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"")
const png=Buffer.from("89504e470d0a1a0a","hex")
const valid=b=>b.length>50&&b.length<3000000&&b.subarray(0,8).equals(png)&&
  b.readUInt32BE(16)<=4096&&b.readUInt32BE(20)<=4096&&b.subarray(-8,-4).toString()==="IEND"
// The small borderless symbols used by older caches omit the in-game frame.
// Buzz Lightyear's three modes are standalone images, including a narrow saber.
const validBadge=(b,id)=>valid(b)&&((id>=23000866&&id<=23000868)||
  (b.readUInt32BE(16)>=180&&b.readUInt32BE(20)>=180))
async function download(url){
  for(let attempt=1;attempt<=3;attempt++){
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:"error"})
      if(!response.ok){
        await response.body?.cancel()
        if(response.status===404)return null
        throw Error("HTTP "+response.status)
      }
      return Buffer.from(await response.arrayBuffer())
    }catch(e){
      if(attempt===3)throw e
      await pause(500*attempt)
    }
  }
}
async function list(resource){
  const bytes=await download("https://api.brawlapi.com/v1/"+resource)
  if(!bytes)throw Error("Missing catalog "+resource)
  const items=JSON.parse(bytes).list
  if(!Array.isArray(items)||!items.length)throw Error("Invalid catalog "+resource)
  return items
}
async function gameTable(name){
  const bytes=await download("https://api.brawlapi.com/v2/raw/csv_logic/"+name)
  const rows=Object.values(bytes&&JSON.parse(bytes).data||{})
  if(!rows.length||name==="cards"&&!rows.some(c=>c.MetaType===6))throw Error("Missing catalog "+name)
  return rows
}
function build(brawlers,maps,modes,cards=[],ranks=[]){
  const out={brawlers:{},modes:{},maps:{},gears:{},ranks:[]},jobs=new Map()
  for(const {id,Name:name,MinELO:min} of ranks.slice().sort((a,b)=>a.MinELO-b.MinELO)){
    if(!Number.isSafeInteger(id)||!/^58\d{6}$/.test(id)||jobs.has(id)||!Number.isSafeInteger(min)||
      (out.ranks.length?min<=out.ranks.at(-1).min:min!==0)||!name)throw Error("Invalid rank "+id)
    const entry={id,name,min}
    out.ranks.push(entry)
    jobs.set(id,{entry,url:"https://raw.githubusercontent.com/Brawlify/CDN/master/ranked/tiered/"+id+".png",
      fallback:"https://cdn.brawlify.com/ranked/tiered/"+id+".png"})
  }
  // IDs from https://api.brawlapi.com/v2/raw/csv_logic/gear_boosts
  for(const [name,id] of Object.entries({speed:62000000,health:62000001,damage:62000002,vision:62000003,
    shield:62000004,reloadspeed:62000005,petpower:62000014,gadgetcooldown:62000017})){
    const entry=out.gears[name]={id}
    jobs.set(id,{entry,url:"https://brawlify.com/images/gears/"+id+".png"})
  }
  function enqueue(item,folder,url,entry){
    const expected="https://cdn.brawlify.com/"+folder+"/"+item.id+".png"
    if(!Number.isSafeInteger(item.id)||!/^\d{8}$/.test(item.id)||url!==expected)throw Error("Unexpected asset for "+item.id)
    if(jobs.has(item.id))throw Error("Duplicate id "+item.id)
    const site=folder.endsWith("/borderless")?"https://brawlify.com/images/"+folder.split("/")[0]+"/"+item.id+".png":null
    // Current Brawlify badges track reworked abilities even when old CDN art
    // still uses the same numeric ID. Keep the API URL check above.
    const badge=folder==="star-powers/borderless"||folder==="gadgets/borderless"
    jobs.set(item.id,badge?{entry,url:site,check:validBadge}:{entry,url,fallback:site})
  }
  // Newer than the static API snapshot. IDs and roles from brawlify.com/brawlers/{id}.
  for(const [id,name,role,rarity,base,stars,gadgets] of [
    [16000111,"Thunder Frogs","Artillery","Legendary",23001496,["Leech Landing","Swamp Stomps"],["Double Jumpers","Soothing Shock"]],
    [16000112,"Rey","Marksman","Mythic",23001505,["Clock Management","En Passant"],["Queen's Gambit","Rey Lopez"]],
    [16000113,"Ruby","Damage Dealer","Mythic",23001513,["Lucky Number","Double or Nothing"],["Shuffle and Cut","Stack the Deck"]]
  ])if(!brawlers.some(b=>b.id===id||norm(b.name)===norm(name))){
    const pairs=(names,folder,offset)=>names.map((name,i)=>({name,id:base+offset+i,
      imageUrl:"https://cdn.brawlify.com/"+folder+"/borderless/"+(base+offset+i)+".png"}))
    brawlers.push({id,name,class:{name:role},rarity:{name:rarity},imageUrl2:"https://cdn.brawlify.com/brawlers/borderless/"+id+".png",
      starPowers:pairs(stars,"star-powers",0),gadgets:pairs(gadgets,"gadgets",2)})
  }
  for(const m of ranked){
    const mode=modes.find(x=>norm(x.name)===norm(m.mode))
    if(!mode)throw Error("Mode unavailable "+m.mode)
    if(!out.modes[m.mode]){
      const entry=out.modes[m.mode]={id:mode.id}
      enqueue(mode,"game-modes/regular",mode.imageUrl,entry)
    }
    // Multiple seasonal copies can share a name. Prefer the original enabled map in this mode.
    const map=maps.filter(x=>!x.disabled&&x.gameMode?.id===mode.id&&norm(x.name)===norm(m.name))
      .sort((a,b)=>a.id-b.id)[0]
    if(!map)throw Error("Map unavailable "+m.name)
    const entry=out.maps[m.slug]={id:map.id}
    enqueue(map,"maps/regular",map.imageUrl,entry)
  }
  // The cards table relates an upgrade to its brawler by Target. The three
  // newest additions use Supercell IDs until the public table catches up.
  const targets=new Map(cards.map(c=>[c.id,c.Target]))
  const charges=new Map(cards.filter(c=>c.MetaType===6&&!c.Disabled&&c.Target).map(c=>[c.Target,c.id]))
  const recent={16000109:23001527,16000110:23001528,16000111:23001500}
  for(const b of brawlers){
    const entry=out.brawlers[norm(b.name)]={id:b.id,name:b.name,role:b.class?.name,rarity:b.rarity?.name,abilities:{}}
    enqueue(b,"brawlers/borderless",b.imageUrl2,entry)
    const id=charges.get(targets.get(b.starPowers?.[0]?.id))??recent[b.id]
    if(id!=null){
      if(!Number.isSafeInteger(id)||!/^23\d{6}$/.test(id)||jobs.has(id))throw Error("Invalid Hypercharge for "+b.id)
      entry.hyper={id}
      jobs.set(id,{entry:entry.hyper,url:"https://brawlify.com/images/hypercharges/"+id+".png",check:validBadge})
    }
  }
  // Renamed upgrades retain their numeric IDs in Brawlify's current listings.
  const aliases={23000277:"North Wind Wall",23000324:"Cold Snap",23000400:"Avalanche",23000528:"Jester's Privilege",
    23000529:"Prankster's Surprise",23000544:"Gobstopper",23000765:"Sticky Toppings",23000767:"Secret Formula"}
  for(const b of brawlers)for(const [key,folder] of [["gadgets","gadgets"],["starPowers","star-powers"]]){
    for(const a of b[key]||[]){
      const entry=out.brawlers[norm(b.name)].abilities[norm(a.name)]={id:a.id}
      if(aliases[a.id])out.brawlers[norm(b.name)].abilities[norm(aliases[a.id])]=entry
      enqueue(a,folder+"/borderless",a.imageUrl,entry)
    }
  }
  return {out,jobs}
}
function write(file,bytes){
  fs.writeFileSync(file+"."+process.pid+".tmp",bytes,{flag:"wx"})
  fs.renameSync(file+"."+process.pid+".tmp",file)
}
async function main(){
  const {out,jobs}=build(...await Promise.all([list("brawlers"),list("maps"),list("gamemodes"),gameTable("cards"),gameTable("ranked_ranks")]))
  fs.mkdirSync(dir,{recursive:true})
  const queue=[...jobs],failed=[]
  let n=0
  async function worker(){
    while(queue.length){
      const [id,{entry,url,fallback,check=valid}]=queue.shift(),file=path.join(dir,id+".png")
      if(fs.existsSync(file)&&check(fs.readFileSync(file),id)&&!process.argv.includes("--refresh"))continue
      try{
        let bytes=await download(url)
        if((!bytes||!check(bytes,id))&&fallback)bytes=await download(fallback)
        if(!bytes||!check(bytes,id))throw Error("No valid PNG")
        write(file,bytes)
        n++
        if(n%100===0)console.log(n+" images downloaded")
      }catch(e){
        if(!fs.existsSync(file)||!check(fs.readFileSync(file),id)){entry.missing=true;failed.push(id)}
        console.error(id,e.cause?.code||e.message)
      }
      await pause(100)
    }
  }
  await Promise.all(Array.from({length:4},worker))
  if(failed.length>jobs.size/5)throw Error("Too many missing assets. Catalog left unchanged.")
  const data=JSON.stringify(out).replaceAll("<","\\u003c")
  write(path.join(web,"catalog.js"),'// Generated by sync-assets.js from BrawlAPI and Brawlify.\nconst coachCatalog='+data+
    '\nif(typeof module!=="undefined")module.exports=coachCatalog\n')
  console.log({images:jobs.size-failed.length,downloaded:n,missing:failed.length})
}
if(require.main===module)main().catch(e=>{console.error("Asset sync failed",e.message,e.cause?.code||"");process.exitCode=1})
module.exports={build,valid,validBadge}
