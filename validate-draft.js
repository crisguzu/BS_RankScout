"use strict"
// Reproducible sensitivity check. Each comparison has the same legal candidates.
// This measures changes in recommendations, not future match outcomes.
const assert=require("node:assert/strict")
const L=require("./web/lineup"),maps=require("./web/maps"),e=require("./web/evidence")
function check(model){
  let seed=1212,checks=0,changed=0,differentFromMap=0,vs=0,team=0
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  for(const m of maps){
    const common=Object.entries(e.maps[m.slug]).sort((a,b)=>b[1][1]-a[1][1]).slice(0,20).map(([id])=>L.name(id))
    for(let trial=0;trial<20;trial++){
      const pool=common.slice(),take=()=>pool.splice(Math.floor(random()*pool.length),1)[0]
      const bans=Array.from({length:6},take),a=[take(),take()],b=[take(),take()]
      const baseline=L.rank(m,model,{bans:bans.concat(a,b)}).picks
      const eligible=baseline.map(p=>p.id).sort()
      const choose=(allies,rivals)=>{
        const info={allies,rivals,bans},ranked=L.rank(m,model,info).picks
        assert.deepEqual(ranked.map(p=>p.id).sort(),eligible)
        const options=L.options(ranked,info),ids=new Set(options.map(p=>p.id))
        assert.equal(ids.size,3)
        assert.equal(options[0].id,ranked[0].id)
        if(options[0].id!==baseline[0].id)differentFromMap++
        if(options.some(p=>p.label.startsWith("vs ")))vs++
        if(options.some(p=>/^(With|Help) /.test(p.label)))team++
        return options[0].id
      }
      if(choose(a,b)!==choose(b,a))changed++
      checks++
    }
  }
  return {maps:maps.length,comparisons:checks,changedWhenSwapped:changed,drafts:checks*2,
    changedFromMapAndHistory:differentFromMap,counterOffered:vs,teamOptionOffered:team}
}
if(require.main===module)console.log(check(require("./site").view(require("./ranked-local/history.json"),{})))
module.exports=check
