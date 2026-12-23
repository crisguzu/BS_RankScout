"use strict"
const el=id=>document.getElementById(id)
const esc=v=>String(v??"—").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")
const fmt=n=>Number.isFinite(n)?n.toLocaleString("en-US"):"—"
const pct=(v,n)=>n?Math.round(100*v/n)+"%":"—"
const signed=n=>Number.isFinite(n)?(n>0?"+":"")+fmt(n):"—"
const when=ms=>new Date(ms).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})
const human=s=>esc(s).replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,s=>s.toUpperCase())
const add=xs=>xs.length&&xs.every(Number.isFinite)?xs.reduce((a,b)=>a+b,0):null
const metric=(name,value,sub)=>'<div class="metric"><span class="eyebrow">'+name+'</span><b>'+value+'</b><span class="sub">'+sub+'</span></div>'
const last=s=>s.games.at(-1)
const score=s=>s.w+"–"+s.l
const result=s=>'<span class="result '+(s.done?(s.w>s.l?"win":"loss"):"")+'">'+score(s)+'</span>'
const kill=c=>c.above==null?"Stats pending":fmt(c.me)+" vs "+fmt(c.pair)
const table=(head,rows)=>'<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join("")+'</tr></thead><tbody>'+rows.join("")+'</tbody></table></div>'
const tr=(cells,cl="")=>'<tr class="'+cl+'">'+cells.map(x=>'<td>'+x+'</td>').join("")+'</tr>'
const panel=(title,content)=>'<section class="panel"><h2>'+title+'</h2>'+content+'</section>'
const title=(tag,t,desc)=>'<div class="headline"><span class="eyebrow">'+tag+'</span><h1>'+t+'</h1><p class="sub">'+desc+'</p></div>'
let data
function objective(s) {
  const g=last(s),key=g.roster[0].objective
  // Held gems are a finish-line count. Keep each game's carrier separate.
  if(key==="gemsHeld")return ""
  if (!key || s.games.some(game=>game.roster.slice(0,3).some(p=>p.objective!==key)))return ""
  const own=add(s.games.map(game=>game.roster[0].value))
  const mates=add(s.games.flatMap(game=>game.roster.slice(1,3).map(p=>p.value)))
  if(own==null || mates==null)return ""
  return human(key)+" · "+fmt(own)+" vs "+fmt(mates)
}
function gameEvidence(s){
  const g=last(s),games=s.games
  const stat=(player,key)=>player.objective===key&&Number.isFinite(player.value)?player.value:null
  if(g.mode==="Gem Grab"){
    function carrier(side){
      if(side.some(p=>stat(p,"gemsHeld")==null))return "—"
      const high=Math.max(...side.map(p=>p.value))
      if(!high)return "0"
      const names=side.filter(p=>p.value===high).map(p=>esc(p.pick)).join(" / ")
      return names+" · "+fmt(high)
    }
    if(!games.some(x=>x.roster.some(p=>stat(p,"gemsHeld")!=null)))return ""
    return '<p class="sub">Most gems held at the finish on each side</p>'+
      table(["Game","Your side","Rivals"],games.map((x,i)=>tr([(i+1)+" · "+esc(x.result),carrier(x.roster.slice(0,3)),carrier(x.roster.slice(3))])))
  }
  if(g.mode==="Heist"){
    const pressure=g.roster.slice(3).map((p,i)=>({pick:p.pick,total:add(games.map(x=>stat(x.roster[i+3],"safeDamage")))}))
    if(pressure.every(p=>p.total!=null)&&pressure.some(p=>p.total>0)){
      return '<p class="sub">Rival safe damage across the set</p><p>'+pressure.sort((a,b)=>b.total-a.total)
        .map(p=>esc(p.pick)+" · "+fmt(p.total)).join(" &nbsp; / &nbsp; ")+"</p>"
    }
  }
  return ""
}
function tip(s){
  const g=last(s),p=g.roster[0],c=s.comparison
  const opener=s.games[0],me=opener.roster[0]
  const safe=add(s.games.map(x=>x.roster[0].value))
  const team=add(s.games.flatMap(x=>x.roster.slice(1,3).map(y=>y.value)))
  if(p.objective==="safeDamage"&&safe===0&&team>0&&s.games.every(x=>x.roster.slice(0,3).every(b=>b.objective==="safeDamage"))){
    const deaths=add(s.games.map(x=>x.roster[0].deaths))
    const fighting=c.me!=null&&deaths!=null?"You went "+fmt(c.me)+"–"+fmt(deaths)+" in kills and deaths. ":""
    return fighting+"Your teammates did all "+fmt(team)+" safe damage. After a defensive kill, check whether their next attacker is covered. If yes, escort a teammate up the lane. If no, block the attacker first."
  }
  if(g.mode==="Gem Grab"){
    const rivals=opener.roster.slice(3)
    if(opener.result==="L"&&rivals.every(x=>x.objective==="gemsHeld"&&Number.isFinite(x.value))){
      const high=Math.max(...rivals.map(x=>x.value))
      const carriers=rivals.filter(x=>x.value===high)
      if(high>0&&carriers.length===1){
        const carrier=esc(carriers[0].pick)
        const kills=Number.isFinite(me.kills)?"You had "+fmt(me.kills)+" kill"+(me.kills===1?"":"s")+" in game one. ":""
        return kills+carrier+" finished the opener with "+fmt(high)+" gem"+(high===1?"":"s")+". Replay the last countdown. Look for the first chance to cut off "+carrier+"’s retreat from the mine."
      }
    }
    return "After winning your lane, turn toward the mine. During countdown, cover your carrier’s retreat or cut off the rival carrying the most gems."
  }
  if(g.mode==="Hot Zone"){
    const win=s.games.find(x=>x.result==="W")?.roster[0]
    if(opener.result==="L"&&me.objective==="hotZoneTime"&&win?.objective===me.objective&&
      Number.isFinite(me.value)&&Number.isFinite(win.value)&&win.value>me.value)
      return "Your zone time rose from "+fmt(me.value)+" in game one to "+fmt(win.value)+" in the win. Compare your first route into the zone in both replays. Try the safer entry next time."
    return "After a kill, move onto the zone or block the closest entrance so a teammate can score."
  }
  if(g.mode==="Knockout")return "After the first elimination, keep a second angle on your teammate’s target. Delay a solo push around a blind corner."
  if(g.mode==="Brawl Ball"){
    const goals=s.games.every(x=>x.roster[0].objective==="goals")&&safe>0
    return (goals?"You scored "+fmt(safe)+(safe===1?" goal. ":" goals. "):"")+"Check what happened after the first elimination. Open a passing lane if your team has possession. Otherwise, move between the ball and your goal."
  }
  if(c.above===true)return "You outscored both teammates combined. Check the objective and whether your teammates survived long enough to convert those kills."
  return "Compare each player’s deaths and objective contribution before judging the draft. Look at the first fight where your team lost control."
}
function items(groups){
  return groups.map(s=>{
    const g=last(s)
    return '<a class="item" href="#review/'+g.t+'">'+result(s)+'<div class="recent-map">'+Art.map(Art.findMap(g.map))+
      '<div><b>'+esc(g.map)+'</b><div class="sub">'+Art.face(g.roster[0].pick)+esc(g.roster[0].pick)+' · '+esc(g.mode)+'</div></div></div>'+
      '<div class="right"><b>'+kill(s.comparison)+'</b><div class="sub">'+(s.done?when(g.t):"Partial set")+'</div></div></a>'
  }).join("")
}
function empty(){
  return panel("Waiting for verified Ranked games","<p>When the Mac receives a Ranked game, its six-player scoreboard will appear here. Trophy battles and older inferred results stay out of these totals.</p>")
}
function openerPlan(groups){
  const sets=groups.filter(s=>s.done).slice(0,10).reverse()
  const wins=sets.filter(s=>s.games[0].result==="W").length
  const sweeps=sets.filter(s=>s.l===2&&s.w===0).length
  const behind=sets.filter(s=>s.games[0].result==="L")
  const recovered=behind.filter(s=>s.w===2).length
  const left=10-sets.length,need=Math.max(0,5-wins)
  const dots=Array.from({length:10},(_,i)=>{
    const s=sets[i]
    if(!s)return '<span aria-hidden="true">·</span>'
    const g=last(s),result=s.games[0].result
    const label=esc(g.map)+" · Game one "+esc(result)+" · Set "+score(s)
    return '<a class="open-'+esc(result)+'" href="#review/'+g.t+'" title="'+label+'" aria-label="'+label+'">'+esc(result)+'</a>'
  }).join("")
  const goal=!left&&need===0&&sweeps<=2?"Both targets met. Keep this pace.":
    !left||need>left||sweeps>2?"Aim for 5 opening wins and at most two 0–2 losses.":
    (need?(left===1?"Win the next opener":"Win "+need+" of the next "+left+" openers"):"Opening target reached")+
    (sweeps===2?". Avoid another 0–2.":". Keep 0–2 losses to two or fewer.")
  const summary=behind.length?"You won "+recovered+" of "+behind.length+" sets after losing game one.":""
  return {wins,sweeps,n:sets.length,recovered,behind:behind.length,summary,html:'<section class="practice panel"><div><div class="eyebrow">Game one · '+sets.length+
    ' of 10 recent sets</div><h2>'+goal+'</h2><p class="sub">Before locking, choose your lane, first cover and fallback route.</p></div>'+
    '<div class="opener-log"><div class="openers">'+dots+'</div><p class="sub">Opening results · oldest first · tap to review</p></div></section>'}
}
function eloTrend(){
  const r=data.rank
  if(!Number.isFinite(r?.elo)||r.season==null)return ""
  const prior=(data.profiles||[]).slice().reverse().find(p=>p.season===r.season&&Number.isFinite(p.elo)&&p.elo!==r.elo&&p.at<r.at)
  if(!prior)return ""
  return '<span class="elo-change">'+signed(r.elo-prior.elo)+' Elo since '+when(prior.at)+' CT</span>'
}
function rosterPanel(){
  const {rank,account}=data
  if(!rank?.ready)return ""
  const picks=[...new Set(data.groups.map(s=>last(s).roster[0].pick).concat(rank.ready))].slice(0,4)
  return '<a class="panel account" href="#brawlers"><div><strong>My Brawlers</strong><span class="sub">'+
    fmt(rank.ready.length)+' Power 11'+(account?.roster?' of '+fmt(account.roster.length)+' unlocked':'')+'</span></div>'+
    '<div class="stacked">'+picks.map(p=>Art.face(p)).join("")+'</div><strong aria-hidden="true">→</strong></a>'
}
function banHabit(groups){
  const recent=groups.filter(s=>s.done).slice(0,10)
  const bans=recent.map(s=>s.games.find(g=>g.roster[0].ban)?.roster[0].ban)
  const top=bans[0]
  if(!top)return ""
  const count=bans.filter(b=>b===top).length
  if(count<3||count<recent.length*.6)return ""
  const repeated=recent.filter((s,i)=>bans[i]===top)
  const maps=new Set(repeated.map(s=>last(s).map)).size
  const doubles=repeated.filter(s=>s.games.some(g=>g.roster.slice(3).some(p=>p.ban===top))).length
  return panel("Your ban pattern",'<p>You banned <b>'+esc(Lineup.name(top))+'</b> in '+count+' of your last '+recent.length+' sets across '+maps+' map'+(maps===1?'':'s')+'. '+
    (doubles?'The other team also banned that pick in '+doubles+(doubles===1?' set. ':' sets. '):'')+
    'Before locking it again, check the map’s most common threats and who picks first.</p><p><a class="strong" href="#draft">Compare bans by map →</a></p>')
}
function collectionInfo(s){
  const c=s.coverage
  if(!s.active||!c||s.phase==="offline")return ""
  const notes=[]
  if(c.lastGap)notes.push("Possible gap between "+when(c.lastGap.after)+" and "+when(c.lastGap.before)+" CT. The full battle log rolled over. Some games may be missing.")
  if(c.invalidRanked)notes.push(fmt(c.invalidRanked)+" Ranked entries could not be read. Coach will check them again.")
  if(s.copyErrors?.length)notes.push("The main archive was saved. Retrying "+esc(s.copyErrors.join(", "))+".")
  if(s.recoveredAt)notes.push("History restored from the recovery copy on "+when(s.recoveredAt)+" CT.")
  const continuity=({overlap:"Overlapping log confirmed",baseline:"First window saved",gap:"Check for missing games",empty:"Empty log",stale:"Older log received",unconfirmed:"No overlap confirmed"})[s.continuity]||"Checking log"
  const check=s.checkedAt?"Checked "+checkedTime(s.checkedAt)+" CT":"Waiting for first check"
  return '<details class="collection-info"><summary>Battle log · '+continuity+' · '+fmt(data.total)+' Ranked games saved</summary>'+
    '<p>'+check+' · '+fmt(c.received)+' battles returned · '+fmt(c.received-c.skipped)+' Ranked · '+fmt(s.lastPoll?.added)+' new</p>'+
    '<p>The Mini checks every 15 seconds during play and every minute when idle. Results merge automatically. The dashboard shows up to 80 recent sets. The private archive keeps earlier games.</p>'+
    (c.gaps?'<p>Possible gaps detected since monitoring began · '+fmt(c.gaps)+'</p>':'')+'</details>'+
    notes.map(n=>'<p class="archive-alert">'+n+'</p>').join("")
}
function rankAt(elo,tier){
  const ladder=coachCatalog.ranks||[]
  const named=ladder.find(r=>r.name.toLowerCase()===String(tier).trim().toLowerCase())
  const level=named||ladder.slice().reverse().find(r=>Number.isFinite(elo)&&elo>=r.min)
  if(!level)return {}
  const next=ladder[ladder.indexOf(level)+1]
  return {level,next,remaining:next&&Number.isFinite(elo)?Math.max(0,next.min-elo):null}
}
function rankBanner(){
  const {rank:r,account}=data
  const {level,next,remaining}=rankAt(r?.elo,r?.tier)
  const theme=level?Lineup.key(level.name.split(" ")[0]):"unranked"
  const peak=(label,points)=>{
    const t=rankAt(points).level
    if(!t)return ""
    return '<div>'+Art.rankIcon(t)+'<span>'+label+'<b>'+esc(t.name)+' · '+fmt(points)+'</b></span></div>'
  }
  const peaks=peak("Season peak",account?.seasonPeak)+peak("All-time peak",r?.peak)
  const progress=remaining!=null&&remaining>0&&r.elo>=level.min?
    '<div class="rank-progress"><div><span><strong>'+fmt(remaining)+' Elo</strong> to '+esc(next.name)+'</span><b>'+fmt(next.min)+'</b>'+
    '<progress aria-label="Progress to '+esc(next.name)+'" max="'+(next.min-level.min)+'" value="'+(r.elo-level.min)+'"></progress></div>'+Art.rankIcon(next)+'</div>':
    level&&!next?'<div class="rank-top">Highest tier reached</div>':""
  return '<section class="hero rank-banner rank-'+theme+'"><div class="rank-emblem">'+Art.rankIcon(level)+'</div>'+
    '<div class="rank-current"><div class="eyebrow">Ranked'+(r?.season!=null?' · Season '+fmt(r.season):'')+'</div>'+
    '<h1>'+esc(level?.name||r?.tier||"Ranked practice")+'</h1>'+
    (Number.isFinite(r?.elo)?'<div class="rank-score"><b>'+fmt(r.elo)+' Elo</b>'+eloTrend()+'</div>':'<p>Waiting for your Ranked profile.</p>')+'</div>'+
    progress+(peaks?'<div class="rank-peaks">'+peaks+'</div>':'')+
    '<div class="actions"><a class="button" href="#draft">Draft now</a>'+
    (data.groups.length?'<a class="button" href="#review">Review latest set →</a>':'')+'</div></section>'
}
function session(){
  const s=data.stats,g=data.groups[0],a=data.last
  const plan=openerPlan(data.groups)
  const hero=rankBanner()
  const sync='<div id="collection-info">'+collectionInfo(data.state)+'</div>'
  if(!g)return hero+sync+rosterPanel()+'<br>'+empty()
  const metrics='<div class="metrics">'+metric("Set record",s.won+"–"+s.loss,pct(s.won,s.sets)+" won · "+s.sets+" decided")+metric("Opening wins",plan.wins+" / "+plan.n,"Goal · 5 in 10 sets")+metric("Swept 0–2",plan.sweeps,"Limit · 2 in 10 sets")+metric("Comebacks",plan.behind?plan.recovered+" / "+plan.behind:"—","Sets won after 0–1")+'</div>'
  const ahead=a.valid?'You had more kills than both teammates combined in '+a.ahead+' of '+a.valid+' recent games with stats. You lost '+a.lossesAhead+' of those games.':'Recent kill stats are incomplete.'
  return hero+sync+metrics+plan.html+rosterPanel()+'<div class="layout">'+panel("Recent sets",'<p class="sub">Kills · you vs both teammates combined</p>'+items(data.groups.slice(0,7)))+'<aside class="stack">'+
    panel("Latest set",'<h3>'+esc(last(g).map)+' · '+esc(last(g).roster[0].pick)+'</h3><p>'+tip(g)+'</p><p><a class="strong" href="#review/'+last(g).t+'">Inspect the scoreboard →</a></p>')+
    banHabit(data.groups)+panel("Your contribution",'<p>'+ahead+'</p><p class="sub">Up to 10 recent games · you / both teammates</p>'+contribution(data.groups.flatMap(x=>x.games.slice().reverse()).slice(0,10))+'<p class="sub">Kills show who finished a fight. Check the objective before judging a teammate.</p>')+'</aside></div>'
}
function contribution(gs){
  const comparisons=["L","W"].map(result=>{
    const rows=gs.filter(g=>g.result===result)
    const stats=["kills","deaths"].map(k=>fmt(add(rows.map(g=>g.roster[0][k])))+" / "+fmt(add(rows.flatMap(g=>g.roster.slice(1,3).map(p=>p[k])))))
    return tr([(result==="L"?"Losses":"Wins")+" ("+rows.length+")",...stats])
  })
  let html=table(["Result","Kills","Deaths"],comparisons)
  for(const [key,label] of [["kills","Kills"],["deaths","Deaths"],["damage","Damage"],["healing","Healing"]]){
    const valid=gs.filter(g=>g.roster.slice(0,3).every(p=>Number.isFinite(p[key])))
    const me=add(valid.map(g=>g.roster[0][key])),mates=add(valid.flatMap(g=>g.roster.slice(1,3).map(p=>p[key])))
    const bar=me+mates?'<progress class="bar" value="'+me+'" max="'+(me+mates)+'" aria-label="'+label+' share"></progress>':""
    html+='<p class="between"><span>'+label+(valid.length===gs.length?'':' ('+valid.length+' games)')+'</span><b>'+fmt(me)+' / '+fmt(mates)+'</b></p>'+bar
  }
  return html
}
function gamePanel(g,i){
  const body=g.roster.map((p,j)=>tr(['<span class="board-name">'+Art.face(p.pick)+(j===0?"You · ":j<3?"Ally · ":"Rival · ")+esc(p.pick)+(p.star?" ★":"")+'</span>',
    fmt(p.kills),fmt(p.deaths),fmt(p.damage),fmt(p.taken),fmt(p.healing),p.objective?human(p.objective)+" "+fmt(p.value):"—",
    '<span class="board-ban">'+Art.face(p.ban)+esc(p.ban||"—")+'</span>'],j===0?"me":j>2?"enemy":""))
  return panel("Game "+(i+1)+" · "+({W:"Win",L:"Loss",D:"Draw"})[g.result],'<p class="sub">'+when(g.t)+' · '+fmt(g.seconds)+'s · Kills '+kill(g.comparison)+'</p>'+table(["Player","Kills","Deaths","Damage","Taken","Healing","Objective","Ban"],body))
}
function nextDraft(s){
  const g=last(s),m=Draft.indexed.find(m=>m.name===g.map&&m.mode===g.mode)
  if(!m||!s.done)return ""
  const {actual,other,bans,duplicated}=Lineup.retrospective(m,data,s)
  const gap=actual&&other?other.score-actual.score:null
  const played=esc(Lineup.name(g.roster[0].pick))
  const headline=s.w===2?"You won with "+played:!actual?.n?"Limited data for "+played:
    gap>=3?"Try "+esc(other.name)+" against this team":played+" was a reasonable pick"
  function row(p,label){
    if(!p)return ""
    return '<div class="compare-row">'+Art.face(p.name)+'<div><span class="eyebrow">'+label+'</span><h3>'+esc(p.name)+' · '+esc(p.role)+'</h3></div>'+
      '<div class="right"><strong>'+(p.n?p.wr.toFixed(1)+'%':'—')+'</strong><div class="sub">'+(p.n?fmt(p.n)+' map sets':'No map sample')+'</div></div>'+
      '<p>'+esc(Lineup.explanation(p))+'</p></div>'
  }
  const banned=bans.map((name,i)=>'<span title="'+esc(i===0?"Your ban":i<3?"Ally ban":"Rival ban")+'">'+
    (name?Art.face(name)+esc(Lineup.name(name)):"Unknown")+'</span>').join("")
  return panel(headline,'<div class="pick-comparison">'+row(actual,"You played")+row(other,"Alternative")+'</div>'+
    '<div class="sub">Bans · Yours first, then allies and rivals</div><div class="seen-bans">'+banned+'</div>'+
    (duplicated?'<p>Both teams banned '+esc(Lineup.name(bans[0]))+'. The duplicate left another threat open.</p>':'')+
    '<div class="review-links"><a class="button" href="#practice/'+g.t+'">Try this lineup →</a><a href="#practice/'+g.t+'/plan">View game plan</a><a href="#mains/'+Lineup.key(g.roster[0].pick)+'">My '+played+' stats</a><a href="#draft/'+m.slug+'">Draft on '+esc(m.name)+'</a></div>'+
    '<p class="sub">This comparison uses the final teams, recorded bans, your current Power 11 roster and earlier sets. Your original pick order and unlocks are unknown. A different pick may still have lost.</p>'+
    '<p class="sub">Public win rates · <a href="https://draftlookout.com/maps/'+m.slug+'/" target="_blank" rel="noreferrer">Map</a> · <a href="https://draftlookout.com/counters/" target="_blank" rel="noreferrer">Matchups</a> · '+Lineup.date+'</p>')
}
function rivalFocus(s,profiles,logs){
  const g=last(s),idx=[3,4,5]
  const focus={
    "Heist":["safeDamage","safe damage","Block their route before joining your team’s push."],
    "Hot Zone":["hotZoneTime","zone time","Hold a crossfire on their entrance to the zone."],
    "Brawl Ball":["goals","goals","Keep a defender between them and your goal when you lose the ball."]
  }[g.mode]
  function leader(values){
    if(!values.every(Number.isFinite))return
    const high=Math.max(...values)
    if(high>0&&values.filter(v=>v===high).length===1)return {i:idx[values.indexOf(high)],value:high}
  }
  let threat,detail,plan
  if(g.mode==="Gem Grab"&&g.result==="L"){
    threat=leader(idx.map(i=>g.roster[i].objective==="gemsHeld"?g.roster[i].value:null))
    if(threat){
      detail="finished the last game with "+fmt(threat.value)+(threat.value===1?" gem. ":" gems. ")
      plan="When their carrier backs out, cover the exit closest to your lane."
    }
  }
  if(focus){
    const [key,label,cue]=focus
    threat=leader(idx.map(i=>add(s.games.map(x=>x.roster[i].objective===key?x.roster[i].value:null))))
    if(threat){
      detail="led the rivals in "+label+" with "+fmt(threat.value)+". "
      plan=cue
    }
  }
  if(!threat){
    threat=leader(idx.map(i=>add(s.games.map(x=>x.roster[i].kills))))
    if(!threat)return ""
    detail="led their team with "+fmt(threat.value)+(threat.value===1?" kill. ":" kills. ")
    plan="Check where a teammate could have helped you contest that lane."
  }
  const {i}=threat,log=logs[i],p=profiles[i]
  const form=log&&!log.conflicts&&log.w+log.l+log.d>=3?'Their log shows '+log.w+' wins in '+(log.w+log.l+log.d)+' earlier Ranked games. ':""
  const elo=p?.elo!=null?'Their profile showed '+fmt(p.elo)+' Elo. ':""
  return '<p><b>'+esc(Lineup.name(g.roster[i].pick))+'</b> '+detail+elo+form+plan+'</p>'
}
function playerCheck(s){
  const g=last(s),sc=g.scout,logs=sc?.logs||[],n=s.games.length
  const profiles=sc?.players||[],others=logs.slice(1)
  const complete=others.filter(x=>x&&x.matched===n&&!x.conflicts).length
  const conflict=others.filter(x=>x?.conflicts).length
  const perf=g.roster.map((p,i)=>({name:Lineup.name(p.pick),
    kills:add(s.games.map(game=>game.roster[i].kills)),deaths:add(s.games.map(game=>game.roster[i].deaths))}))
  function card(player,i){
    const p=profiles[i],log=logs[i]
    const check=i===0?"Your log":!log?(log===null?"Unavailable":"Unchecked"):log.conflicts?"Conflict":log.matched?log.matched+"/"+n+" matched":"No overlap"
    const form=log&&!log.conflicts&&log.w+log.l+log.d?log.w+"–"+log.l+"–"+log.d:"—"
    const role=i===0?"You":i<3?"Ally":"Rival"
    const stat=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>'
    return '<article class="scout-card'+(i>2?' rival':'')+'"><div class="scout-head">'+Art.face(player.name)+
      '<div><span class="eyebrow">'+role+'</span><b>'+esc(player.name)+'</b></div>'+
      '<strong>'+fmt(player.kills)+' / '+fmt(player.deaths)+' K/D</strong>'+
      '<span class="check '+(log?.conflicts?'loss':log?.matched===n?'win':'')+'">'+check+'</span></div><dl>'+
      stat("Elo",fmt(p?.elo))+stat("Season peak",fmt(p?.seasonPeak))+stat("Career peak",fmt(p?.peak))+
      stat("3v3 wins",fmt(p?.wins))+stat("Pick peak",fmt(p?.best))+stat("Prior W–L–D",form)+'</dl></article>'
  }
  const status=sc?'<p><b>'+profiles.slice(1).filter(Boolean).length+'/5 other profiles found · '+complete+'/5 logs confirm the full set</b>'+
    (conflict?' · '+conflict+' conflicting logs':'')+'</p>':'<p class="sub">No player lookups yet. Recent completed sets are checked automatically.</p>'
  return panel("All six players",status+rivalFocus(s,profiles,logs)+'<div class="scout-grid">'+perf.map(card).join("")+'</div>'+
    (sc?'<p class="sub">Profiles checked '+when(sc.at)+' CT'+(sc.season!=null?' · Season '+esc(sc.season):'')+'. Elo may have changed since the lobby check. Kills and deaths cover this set. Pick peak is the player’s highest trophy count with that Brawler.</p>':'')+
    '<p class="sub">Prior W–L–D counts only earlier Ranked games visible in each player’s short log. A match checks the time, map, queue, teams, picks and result. No overlap means the games were absent. A dash means unavailable.</p>')
}
function lobbyCheck(g){
  const l=g.lobby
  if(!l)return '<p>Same-season Elo is unavailable for this lineup.</p>'
  const age=Math.round((l.at-g.t)/60000)
  const delay=Number.isFinite(age)&&age>=0?'Sampled '+age+' min after the last game timestamp. ':''
  return '<h3>'+signed(l.gap)+' rival Elo vs your team</h3>'+
    '<p>You · '+fmt(l.me)+' &nbsp; Allies · '+fmt(l.allies)+' avg &nbsp; Rivals · '+fmt(l.enemies)+' avg</p>'+
    '<p class="sub">'+delay+'The gap compares both three-player averages. Ratings can include this result and later games.</p>'
}
function review(id){
  const s=data.groups.find(x=>String(last(x).t)===id)||data.groups[0]
  if(!s)return empty()
  const g=last(s),c=s.comparison
  const obj=objective(s)
  const stats=["kills","deaths","damage","healing"].map(key=>tr([human(key),
    fmt(add(s.games.map(x=>x.roster[0][key]))),fmt(add(s.games.flatMap(x=>x.roster.slice(1,3).map(p=>p[key]))))]))
  const opts=data.groups.map(x=>'<option value="'+last(x).t+'" '+(x===s?'selected':'')+'>'+when(last(x).t)+' · '+esc(last(x).map)+' · '+score(x)+'</option>').join("")
  return '<div class="between review-head">'+Art.preview(Art.findMap(g.map))+title(Art.mode(g.mode)+esc(g.mode)+" · "+Art.face(g.roster[0].pick)+esc(g.roster[0].pick),esc(g.map)+" &nbsp; "+score(s),s.done?"Reconstructed best of three":"Incomplete or single-game result")+'<select aria-label="Select set" id="choose">'+opts+'</select></div><div class="stack"><div class="layout">'+
    '<div class="stack">'+panel(s.done?"Next time":"Next game",'<p>'+tip(s)+'</p>')+nextDraft(s)+'</div>'+
    '<aside class="stack">'+panel("You vs teammates",table(["Set totals","You","Both allies"],stats)+
      (c.share!=null?'<p class="sub">You earned '+fmt(c.share)+'% of team kills.</p>':'')+(obj?'<p>'+obj+'</p>':'')+gameEvidence(s))+
    panel("Lobby check",lobbyCheck(g))+'</aside>'+
    '</div>'+playerCheck(s)+s.games.map(gamePanel).join("")+'<p class="sub">★ Star Player · A dash means missing data. Review the role and objective before assigning responsibility.</p></div>'
}
function draft(slug){return Draft.base(slug)}
// Aggregate only verified games in the dashboard. A draft can span several
// games, and only a finished set contributes to a set or matchup record.
const Mains=(()=>{
  const count=(n,word)=>fmt(n)+" "+word+(n===1?"":word==="loss"?"es":"s")
  const first=s=>s.games[0],me=g=>g.roster[0]
  const sum=(gs,key)=>add(gs.map(g=>me(g)[key]))
  const record=sets=>sets.length?sets.filter(s=>s.w===2).length+"–"+sets.filter(s=>s.l===2).length:"—"
  function analyze(groups){
    const profiles=new Map()
    for(const s of groups){
      const pick=me(first(s)).pick,id=Lineup.key(pick)
      if(!id)continue
      if(!profiles.has(id))profiles.set(id,{id,name:Lineup.name(pick),groups:[],games:[],sets:[]})
      const p=profiles.get(id)
      p.groups.push(s)
      p.games.push(...s.games)
      if(s.done)p.sets.push(s)
    }
    for(const p of profiles.values()){
      const games=p.games
      p.wins=games.filter(g=>g.result==="W").length
      p.losses=games.filter(g=>g.result==="L").length
      p.draws=games.filter(g=>g.result==="D").length
      p.kills=sum(games,"kills")
      p.deaths=sum(games,"deaths")
      p.damage=sum(games,"damage")
      const duration=games.every(g=>g.seconds>0)?add(games.map(g=>g.seconds)):null
      p.dpm=duration&&p.damage!=null?Math.round(60*p.damage/duration):null
      p.kd=p.kills!=null&&p.deaths>0?(p.kills/p.deaths).toFixed(2):"—"
      p.openerWins=p.sets.filter(s=>first(s).result==="W").length
    }
    return [...profiles.values()].sort((a,b)=>b.games.length-a.games.length||b.sets.length-a.sets.length||last(b.groups[0]).t-last(a.groups[0]).t)
  }
  function share(gs,key){
    const valid=gs.filter(g=>g.roster.slice(0,3).every(r=>Number.isFinite(r[key])))
    const own=sum(valid,key),total=add(valid.flatMap(g=>g.roster.slice(0,3).map(r=>r[key])))
    return {n:valid.length,own,total,rate:total?pct(own,total):"—"}
  }
  function encounters(p,enemy){
    const rows=new Map()
    for(const s of p.sets){
      const players=enemy?first(s).roster.slice(3):first(s).roster.slice(1,3)
      for(const player of players){
        const id=Lineup.key(player.pick)
        if(!id)continue
        if(!rows.has(id))rows.set(id,{name:Lineup.name(player.pick),sets:[],sample:enemy?Lineup.matchup(p.name,player.pick):Lineup.duo(p.name,player.pick)})
        rows.get(id).sets.push(s)
      }
    }
    return [...rows.values()].sort((a,b)=>b.sets.length-a.sets.length||a.name.localeCompare(b.name))
  }
  function publicMaps(p){
    return Draft.indexed.map(m=>({m,row:draftEvidence.maps[m.slug]?.[p.id]}))
      .filter(x=>x.row?.[2]>=1000).sort((a,b)=>b.row[0]-a.row[0]||b.row[2]-a.row[2]).slice(0,3)
  }
  function focus(p){
    const recent=p.sets.slice(0,5)
    const lost=recent.filter(s=>s.l===2)
    const heist=lost.find(s=>first(s).mode==="Heist"&&s.games.every(g=>g.roster.slice(0,3).every(r=>r.objective==="safeDamage"&&Number.isFinite(r.value)))&&
      sum(s.games,"value")===0&&s.games.some(g=>g.roster.slice(1,3).some(r=>r.value>0)))
    if(heist)return {s:heist,why:tip(heist)}
    const zone=recent.flatMap(s=>s.games).filter(g=>g.mode==="Hot Zone"&&me(g).objective==="hotZoneTime"&&Number.isFinite(me(g).value))
    const wins=zone.filter(g=>g.result==="W"),losses=zone.filter(g=>g.result==="L")
    if(wins.length&&losses.length){
      const avg=gs=>fmt(Math.round(sum(gs,"value")*10/gs.length)/10)
      const s=recent.find(s=>s.games.some(g=>wins.includes(g)))
      const value=(gs,result)=> (gs.length===1?"was":"averaged")+" <b>"+avg(gs)+"</b> in "+count(gs.length,result)
      return {s,why:"Your zone time "+value(wins,"win")+" and "+value(losses,"loss")+
        ". After a takedown, check whether you can step onto the zone or block the next entrance."}
    }
    const s=lost[0]||p.sets[0]
    if(!s)return null
    const g=first(s)
    if(g.mode==="Gem Grab"){
      const win=s.games.find(g=>g.result==="W")
      const carrier=win?.roster.slice(1,3).find(r=>r.objective==="gemsHeld"&&r.value>=10)
      if(carrier&&me(win).objective==="gemsHeld"&&me(win).value===0)
        return {s,why:"In game "+(s.games.indexOf(win)+1)+", "+esc(Lineup.name(carrier.pick))+" finished with "+fmt(carrier.value)+
          " gems and you held none. Check your position during the countdown. Try keeping the carrier’s escape route open."}
    }
    return {s,why:tip(s)}
  }
  function draftCheck(p){
    // Repeated losses are a prompt to investigate. Only surface a possible ban
    // when larger public samples also show a disadvantage after adjustment.
    const risk=encounters(p,true).filter(r=>r.sets.length>=2&&r.sets.filter(s=>s.l===2).length>r.sets.length/2&&
      r.sample?.n>=1000&&r.sample.delta<=-1.5)
      .sort((a,b)=>b.sets.length-a.sets.length||a.sample.delta-b.sample.delta)[0]
    if(!risk)return ""
    return '<p class="main-risk">'+Art.face(risk.name)+'<span><b>Consider banning '+esc(risk.name)+' if you want '+esc(p.name)+'.</b> Your sets went '+
      record(risk.sets)+' against '+esc(risk.name)+'. Across all maps, '+esc(p.name)+' teams won '+risk.sample.wr.toFixed(1)+
      '% of '+fmt(risk.sample.n)+' public sets in this matchup.</span></p>'
  }
  function overview(list,p){
    const top=list.slice(0,4)
    if(!top.includes(p))top[top.length-1]=p
    const choices=list.length>4?'<select id="main-choice" aria-label="All played Brawlers">'+list.map(a=>
      '<option value="'+a.id+'" '+(a===p?"selected":"")+'>'+esc(a.name)+' · '+count(a.games.length,"game")+'</option>').join("")+'</select>':""
    const total=list.reduce((n,a)=>n+a.games.length,0),sets=list.reduce((n,a)=>n+a.sets.length,0)
    const day=g=>new Date(g.t).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/Chicago"})
    const start=day(first(data.groups.at(-1))),end=day(last(data.groups[0]))
    const intro='<div class="between mains-head">'+title("My stats","Most played Brawlers",count(total,"Ranked game")+" · "+count(sets,"completed set")+" · "+(start===end?start:start+" – "+end))+choices+'</div>'
    const cards=top.map(a=>'<a class="main-choice" href="#mains/'+a.id+'"'+(a===p?' aria-current="page"':'')+'>'+
      Art.face(a.name)+'<span><b>'+esc(a.name)+'</b><small>'+count(a.games.length,"game")+'</small></span>'+
      '<span class="main-rate">'+pct(a.wins,a.games.length)+'<small>won</small></span></a>').join("")
    return intro+'<div class="main-choices">'+cards+'</div>'
  }
  function summary(p){
    const stats=(label,value,note)=>'<div><small>'+label+'</small><strong>'+value+'</strong><span>'+note+'</span></div>'
    const gameRecord=p.wins+"–"+p.losses+(p.draws?"–"+p.draws:"")
    return '<section class="main-totals"><div class="main-name">'+Art.profile(p.name)+'<div><h2>'+esc(p.name)+'</h2><span>'+esc(Lineup.role(p.name))+'</span></div></div>'+
      stats("Game record",gameRecord,p.draws?"Wins · losses · draws":"Wins · losses")+
      stats("Set record",record(p.sets),p.sets.length?p.openerWins+" of "+p.sets.length+" openers won":"No decided sets")+
      stats("Kill / death",p.kd,fmt(p.kills)+" kills · "+fmt(p.deaths)+" deaths")+
      stats("Damage / min",fmt(p.dpm),fmt(p.damage)+" total damage")+'</section>'
  }
  function teamShare(p){
    const bars=["kills","damage","deaths","healing"].map(key=>{
      const r=share(p.games,key)
      const label=human(key)+(r.n<p.games.length?" · "+count(r.n,"game"):"")
      return '<div class="team-stat"><div class="between"><b>'+label+'</b><span>'+fmt(r.own)+' of '+fmt(r.total)+' <strong>'+r.rate+'</strong></span></div>'+
        (r.total?'<progress class="bar" aria-label="Team '+key+' share" max="'+r.total+'" value="'+r.own+'"></progress>':'')+'</div>'
    }).join("")
    return panel("Your share of team totals",bars)
  }
  function coaching(p){
    const f=focus(p)
    if(!f)return panel("Next step","<p>Finish a Ranked set to see advice for "+esc(p.name)+".</p>")
    const g=last(f.s)
    return '<section class="main-focus panel"><span class="eyebrow">'+Art.mode(g.mode)+esc(g.mode)+'</span><h2>Next time with '+esc(p.name)+'</h2>'+
      '<p>'+f.why+'</p>'+draftCheck(p)+'<a class="strong" href="#review/'+g.t+'">Review '+esc(g.map)+' · '+score(f.s)+' →</a></section>'
  }
  function history(p){
    const rows=p.groups.map(s=>{
      const g=last(s),m=Art.findMap(g.map),rate=m&&draftEvidence.maps[m.slug]?.[p.id]
      const stat=me(g).objective
      const objective=stat&&s.games.every(x=>me(x).objective===stat)?human(stat)+" · "+s.games.map(x=>fmt(me(x).value)).join(" / "):""
      const rounds=s.games.map(x=>'<span class="round-'+x.result+'">'+x.result+'</span>').join("")
      return '<div class="main-set">'+(m?Art.preview(m):'')+'<a href="#review/'+g.t+'"><div class="between"><b>'+esc(g.map)+'</b>'+
        '<span class="rounds">'+rounds+'</span></div><small>'+esc(g.mode)+' · '+(s.done?score(s):"Partial")+' · '+fmt(sum(s.games,"kills"))+' kills · '+fmt(sum(s.games,"deaths"))+' deaths</small>'+
        (objective?'<span>'+objective+'</span>':'')+(rate?'<small>Public · '+rate[0].toFixed(1)+'% wins in '+fmt(rate[2])+' sets</small>':'')+'</a></div>'
    })
    return panel("Your sets by map",'<p class="sub">Objective values follow game order. Tap a set for the scoreboard.</p>'+rows.slice(0,4).join("")+
      (rows.length>4?'<details><summary>Earlier sets ('+(rows.length-4)+')</summary>'+rows.slice(4).join("")+'</details>':""))
  }
  function maps(p){
    const rows=publicMaps(p)
    if(!rows.length)return ""
    return panel("Highest public map win rates",'<p class="sub">'+esc(p.name)+' · At least 1,000 Ranked sets per map</p>'+rows.map(({m,row})=>
      '<div class="main-map">'+Art.preview(m)+'<div><b>'+esc(m.name)+'</b><small>'+esc(m.mode)+'</small></div>'+
      '<div class="right"><strong>'+row[0].toFixed(1)+'%</strong><small>'+fmt(row[2])+' sets</small></div></div>').join(""))
  }
  function matchups(p,enemy){
    const rows=encounters(p,enemy)
    if(!rows.length)return ""
    const cells=rows.map(({name,sets,sample})=>tr(['<a href="#review/'+last(sets[0]).t+'">'+Art.face(name)+esc(name)+'</a>',
      record(sets),sample?sample.wr.toFixed(1)+'%<small>'+fmt(sample.n)+' sets</small>':"—"]))
    const head=["Brawler","Your sets W–L","Public wins"]
    return panel(enemy?"Opponents you faced":"Your teammates",'<p class="sub">'+esc(p.name)+(enemy?' against ':' alongside ')+
      'each Brawler · Tap a name to review the latest meeting.</p>'+table(head,cells.slice(0,6))+
      (cells.length>6?'<details><summary>'+count(cells.length-6,"more Brawler")+'</summary>'+table(head,cells.slice(6))+'</details>':""))
  }
  function render(id){
    const list=analyze(data.groups),p=list.find(x=>x.id===id)||list[0]
    if(!p)return title("My stats","Most played Brawlers","Ranked games from your saved battle log")+empty()
    const note="Counts use up to 80 recent Ranked sets. Partial sets count toward games only. A dash means a stat is unavailable or the ratio has no denominator. Public rates describe team wins in the "+
      esc(Lineup.date)+' snapshot. Pairings cover all maps and at least 200 sets. Only selected teammate pairs are published. '+
      '<a href="https://draftlookout.com/maps/" rel="noreferrer" target="_blank">Map data</a> · <a href="https://draftlookout.com/draft/" rel="noreferrer" target="_blank">Matchups</a>'
    return '<div id="mains">'+overview(list,p)+summary(p)+
      '<p class="mains-sample">'+(p.sets.length<5?"Early results · ":"")+count(p.sets.length,"completed set")+" with "+esc(p.name)+
      (p.groups.length>p.sets.length?" · "+count(p.groups.length-p.sets.length,"partial set"):"")+
      (p.sets.length<5?". Use these games to choose what to practice.":".")+'</p>'+
      '<div class="mains-grid">'+coaching(p)+teamShare(p)+history(p)+maps(p)+matchups(p,true)+matchups(p,false)+'</div><p class="sub">'+note+'</p></div>'
  }
  return {analyze,share,encounters,publicMaps,focus,render}
})()
function timing(){
  const hours=data.hours
  const ages=data.groups.filter(s=>s.done&&last(s).lobby).map(s=>Math.round((last(s).lobby.at-last(s).t)/60000)).filter(n=>Number.isFinite(n)&&n>=0)
  const range=ages.length?(' Your Elo samples came '+(Math.min(...ages)===Math.max(...ages)?Math.max(...ages):Math.min(...ages)+'–'+Math.max(...ages))+' min after the recorded games.'):''
  const windows=hours.filter(h=>h.samples>=20).length
  const progress=windows>=2?"Compare similar sessions":"Too early to pick a best time"
  return title("America/Chicago","Play times","Sets are grouped by the timestamp of the first recorded game. Up to 80 recent groups.")+
  '<div class="stack">'+panel(progress,'<p>'+windows+' of 4 time windows have at least 20 rated sets. Compare two windows over several days.</p>'+
  '<div class="hours">'+table(["Time","W–L","Win %","Rated","Elo gap"],hours.map(h=>tr([h.slot,h.w+"–"+(h.n-h.w),pct(h.w,h.n),h.samples+" / "+h.n,signed(h.gap)])))+'</div>'+
  '<p class="sub">Rated shows sets with a full lobby sample out of all decided sets. A positive gap means rivals averaged higher Elo when sampled.'+range+' Ratings can include the result and later games.</p>')+
  panel("How to test your schedule","<p>Alternate two convenient time windows across similar weekdays. Keep solo queue, season, and rank band comparable. Review session length, maps and picks alongside win rate. Check again after 20 rated sets per window across several days.</p><p>A tougher lobby, a poor team matchup and late-session fatigue can produce the same record. This table alone cannot identify the cause.</p>")+
  panel("Ranked history",'<p class="sub">Select any recorded set for all six players.</p>'+items(data.groups))+'</div>'
}
function render(){
  if(!data)return
  const [tab,id,sequence,step]=location.hash.slice(1).split("/")
  const preview=tab==="plan"&&Board.previewPlan(Draft.indexed.find(m=>m.slug===id),sequence)
  const replay=tab==="practice"&&data.groups.find(x=>x.done&&String(last(x).t)===id)
  const map=replay&&Draft.indexed.find(m=>m.name===last(replay).map&&m.mode===last(replay).mode)
  const view=map||preview?"draft":["review","draft","timing","brawlers","mains"].includes(tab)?tab:(!tab&&window.startDraft?"draft":"session")
  document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("active",a.hash==="#"+view))
  el("body").innerHTML=preview||(map?Draft.base(map.slug,replay,sequence,step):({session,review,draft,timing,brawlers:Art.gallery,mains:Mains.render})[view](id))
  if(view==="draft")Draft.mount()
  if(view==="brawlers")Art.bindGallery()
  if(view==="mains"&&el("main-choice"))el("main-choice").onchange=e=>{location.hash="mains/"+e.target.value}
  if(view==="review"&&el("choose"))el("choose").onchange=event=>{location.hash="review/"+event.target.value}
}
const checkedTime=t=>new Date(t).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit",second:"2-digit"})
function connection(){
  if(!data)return
  const s=data.state, header=el("status"),notice=el("notice"),feed=el("feed")
  const info=el("collection-info")
  if(info&&info.dataset?.checked!==String(s.checkedAt)){
    const opened=info.querySelector?.("details")?.open
    info.innerHTML=collectionInfo(s)
    if(info.dataset)info.dataset.checked=String(s.checkedAt)
    if(opened&&info.querySelector("details"))info.querySelector("details").open=true
  }
  const stale=s.phase==="watching"&&s.nextAt&&Date.now()-s.nextAt>90000
  const ok=s.phase==="watching"&&!stale
  header.classList.toggle("on",ok)
  header.textContent=ok?"Watching · "+Math.round(s.interval/1000)+"s":
    (stale?"Check overdue":({offline:"Saved copy",starting:"Connecting",limited:"Rate limited",retry:"Retrying",auth:"Paused"})[s.phase]||"Waiting")
  if(window.savedReview){
    notice.innerHTML='Saved copy'+(data.updated?' · '+when(data.updated):'')+' · <a href="http://127.0.0.1:8768/'+esc(location.hash||(window.startDraft?"#draft":""))+'">Open live on the Mac →</a>'
    return
  }
  const retry=s.nextAt&&["limited","retry"].includes(s.phase)?" Next attempt "+checkedTime(s.nextAt)+" CT.":""
  const message=stale?"The last check is overdue. Showing saved results.":ok?"":s.message+retry
  if(notice.textContent!==message)notice.textContent=message
  if(/^#(draft|practice|plan|brawlers)(\/|$)/.test(location.hash)){feed.innerHTML="";return}
  const g=data.groups[0]&&last(data.groups[0])
  const added=s.lastAddedAt && Date.now()-s.lastAddedAt<120000
  const label=g?esc(g.map)+" · "+esc(g.roster[0].pick)+" · "+({L:"Loss",W:"Win",D:"Draw"})[g.result]:""
  const content=(s.checkedAt?'<span>Battle log checked '+checkedTime(s.checkedAt)+' CT</span>':'')+
    '<span>'+fmt(data.total)+' Ranked games saved</span>'+
    (g?'<a href="#review">'+(added?'<b>+'+fmt(s.lastAddedCount)+' saved &nbsp;</b>':'')+'Latest game · '+label+' →</a>':'')
  if(feed.innerHTML!==content)feed.innerHTML=content
}
async function fetchData(url){
  const res=await fetch(url,{cache:"no-store",signal:typeof AbortSignal==="undefined"?undefined:AbortSignal.timeout?.(9000)})
  if(!res.ok)throw Error()
  return res.json()
}
let loading=false
async function reload(){
  if(loading)return
  loading=true
  try{
    if(data&&!window.savedReview){
      const check=await fetchData("/api/status")
      if(check.updated===data.updated){
        data.state=check.state
        connection()
        return
      }
    }
    data=window.savedReview||await fetchData("/api/ranked")
    connection()
    // Keep the map, text entry, locked ban and removed picks intact on a refresh.
    if(document.querySelector?.("#draft-board"))Draft.redraw()
    else {
      const search=document.querySelector?.("#fighter-search")
      const cursor=search&&document.activeElement===search?[search.selectionStart,search.selectionEnd]:null
      render()
      if(cursor&&el("fighter-search")){
        el("fighter-search").focus({preventScroll:true})
        el("fighter-search").setSelectionRange(...cursor)
      }
    }
  }catch{
    el("status").classList.toggle("on",false)
    el("status").textContent="Disconnected"
    el("notice").textContent="The Mac site is unavailable. Check that Ranked Coach and Tailscale are running."
  }finally{loading=false}
}
window.addEventListener("hashchange",()=>{render();connection();window.scrollTo(0,0)})
reload()
if(!window.savedReview){
  setInterval(()=>{if(!document.hidden)reload()},5000)
  document.addEventListener?.("visibilitychange",()=>{if(!document.hidden)reload()})
}
