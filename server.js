"use strict"
const fs=require('node:fs'),path=require('node:path'),https=require('node:https')
const {TAG,MINUTE,merge,checkWindow,setsOf,getLobby,scoutProfile,checkLog,exported}=require('./RankedCoach')
const dir=path.join(__dirname,'ranked-local')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const {snapshot,atomic}=require("./snapshot")
const {readKey,valid}=require("./coach-key")
function apiRequest(token,tag,log=false){
  if(!/^#[A-Z0-9]+$/.test(tag)) throw Error("Unexpected tag")
  return new Promise((resolve,reject)=>{
    const req=https.get({hostname:"api.brawlstars.com",family:4,
      path:"/v1/players/"+encodeURIComponent(tag)+(log?"/battlelog":""),
      headers:{Authorization:"Bearer "+token,Accept:"application/json"}},res=>{
      if(res.statusCode!==200){
        res.resume()
        return reject(Object.assign(Error('Supercell HTTP '+res.statusCode),
          {code:res.statusCode,delay:res.headers['retry-after']}))
      }
      let body=''
      res.setEncoding('utf8')
      res.on('data',s=>{body+=s;if(body.length>4000000)req.destroy(Error('Response too large'))})
      res.on('error',reject)
      res.on('end',()=>{try{resolve(JSON.parse(body))}catch{reject(Error('Invalid response'))}})
    })
    req.setTimeout(15000,()=>req.destroy(Error('Timeout')))
    req.on('error',reject)
  })
}
// Keep only the owner's public progression. Missing arrays and empty arrays
// mean different things (unknown vs. no unlocks).
function accountProfile(p){
  if(p.tag!==TAG)throw Error("Unexpected tag")
  const number=v=>Number.isFinite(v)?v:null
  const names=a=>Array.isArray(a)?a.map(x=>x?.name).filter(n=>typeof n==="string"):null
  const roster=Array.isArray(p.brawlers)?p.brawlers.filter(b=>typeof b?.name==="string").map(b=>({
    name:b.name,power:number(b.power),trophies:number(b.trophies),peak:number(b.highestTrophies),
    gadgets:names(b.gadgets),stars:names(b.starPowers),gears:names(b.gears),hyper:names(b.hyperCharges)
  })):null
  return {seasonPeak:number(p.highestSeasonRankedElo),trophies:number(p.trophies),
    peakTrophies:number(p.highestTrophies),wins3v3:number(p["3vs3Victories"]),
    club:typeof p.club?.name==="string"?p.club.name:null,roster}
}
const FAST=15000, IDLE=MINUTE, WINDOW=20*MINUTE, SPACING=2500
function storage(root=dir){
  function read(name,fallback){
    const p=path.join(root,name)
    return fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):fallback
  }
  const write=(name,obj,durable=false)=>atomic(path.join(root,name),JSON.stringify(obj,null,2),durable)
  const primary="history.json",backup="history-recovery.json"
  function load(){
    // A missing or broken primary must not silently start an empty archive.
    for(const name of [primary,backup]){
      if(!fs.existsSync(path.join(root,name)))continue
      let c
      try{c=read(name)}catch(err){if(!(err instanceof SyntaxError))throw err}
      if(!Array.isArray(c?.games)||!c.games.every(g=>g?.signature&&Number.isFinite(g.t)&&g.roster?.length===6))continue
      if(name===backup){
        c.recoveredAt=Date.now()
        write(primary,c,true)
      }else if(!fs.existsSync(path.join(root,backup)))write(backup,c,true)
      return c
    }
    if([primary,backup].some(name=>fs.existsSync(path.join(root,name))))throw Error("Unreadable Ranked archive")
    return {games:[],rank:null,updated:null,profiles:[]}
  }
  function save(cache){
    write(primary,cache,true)
    // The primary is now durable. Do not roll back the in-memory archive if a
    // secondary export fails. Retry these writes on the next successful check.
    return copies(cache)
  }
  function copies(cache){
    const failed=[]
    try{write(backup,cache,true)}catch{failed.push("recovery copy")}
    try{write('report.json',{...exported(cache.games),rank:cache.rank,updated:cache.updated})}catch{failed.push("report")}
    try{snapshot(cache,root)}catch{failed.push("offline pages")}
    return failed
  }
  return {read,load,save,copies,status:state=>write('status.json',state)}
}
// The service is the only poller. A browser can watch or disconnect at any time.
function collector({cache,request,save,copies,status,previous={},now=Date.now,wait=sleep}){
  let lastCall=-Infinity,fastUntil=now()+WINDOW,running=null,failures=0
  const state={phase:request?"starting":"offline",active:!!request,checkedAt:previous.checkedAt??null,nextAt:null,
    lastAddedAt:previous.lastAddedAt,lastAddedCount:previous.lastAddedCount,
    coverage:cache.coverage,copyErrors:previous.copyErrors||[],recoveredAt:cache.recoveredAt,
    message:request?"Checking Supercell…":"Offline · saved games only"}
  if(request && previous.phase==="limited" && previous.nextAt>now()){
    Object.assign(state,{phase:"limited",nextAt:previous.nextAt,message:"Supercell rate limit · waiting to retry."})
  }
  function publish(fields){
    Object.assign(state,fields,{time:now()})
    status({...state})
  }
  function commit(fields){
    const next={...cache,...fields,updated:Math.max(now(),(cache.updated||0)+1)}
    state.copyErrors=save(next)||[]
    Object.assign(cache,next)
  }
  async function get(tag,log=false){
    const delay=lastCall+SPACING-now()
    if(delay>0)await wait(delay)
    lastCall=now()
    return request(tag,log)
  }
  function watching(started){
    const interval=now()<fastUntil?FAST:IDLE
    publish({phase:"watching",interval,nextAt:Math.max(started+interval,lastCall+SPACING),
      message:"Connected · "+cache.games.length+" Ranked games saved"})
  }
  async function cycle(){
    const started=now()
    if(!state.active)return null
    if(state.nextAt>started)return state.nextAt-started
    let stage="battle log"
    try{
      const data=await get(TAG,true)
      if(!Array.isArray(data.items))throw Error("Unexpected API format")
      const result=merge(cache.games,data.items)
      const types=[...new Set(data.items.map(i=>i?.battle?.type).filter(Boolean))].sort()
      const {coverage,continuity}=checkWindow(cache,data.items,result,now())
      const hasChanges=result.added||result.revised
      stage="local files"
      if(hasChanges||JSON.stringify(coverage)!==JSON.stringify(cache.coverage)||
        JSON.stringify(types)!==JSON.stringify(cache.types)){
        commit({games:result.games,types,coverage,profilePending:!!(cache.profilePending||result.added)})
      }else if(state.copyErrors.length&&copies)state.copyErrors=copies(cache)
      // Publish the game before slower profile lookups. A failed lookup must never drop a result.
      state.checkedAt=now()
      state.coverage=coverage
      state.continuity=continuity
      state.lastPoll={added:result.added,revised:result.revised}
      if(result.added){
        fastUntil=now()+WINDOW
        state.lastAddedAt=now()
        state.lastAddedCount=result.added
      }
      watching(started)
      // Work backwards through recent completed sets, at most one lobby per cycle.
      const recent=setsOf(cache.games).reverse().filter(s=>s.done&&now()-s.last.t>=0&&now()-s.last.t<6*60*MINUTE)
      const set=recent.find(s=>!s.last.scout)
      const g=set?.last
      if(g || cache.profilePending || !cache.rank || !cache.account || now()-cache.rank.at>=15*MINUTE){
        stage="account"
        const p=await get(TAG)
        const account=accountProfile(p)
        if(!account.roster)throw Error("Incomplete profile")
        const rank={at:now(),elo:p.rankedElo??null,tier:p.rankedRankName??null,
          peak:p.highestAllTimeRankedElo??null,season:p.rankedSeasonId??null,
          ready:account.roster.filter(b=>b.power===11).map(b=>b.name)}
        const profiles=cache.profiles||[],last=profiles.at(-1)
        const record=cache.profilePending || last?.elo!==rank.elo || last?.season!==rank.season
        stage="local files"
        commit({account,rank,profilePending:false,profiles:record?
          [...profiles,{at:rank.at,elo:rank.elo,season:rank.season}]:profiles})
        if(g){
          stage="lobby"
          const people=[p]
          for(const player of g.roster.slice(1)){
            try{
              const other=await get(player.tag)
              if(other.tag===player.tag)people.push(other)
            }catch(e){
              if(e.code===404)continue
              throw e
            }
          }
          const lobby=g.lobby||getLobby(g,people,now())
          const season=lobby?.season??p.rankedSeasonId??null
          const scout={at:now(),season,players:g.roster.map(player=>
            scoutProfile(player,people.find(x=>x.tag===player.tag),season)),
            logs:[checkLog(set,0,data.items,now())]}
          stage="local files"
          commit({games:cache.games.map(game=>game===g?{...g,lobby,lobbyChecked:true,scout}:game)})
        }
        watching(started)
      }
      // Check other players only between primary syncs. Never save their raw logs.
      if(!g){
        const pending=recent.find(s=>s.last.scout?.logs.length<6)
        if(pending){
          const target=pending.last,logs=target.scout.logs.slice()
          stage="lobby"
          for(let count=0;count<3&&logs.length<6&&now()+SPACING<state.nextAt;count++){
            const index=logs.length
            try{
              const other=await get(target.roster[index].tag,true)
              logs.push(Array.isArray(other?.items)?checkLog(pending,index,other.items,now()):null)
            }catch(e){
              if(e.code!==404)throw e
              logs.push(null)
            }
          }
          if(logs.length>target.scout.logs.length){
            stage="local files"
            commit({games:cache.games.map(game=>game===target?{...target,scout:{...target.scout,logs}}:game)})
          }
          watching(started)
        }
      }
      failures=0
    }catch(e){
      if([401,403].includes(e.code)){
        publish({phase:"auth",active:false,nextAt:null,message:"Supercell rejected access ("+e.code+"). Check your key and the Mac’s allowed IP, then restart."})
        return null
      }
      if(e.code===429){
        const retry=Number(e.delay)*1000||Date.parse(e.delay)-now()||0
        const delay=Math.max(5*MINUTE,retry)
        publish({phase:"limited",nextAt:now()+delay,message:"Supercell rate limit · waiting to retry."})
      }else{
        const delay=stage==="lobby"?MINUTE:Math.min(5*MINUTE,30000*2**Math.min(failures++,4))
        publish({phase:"retry",nextAt:now()+delay,
          message:"Could not update "+stage+(e.code==="ENOTFOUND"?" · DNS failed.":".")+" Saved results are still available."})
      }
    }
    return Math.max(0,state.nextAt-now())
  }
  function poll(){
    if(!running)running=cycle().finally(()=>{running=null})
    return running
  }
  return {state,poll}
}
async function start(token,followFile=false){
  process.umask(0o077)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if(!/^#[A-Z0-9]+$/.test(TAG))throw Error("Set up ranked-local/player-tag.txt first.")
  const store=storage()
  const cache=store.load()
  if(cache.games.some(g=>g.roster[0]?.tag!==TAG))throw Error("This archive belongs to another player. Check ranked-local/player-tag.txt.")
  let lastMessage="",previous=store.read("status.json",{})
  const live={}
  function status(s){
    if(s.message!==lastMessage){console.log(new Date().toISOString(),s.message);lastMessage=s.message}
    Object.assign(live,s)
    store.status(s)
    previous=s
  }
  function makeWorker(key){
    const worker=collector({cache,request:key?(tag,log)=>apiRequest(key,tag,log):null,
      save:store.save,copies:store.copies,previous,status})
    for(const field of Object.keys(live))delete live[field]
    status({...worker.state,time:Date.now()})
    return worker
  }
  // Reserve the port before writing status or contacting Supercell.
  await require("./site").start(cache,live)
  if(followFile)token=readKey()
  let worker=makeWorker(token)
  if(cache.updated){
    worker.state.copyErrors=store.copies(cache)
    status({...worker.state,time:Date.now()})
  }
  // A save over SSH can activate the existing service without rebinding either port.
  for(;;){
    const delay=await worker.poll()
    if(delay==null && !followFile)break
    await sleep(Math.min(delay??2000,2147483647))
    if(followFile){
      const next=readKey()
      if(next!==token){
        token=next
        worker=makeWorker(token)
      }
    }
  }
}
if(require.main===module){
  const followFile=process.argv[2]==="--saved"
  let key=followFile?"":fs.readFileSync(0,'utf8').trim()
  if(key && !valid(key)){
    console.error('Unexpected key format. No request sent.')
    process.exit(1)
  }
  start(key,followFile).catch(e=>{
    console.error(e.message?.includes("player-tag.txt")?e.message:'Cannot run collector. Check the port, saved key permissions and local data directory.',e.code||'')
    process.exit(1)
  })
  key=''
}
module.exports={apiRequest,accountProfile,collector,storage}
