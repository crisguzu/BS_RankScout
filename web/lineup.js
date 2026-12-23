"use strict"
// Shared by the timed draft and post-set review. All scoring runs locally.
const Lineup=(()=>{
  const catalog=typeof module==="undefined"?coachCatalog:require("./catalog")
  const evidence=typeof module==="undefined"?draftEvidence:require("./evidence")
  const key=x=>String(x??"").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"")
  const get=x=>catalog.brawlers[key(x)]
  const name=x=>get(x)?.name||x
  const role=x=>get(x)?.role||""
  const pool=Object.values(catalog.brawlers).filter(x=>x.name!=="Buzz Lightyear").sort((a,b)=>a.name.localeCompare(b.name))
  const bounded=(n,max)=>Math.max(-max,Math.min(n,max))
  function turns(first,seat){
    let ours=0,theirs=0
    return [true,false,false,true,true,false].map((side,i)=>{
      const ally=side===first
      const me=ally&&ours===seat
      if(ally)ours++
      else theirs++
      return {ally,me,number:i+1,label:me?"You":ally?"Ally":"Rival"}
    })
  }
  // Raw rates describe teams across all maps. Reduce the effect of general
  // Brawler strength and give small samples less weight. A missing pair is neutral.
  const overall=k=>evidence.overall?.[k]?.[0]??50
  function matchup(a,b){
    const i=key(a),j=key(b),entry=evidence.vs[i]?.[j],raw=entry||evidence.vs[j]?.[i]
    if(!raw||raw[1]<200)return null
    const [rate,n]=raw,wr=entry?rate:100-rate
    const excess=wr-50-.65*(overall(i)-overall(j))
    const edge=(wr-50)*excess>0?excess:0
    return {name:name(b),wr,n,delta:bounded(edge*n/(n+700)*.68,4.5)}
  }
  function duo(a,b){
    const [i,j]=[key(a),key(b)].sort(),entry=evidence.pairs?.[i]?.[j]
    if(!entry||entry[1]<200)return null
    const [wr,n]=entry
    // The published teammate tables only list leading pairs. Credit a small
    // positive residual, never penalize an absent pair or imply causation.
    const lift=Math.max(0,wr-50-(overall(i)-50)-(overall(j)-50))
    return {name:name(b),wr,n,delta:Math.min(1.6,lift*n/(n+1200)*.42)}
  }
  const stopsRush=new Set(["shelly","gale","griff","surge","colette","chester","lou","emz","otis","spike","maisie","clancy"])
  const heals=new Set(["poco","byron","berry","pam","doug","kit"])
  const backline=r=>r==="Marksman"||r==="Artillery"
  const close=r=>r==="Tank"||r==="Assassin"
  function adjustment(x,allies,rivals){
    const job=role(x),ours=allies.map(role),id=key(x)
    const friend=fn=>name(allies.find(p=>fn(role(p))))
    const foe=fn=>name(rivals.find(p=>fn(role(p))))
    const pressure=foe(close),front=friend(close),carry=friend(backline)
    const duels=rivals.map(r=>matchup(x,r)).filter(Boolean).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))
    const pairs=allies.map(a=>duo(x,a)).filter(Boolean).sort((a,b)=>b.delta-a.delta||b.n-a.n)
    let team=0,counter=0
    const notes=[]
    function add(kind,value,why,target){
      if(kind==="team")team+=value
      else counter+=value
      notes.push({kind,value,why,target})
    }
    const repeats=ours.filter(r=>r===job).length
    if(job&&repeats)add("team",repeats===2?-3.4:-1,"Overlaps with "+friend(r=>r===job)+"’s "+job.toLowerCase()+" role.")
    if(front&&close(job))add("team",-1.4,"Both you and "+front+" need a close approach.")
    if(front&&["Controller","Marksman","Artillery"].includes(job))add("team",1.35,"Cover "+front+" from range.",front)
    if(front&&heals.has(id))add("team",2.8,"Keep "+front+" healthy during a push.",front)
    if(carry&&job==="Tank")add("team",1.6,"Hold the front for "+carry+".",carry)
    if(ours.length===2&&ours.every(close)&&job==="Controller")add("team",1.6,"Give both short-range allies lane control.",front)
    if(ours.length===2&&ours.every(r=>r==="Controller"||backline(r))&&job==="Damage Dealer")
      add("team",1.1,"Add damage to "+allies.map(name).join(" and ")+"’s lane pressure.",name(allies[0]))
    if(pressure){
      if(stopsRush.has(id)){
        const protect=allies.filter(a=>backline(role(a))||["Controller","Support"].includes(role(a))).map(name)
        const cue=protect.length?"Protect "+protect.join(" and ")+" from "+pressure+".":"Stop "+pressure+" at close range."
        add("counter",2.35,cue,pressure)
        if(protect.length)add("team",1.45,cue,protect[0])
      }
      const diver=foe(r=>r==="Assassin")
      if(job==="Artillery"&&diver)add("counter",-2.6,diver+" can dive your position.")
    }
    const thrower=foe(r=>r==="Artillery"),sniper=foe(r=>r==="Marksman"),control=foe(r=>r==="Controller")
    if(thrower&&job==="Assassin")add("counter",2,"Pressure "+thrower+" behind cover.",thrower)
    if(sniper&&job==="Tank")add("counter",-1.5,"Use cover against "+sniper+"’s range.")
    if(control&&job==="Marksman")add("counter",1,"Pressure "+control+" from range.",control)
    notes.sort((a,b)=>Math.abs(b.value)-Math.abs(a.value))
    const versus=bounded(duels.reduce((s,d)=>s+d.delta,0),5.5)
    const together=bounded(pairs.reduce((s,p)=>s+p.delta,0),2.1)
    const vsScore=bounded(versus+counter,6),teamScore=bounded(together+team,4.5)
    const reasons=[...new Set(notes.map(a=>a.why))]
    return {duels,pairs,notes,reasons,vsScore,teamScore,value:vsScore+teamScore}
  }
  function options(picks,info){
    if(!picks.length)return []
    const chosen=[{...picks[0],label:"Best pick"}]
    // Only offer a specialist close enough to the leader to be a plausible pick.
    function special(kind){
      const enemy=kind==="counter",candidates=[]
      for(const p of picks){
        if(chosen.some(c=>c.id===p.id)||p.score<picks[0].score-5.5||p.n<200)continue
        const f=p.fit,fit=enemy?f.vsScore:f.teamScore
        if((enemy?f.teamScore:f.vsScore)<=-3)continue
        const pair=enemy?f.duels.find(d=>d.delta>.6):f.pairs.find(d=>d.delta>.4)
        const rule=f.notes.find(a=>a.kind===kind&&a.value>0&&a.target)
        if(!pair&&!rule)continue
        if(fit<=.6&&(enemy||!pair||fit<=-1.5))continue
        if(enemy&&!pair&&f.duels.some(d=>d.name===rule.target&&d.wr<50))continue
        const label=(enemy?"vs ":pair?"With ":"Help ")+(pair?.name||rule.target)
        // Emphasize a specific matchup for the counter slot. A measured duo
        // can still be relevant when the full team has some role overlap.
        const score=.5*p.score+.6*fit+(pair?.delta??0)
        candidates.push({p,label,score})
      }
      const alt=candidates.sort((a,b)=>b.score-a.score)[0]
      if(alt)chosen.push({...alt.p,label:alt.label})
    }
    if(info.rivals.some(Boolean))special("counter")
    if(info.allies.some(Boolean))special("team")
    for(const p of picks){
      if(chosen.length>=3)break
      if(!chosen.some(c=>c.id===p.id))chosen.push({...p,label:"Backup"})
    }
    return chosen
  }
  function rank(map,model,{bans=[],allies=[],rivals=[],before=Infinity,played=""}={}){
    const blocked=new Set([...bans,...allies,...rivals].filter(Boolean).map(key))
    const ready=new Set((model.rank?.ready||[]).map(key))
    const past=(model.groups||[]).filter(s=>s.done&&s.games.at(-1).t<before).slice(0,80)
    const stats=evidence.maps[map.slug]||{}
    const candidates=pool.filter(b=>ready.has(key(b.name))||key(b.name)===key(played)).map(b=>{
      const id=key(b.name),[wr,pr,n]=stats[id]||map.stats[b.name]||[null,null,0]
      let wins=0,plays=0,here=0,won=0
      for(const s of past){
        const g=s.games[0]
        if(key(g.roster[0].pick)!==id)continue
        const exact=key(g.map)===key(map.name),weight=exact?1:key(g.mode)===key(map.mode) ? .35 : .1
        wins+=Number(s.w===2)*weight;plays+=weight
        if(exact){here++;won+=Number(s.w===2)}
      }
      const personal=bounded((wins*100-(wr??50)*plays)/(40+plays),5)
      const fit=adjustment(b.name,allies,rivals)
      const mapScore=n?(wr-50)*n/(n+1800):-5
      const weight=1-.08*Math.min(5,allies.length+rivals.length)
      const score=weight*mapScore+personal+fit.value
      return {name:b.name,id,role:b.role,wr,pr,n,score,mapScore,personal,here,won,fit,ready:ready.has(id),blocked:blocked.has(id)}
    })
    const picks=candidates.filter(b=>b.ready&&!b.blocked).sort((a,b)=>Number(!!b.n)-Number(!!a.n)||b.score-a.score||b.n-a.n)
    return {picks,actual:candidates.find(x=>x.id===key(played))}
  }
  function retrospective(map,model,s){
    const players=s.games[0].roster,played=players[0].pick
    const bans=players.map((p,i)=>p.ban||s.games.find(g=>g.roster[i].ban)?.roster[i].ban||"")
    const allies=players.slice(1,3).map(p=>p.pick),rivals=players.slice(3).map(p=>p.pick)
    const result=rank(map,model,{bans,allies,rivals,before:s.games[0].t,played})
    const other=result.picks.find(x=>x.id!==key(played))
    return {...result,bans,allies,rivals,other,duplicated:!!bans[0]&&bans.slice(1).some(b=>key(b)===key(bans[0]))}
  }
  const publicRoster={rank:{ready:pool.map(b=>b.name)},groups:[]}
  function suggest(map,info,reserve){
    // A teammate's collection and personal results are unknown.
    const choices=rank(map,publicRoster,info).picks.filter(p=>p.n>=200&&p.id!==reserve)
    return options(choices,info)
  }
  const approach={
    "Marksman":"Use cover to close the gap between shots.",
    "Artillery":"Change angles instead of waiting behind one wall.",
    "Controller":"Make them spend ammo before you cross.",
    "Support":"Pressure them when their teammate moves out of reach.",
    "Damage Dealer":"Wait for their burst before you step out.",
    "Assassin":"Keep a shot ready for the dive.",
    "Tank":"Keep space and fire as they approach."
  }
  const cover={
    "Marksman":"Keep their firing lane clear of close threats.",
    "Artillery":"Guard the route around their wall.",
    "Controller":"Aim where enemies will dodge their shots.",
    "Support":"Stay in reach and give them a way out.",
    "Damage Dealer":"Fire from a second angle at their target.",
    "Assassin":"Soften their target before they go in.",
    "Tank":"Follow their push from a second angle."
  }
  function opening(played,allies,rivals){
    if(!played||allies.length!==2||rivals.length!==3)return
    const team=[played,...allies]
    const rows=team.map(a=>rivals.map(b=>matchup(a,b)))
    // Only compare all six assignments with full evidence. Each number
    // describes historical team results, not a probability of winning a lane.
    const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
    const score=o=>o.reduce((s,j,i)=>s+rows[i][j].delta,0)
    if(rows.flat().every(Boolean))orders.sort((a,b)=>score(b)-score(a))
    const order=rows.flat().every(Boolean)&&score(orders[0])-score(orders.at(-1))>.5?orders[0]:null
    const ranked=rows[0].filter(Boolean).sort((a,b)=>b.delta-a.delta)
    const target=order?rivals[order[0]]:ranked[0]?.delta>.6?ranked[0].name:null
    const other=ranked.filter(x=>x.name!==target)
    const difficult=other.at(-1)
    const threat=difficult?.delta<-.6?difficult.name:
      rivals.find(n=>n!==target&&role(n)==="Assassin")||
      rivals.find(n=>n!==target&&backline(role(n)))||difficult?.name||rivals.find(n=>n!==target)
    const pairs=allies.map(n=>duo(played,n)).filter(Boolean).sort((a,b)=>b.delta-a.delta)
    const partner=order&&rows[0][order[0]].delta<-.6?
      team.slice(1).sort((a,b)=>(matchup(b,target).delta-matchup(a,target).delta))[0]:
      pairs.find(p=>p.delta>.4)?.name||allies.find(n=>backline(role(n)))||allies[0]
    const difficultLane=target&&matchup(played,target)?.delta<-.6
    const play=difficultLane?"Wait for "+partner+" to help before you engage.":
      role(played)==="Assassin"&&role(target)==="Artillery"?"Approach from the side after they fire.":
      approach[role(target)]||"Start in cover where a teammate can help."
    return {team,rivals,rows,order,target,play,threat,caution:approach[role(threat)]||"Check their position before pushing.",partner,
      help:cover[role(partner)]||"Fire at the same target from a second angle.",pairs}
  }
  function reasons(p){
    if(!p)return []
    const {duels,pairs,notes}=p.fit
    const lines=[]
    const d=duels[0],pair=pairs[0]
    const counter=notes.find(r=>r.kind==="counter"),team=notes.find(r=>r.kind==="team")
    if(team&&team.value>0)lines.push(team.why)
    if(d&&(!counter||lines.includes(counter.why)||Math.abs(d.delta)>=1.5))lines.push(d.wr.toFixed(1)+"% wins vs "+d.name+" (all maps).")
    else if(counter&&!lines.includes(counter.why))lines.push(counter.why)
    if(lines.length<2&&pair)lines.push(pair.wr.toFixed(1)+"% wins with "+pair.name+" (all maps).")
    else if(team&&team.value<0)lines.push(team.why)
    return lines
  }
  function explanation(p){
    if(!p)return ""
    const stats=(items,prep)=>items.map(x=>x.wr.toFixed(1)+"% "+prep+" "+x.name+" ("+x.n.toLocaleString("en-US")+" sets)").join(", ")
    const evidence=[stats(p.fit.duels,"vs"),stats(p.fit.pairs,"with")].filter(Boolean).join(" · ")
    return [p.fit.reasons.slice(0,2).join(" "),evidence?"All maps · "+evidence+".":""].filter(Boolean).join(" ")||
      "Ranked by map results and your saved sets."
  }
  return {key,name,role,pool,turns,matchup,duo,options,rank,retrospective,suggest,opening,reasons,explanation,date:evidence.date}
})()
if(typeof module!=="undefined")module.exports=Lineup
