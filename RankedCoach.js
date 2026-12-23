"use strict"
const fs=require("node:fs"),path=require("node:path")
const tagFile=path.join(__dirname,"ranked-local","player-tag.txt")
const configured=process.env.RANKSCOUT_PLAYER_TAG||(fs.existsSync(tagFile)?fs.readFileSync(tagFile,"utf8"):"")
const TAG=configured.trim().toUpperCase(),MINUTE=60000
const isNum = v => typeof v === "number" && Number.isFinite(v)
const first = (...v) => v.find(isNum) ?? null
const sum = xs => xs.length && xs.every(isNum) ? xs.reduce((x,y)=>x+y,0) : null
const mean = xs => isNum(sum(xs)) ? Math.round(sum(xs)/xs.length) : null
const show = v => v == null ? "—" : String(v)
const clean = s => String(s || "").slice(0,70)
const pretty = s => clean(s).replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,s=>s.toUpperCase())
const central="America/Chicago"
const clock=new Intl.DateTimeFormat("en-US",{timeZone:central,hour:"2-digit",hourCycle:"h23"})
const local=new Intl.DateTimeFormat("en-US",{timeZone:central,dateStyle:"short",timeStyle:"medium"})
const dateText = ms => local.format(ms)
function parseTime(t) {
  return Date.parse(String(t).replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/,"$1-$2-$3T$4:$5:$6"))
}
function parsePlayer(p, star) {
  const s = p.stats || p.statistics || {}, b = p.brawler || {}, m = s.modeStat || {}
  const extra = {}
  for (const [k,v] of Object.entries(s)) {
    if (isNum(v) && /^[A-Za-z][A-Za-z0-9_]{0,56}$/.test(k)) extra[k] = v
  }
  return {tag:clean(p.tag), pick:clean(b.name), ban:clean(p.bannedBrawler?.name),
    star:!!star && p.tag===star, power:first(b.power), rating:first(p.rankedElo),
    kills:first(s.kills,s.takedowns), deaths:first(s.deaths,s.defeats),
    damage:first(s.damageDealt), taken:first(s.damageTaken,s.damageReceived),
    healing:first(s.healing,s.healingDone), objective:clean(m.type), value:first(m.value),
    extra}
}
function parseGame(item) {return parseFor(item,TAG)}
function parseFor(item,owner) {
  if(!item||typeof item.battleTime!=="string")return null
  const b=item.battle || {}, t=parseTime(item.battleTime)
  // The API also uses "ranked" for trophy play. Deliberately exclude that ambiguous type.
  if (!["soloRanked","teamRanked"].includes(b.type) || !isNum(t)) return null
  if (!Array.isArray(b.teams) || b.teams.length!==2 || !b.teams.every(s=>Array.isArray(s)&&s.length===3&&s.every(p=>p?.tag&&p.brawler?.name))) return null
  const teams=b.teams.map(side=>side.map(p=>parsePlayer(p,b.starPlayer?.tag)))
  const ours=teams.findIndex(side=>side.some(p=>p.tag===owner))
  if (ours<0) return null
  const byTag=(a,b)=>a.tag.localeCompare(b.tag)
  const me=teams[ours].find(p=>p.tag===owner)
  const roster=[me,...teams[ours].filter(p=>p!==me).sort(byTag),...teams[1-ours].sort(byTag)]
  if (new Set(roster.map(p=>p.tag)).size!==6 || roster.some(p=>!p.tag)) return null
  const mode=pretty(b.mode || item.event?.mode), map=clean(item.event?.map)
  const signature=JSON.stringify([map,mode,b.type,roster.map(p=>[p.tag,p.pick])])
  const result=({victory:"W",defeat:"L",draw:"D"})[b.result]
  if (!result) return null
  return {t,mode,map,queue:b.type,result,seconds:first(b.duration),roster,signature}
}
function merge(old,items) {
  const seen=new Map(old.map(g=>[g.t+g.signature,g]))
  let added=0, skipped=0, revised=0, invalidRanked=0
  for (const item of items) {
    const g=parseGame(item)
    if (!g) {
      skipped++
      if(["soloRanked","teamRanked"].includes(item?.battle?.type))invalidRanked++
      continue
    }
    const key=g.t+g.signature, before=seen.get(key)
    if (!before) {added++;seen.set(key,g);continue}
    // The same battle can reappear with a partial or a more complete scoreboard.
    // Keep previous observations and the one-time lobby lookup across polls.
    g.seconds??=before.seconds
    g.roster.forEach((p,i)=>{
      const prior=before.roster[i]
      for(const k of Object.keys(p))if(p[k]==null||p[k]==="")p[k]=prior[k]
      p.extra={...prior.extra,...p.extra}
      if(!item.battle.starPlayer?.tag)p.star=prior.star
    })
    if (before.lobby!==undefined) g.lobby=before.lobby
    if (before.lobbyChecked) g.lobbyChecked=true
    if (before.scout) g.scout=before.scout
    if (JSON.stringify(before)!==JSON.stringify(g)) {seen.set(key,g);revised++}
  }
  return {games:Array.from(seen.values()).sort((a,b)=>a.t-b.t),added,skipped,revised,invalidRanked}
}
// Trophy battles also consume space in the same log. Remember just a timestamp
// across all modes, never the non-Ranked results or those players' identities.
function checkWindow(cache,items,result,now){
  const old=cache.coverage||{}
  const times=items.map(i=>typeof i?.battleTime==="string"?parseTime(i.battleTime):null).filter(isNum)
  const prior=old.latestAt??cache.games.at(-1)?.t??null
  const newest=times.length?Math.max(...times):null
  const oldest=times.length?Math.min(...times):null
  const full=items.length>=25
  const gap=full&&prior!=null&&oldest>prior&&times.length===items.length
  const coverage={
    received:items.length,skipped:result.skipped,invalidRanked:result.invalidRanked,
    latestAt:Math.max(prior||0,newest||0)||null,
    gaps:(old.gaps||0)+Number(gap),
    lastGap:gap?{after:prior,before:oldest,detectedAt:now}:old.lastGap||null
  }
  // Never treat an empty, stale or malformed response as proof of continuity.
  const overlap=prior!=null&&times.includes(prior)
  const continuity=!times.length?"empty":prior==null?"baseline":gap?"gap":
    newest<prior?"stale":overlap?"overlap":"unconfirmed"
  return {coverage,continuity}
}
function setsOf(games) {
  // Contiguous matching teams and map, in time order. Keep incomplete records separate.
  const sets=[]
  for (const game of games) {
    let s=sets[sets.length-1]
    if (!s || s.done || game.signature!==s.last.signature || game.t-s.last.t>12*MINUTE) {
      s={games:[],w:0,l:0,done:false}
      sets.push(s)
    }
    s.last=game; s.games.push(game)
    if (game.result==="W") s.w++
    if (game.result==="L") s.l++
    s.done=s.w===2 || s.l===2
  }
  return sets
}
function comparison(games) {
  const totals=[0,1,2].map(i=>sum(games.map(g=>g.roster[i].kills)))
  const me=totals[0], pair=sum(totals.slice(1)), team=sum(totals)
  return {me,pair,above:isNum(team)?me>pair:null,share:team>0?Math.round(100*me/team):null}
}
function killLine(games) {
  const c=comparison(games)
  if (c.above===null) return "Incomplete kill stats"
  return "You "+c.me+" · teammates "+c.pair+" combined"+(c.share===null?"":" · "+c.share+"% of team kills")
}
function summary(games) {
  const sets=setsOf(games).filter(s=>s.done)
  const valid=games.filter(g=>comparison([g]).above!==null)
  const ahead=valid.filter(g=>comparison([g]).above)
  const won=sets.filter(s=>s.w===2).length
  return {sets:sets.length,won,loss:sets.length-won,first:sets.filter(s=>s.games[0].result==="W").length,
    sweeps:sets.filter(s=>s.l===2&&s.w===0).length,valid:valid.length,ahead:ahead.length,
    lossesAhead:ahead.filter(g=>g.result==="L").length}
}
function band(t) {
  const h=Number(clock.format(t))
  return ["00–06","06–12","12–18","18–24"][Math.floor(h/6)]
}
function byTime(sets) {
  return ["00–06","06–12","12–18","18–24"].map(slot=>{
    const group=sets.filter(s=>s.done && band(s.games[0].t)===slot)
    const gaps=group.map(s=>s.last.lobby?.gap).filter(isNum)
    return {slot,n:group.length,w:group.filter(s=>s.w===2).length,gap:mean(gaps),samples:gaps.length}
  })
}
function getLobby(game,profiles,now) {
  const pp=game.roster.map(p=>profiles.find(x=>x.tag===p.tag))
  if (pp.some(p=>!p || !isNum(p.rankedElo) || p.rankedElo<=0 || p.rankedSeasonId==null) ||
      new Set(pp.map(p=>p.rankedSeasonId)).size!==1) return null
  const elo=pp.map(p=>p.rankedElo)
  return {at:now,season:pp[0].rankedSeasonId,elo,me:elo[0],allies:mean(elo.slice(1,3)),
    enemies:mean(elo.slice(3)),gap:mean(elo.slice(3))-mean(elo.slice(0,3))}
}
// A lookup is a later snapshot. Keep only the selected Brawler and numeric
// context, in exactly the same order as the saved six-player scoreboard.
function scoutProfile(player,profile,season){
  if(!profile||profile.tag!==player.tag)return null
  const pick=profile.brawlers?.find(b=>b.name?.toUpperCase()===player.pick.toUpperCase())
  const same=season!=null&&season===profile.rankedSeasonId
  return {elo:same&&profile.rankedElo>0?first(profile.rankedElo):null,
    seasonPeak:same?first(profile.highestSeasonRankedElo):null,
    peak:first(profile.highestAllTimeRankedElo),wins:first(profile["3vs3Victories"]),
    trophies:first(pick?.trophies),best:first(pick?.highestTrophies)}
}
function checkLog(set,index,items,at){
  const tag=set.last.roster[index].tag,seen=new Set()
  const sample={at,matched:0,conflicts:0,w:0,l:0,d:0}
  for(const item of items){
    const entry=parseFor(item,tag)
    if(!entry||seen.has(entry.t))continue
    seen.add(entry.t)
    const game=set.games.find(g=>g.t===entry.t)
    if(game){
      // Rebuild both lineups from the owner's perspective, but invert a rival's result.
      const asOwner=parseGame(item)
      const expected=index<3?game.result:({W:"L",L:"W",D:"D"})[game.result]
      if(asOwner?.signature===game.signature&&entry.result===expected)sample.matched++
      else sample.conflicts++
    }else if(entry.t<set.games[0].t)sample[entry.result.toLowerCase()]++
  }
  return sample
}
function exported(games,includeScout=false) {
  return {description:"Ranked game log. First player is me. Next two are teammates, then three opponents. Missing numbers are unknown. Lobby Elo is post-game. Queue label does not prove party size.",
    games:games.map(({signature,roster,scout,...g})=>({...g,...(includeScout&&scout?{scout}:{}),utc:new Date(g.t).toISOString(),local:dateText(g.t),
      roster:roster.map(({tag,...p})=>p)}))}
}
module.exports={TAG,MINUTE,parseGame,merge,checkWindow,setsOf,comparison,killLine,summary,byTime,getLobby,scoutProfile,checkLog,exported}
