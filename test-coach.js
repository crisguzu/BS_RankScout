"use strict"
const test=require("node:test"),assert=require("node:assert/strict")
const fs=require("node:fs"),vm=require("node:vm")
process.env.RANKSCOUT_PLAYER_TAG="#TESTOWNER"
const R=require("./RankedCoach"),S=require("./site")
const make=(sec,result="victory")=>{
  const tags=["#A","#B","#C","#D",R.TAG,"#E"]
  const roster=tags.map((tag,i)=>({tag,brawler:{name:"Pick "+i},bannedBrawler:{name:"Ban "+i},
    stats:{kills:i===4?8:2,deaths:i,damageDealt:1000,healing:0,damageTaken:400,modeStat:{type:"safeDamage",value:0}}}))
  return {battleTime:"20261221T1600"+String(sec).padStart(2,'0')+".000Z",event:{map:"Hot Potato"},
    battle:{mode:"heist",type:"soloRanked",result,duration:80,teams:[roster.slice(0,3),roster.slice(3)]}}
}
const state={message:"Connected",active:true}
test("profile tracks unlocks without storing unrequested fields",()=>{
  const {accountProfile}=require("./server")
  const p={tag:R.TAG,club:{name:"Club",tag:"#SECRET"},highestSeasonRankedElo:5000,"3vs3Victories":99,
    brawlers:[{name:"BO",power:11,trophies:0,starPowers:[],gears:[{name:"Speed"}],hyperCharges:[{name:"Hyper"}]}]}
  const a=accountProfile(p)
  assert.equal(a.seasonPeak,5000);assert.equal(a.wins3v3,99)
  assert.equal(a.roster[0].trophies,0)
  assert.deepEqual(a.roster[0].stars,[]);assert.equal(a.roster[0].gadgets,null)
  assert.deepEqual(a.roster[0].hyper,["Hyper"]);assert.deepEqual(a.roster[0].gears,["Speed"])
  assert.doesNotMatch(JSON.stringify(a),/#/)
  assert.throws(()=>accountProfile({...p,tag:"#OTHER"}))
})
test("chat links can open the home page but cross-site requests cannot read data",()=>{
  const headers={host:"127.0.0.1:8768","sec-fetch-site":"cross-site","sec-fetch-mode":"navigate","sec-fetch-dest":"document"}
  assert.ok(S.allowed({url:"/",method:"GET",headers},null))
  assert.ok(!S.allowed({url:"/api/ranked",method:"GET",headers},null))
  headers["sec-fetch-dest"]="iframe"
  assert.ok(!S.allowed({url:"/",method:"GET",headers},null))
})
test("filters trophy matches, keeps own perspective, distinguishes zero and absent",()=>{
  const row=make(1),g=R.parseGame(row)
  assert.equal(g.t,Date.parse("2026-12-21T16:00:01Z"))
  assert.equal(g.roster[0].tag,R.TAG)
  assert.equal(g.roster[0].value,0)
  assert.deepEqual(R.comparison([g]),{me:8,pair:4,above:true,share:67})
  delete row.battle.teams[1][2].stats.kills
  assert.equal(R.comparison([R.parseGame(row)]).above,null)
  row.battle.type="ranked"
  assert.equal(R.parseGame(row),null)
})
test("deduplicates, orders, separates rematches, preserves partial sets",()=>{
  const a=make(1,"defeat"),b=make(2),c=make(3),d=make(4)
  b.battle.teams[1].reverse()
  const x=R.merge([],[c,d,a,b,c]),y=R.merge(x.games,[c,d,a])
  assert.equal(y.games.length,4);assert.equal(y.added,0)
  assert.equal(R.summary(y.games).sets,1)
  assert.equal(R.summary(y.games).first,0)
  assert.equal(R.setsOf(y.games)[1].done,false)
  assert.ok(!JSON.stringify(R.exported(x.games)).includes(R.TAG))
  assert.equal(R.setsOf([x.games[0],{...x.games[1],t:x.games[0].t+13*60000}]).length,2)
})
test("same-season ratings required",()=>{
  const g=R.parseGame(make(1))
  const p=g.roster.map((r,i)=>({tag:r.tag,rankedElo:i<3?4800:5000,rankedSeasonId:52}))
  assert.equal(R.getLobby(g,p,1).gap,200)
  p[1].rankedSeasonId=51
  assert.equal(R.getLobby(g,p,1),null)
})
test("only the Tailscale owner on the expected host is allowed remotely",()=>{
  const t={BackendState:"Running",Self:{UserID:4,DNSName:"example.test."},User:{4:{LoginName:"owner"}}}
  const r=S.identity(t,{})
  assert.throws(()=>S.identity(t,{TCP:{"8768":{}}}))
  assert.throws(()=>S.identity(t,{Foreground:{existing:{TCP:{"8768":{HTTPS:true}}}}}))
  assert.throws(()=>S.identity(t,{Foreground:{existing:{Web:{[r.host]:{}}}}}))
  assert.deepEqual(S.identity(t,{Foreground:{existing:{TCP:{"8444":{HTTPS:true}}}}}),r)
  const req={headers:{host:r.host,"tailscale-user-login":"owner"}}
  assert.ok(S.allowed(req,r));assert.ok(!S.allowed(req,null))
  req.headers["tailscale-user-login"]="other";assert.ok(!S.allowed(req,r))
  req.headers.host="127.0.0.1:8768";assert.ok(S.allowed(req,null))
  req.headers.origin="https://elsewhere.example";assert.ok(!S.allowed(req,null))
})
test("only UI assets are served, no player tags in report",()=>{
  const h=S.handler({games:[R.parseGame(make(1))],profiles:[]},state,null)
  for(const url of ["/","/style.css","/app.js","/api/ranked","/../server.js","/ranked-local/history.json","/ranked-local/supercell.token","/coach-key.js"]){
    const res={status:200,setHeader(){},writeHead(code){this.status=code},end(v){this.out=v}}
    h({headers:{host:"127.0.0.1:8768"},method:"GET",url},res)
    assert.equal(res.status,["/","/style.css","/app.js","/api/ranked"].includes(url)?200:404)
    if(url==="/api/ranked")assert.ok(!res.out.includes(R.TAG))
  }
})
test("session, review, draft and timing render with real saved data or a blank cache",async()=>{
  const cache=fs.existsSync("ranked-local/history.json")?JSON.parse(fs.readFileSync("ranked-local/history.json")):{games:[R.parseGame(make(1))],profiles:[]}
  for(const c of [cache,{games:[],profiles:[]}]){
    const data=S.view(c,state)
    const elements=new Map()
    const document={querySelectorAll:()=>[],getElementById(id){
      if(!elements.has(id))elements.set(id,{classList:{toggle(){}},innerHTML:""})
      return elements.get(id)
    }}
    const ctx=vm.createContext({location:{hash:""},window:{addEventListener(){}},document,fetch:async()=>({ok:true,json:async()=>data}),setInterval(){}})
    for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(fs.readFileSync("./web/"+f+".js","utf8"),ctx)
    await new Promise(r=>setImmediate(r))
    for(const hash of ["#session","#review","#draft","#timing","#mains","#mains/unknown",...data.groups.map(g=>"#review/"+g.games.at(-1).t)]){
      ctx.location.hash=hash;vm.runInContext("render()",ctx)
      const html=elements.get("body").innerHTML
      assert.ok(html.length>100);assert.doesNotMatch(html,/NaN|undefined|\[object Object\]/)
    }
  }
})
const source=name=>fs.readFileSync("./web/"+name+".js","utf8")
const D=vm.runInNewContext(source("maps")+";\n"+source("draft")+";Draft")
const available=[...new Set(D.indexed.flatMap(m=>Object.keys(m.stats)))].map(n=>n.toUpperCase())
const localModel=fs.existsSync("ranked-local/history.json")?S.view(JSON.parse(fs.readFileSync("ranked-local/history.json")),state):{rank:{ready:available},groups:[]}
test("all 24 maps allow a ban, pick and backup from the local roster in either order",()=>{
  assert.equal(D.indexed.length,24)
  assert.equal(new Set(D.indexed.map(m=>m.slug)).size,24)
  for(const map of D.indexed){
    assert.equal(D.match(map.name)[0],map)
    assert.equal(D.match(map.slug)[0],map)
    for(const first of [false,true]){
      const rec=D.evaluate(map,localModel,first)
      assert.ok(rec.ban && rec.picks.length>=2,map.name)
      assert.ok(rec.bans.every(x=>x.name!==rec.ban.name&&!rec.picks.slice(0,4).includes(x)))
      assert.ok(rec.picks.every(x=>x.ready&&x.name!==rec.ban.name))
      assert.equal(new Set(rec.picks.map(p=>p.name)).size,rec.picks.length)
      const removed=new Set([rec.picks[0].name,rec.picks[1].name])
      const alt=D.evaluate(map,localModel,first,removed,rec.ban.name)
      assert.equal(alt.ban.name,rec.ban.name)
      assert.equal(alt.bans.length,0)
      assert.ok(alt.picks.length>0)
      assert.ok(alt.picks.every(x=>!removed.has(x.name)&&x.name!==alt.ban.name))
    }
  }
  assert.equal(D.match("hp")[0].name,"Hot Potato")
  assert.equal(D.match("OB")[0].name,"Open Business")
  assert.equal(D.match("belles rock")[0].name,"Belle's Rock")
  assert.equal(D.match("td")[0].name,"Triple Dribble")
  assert.equal(D.match("unrecognized").length,0)
})
test("draft weights each set once, protects first pick, handles missing and thin rosters",()=>{
  const map=D.match("Hot Potato")[0]
  const fixture={rank:{ready:["BIBI","NITA","EDGAR"]},groups:[]}
  const a=D.evaluate(map,fixture)
  assert.equal(a.ban.name,"Melodie")
  assert.equal(a.picks[0].name,"Bibi")
  assert.equal(a.picks[1].name,"Nita")
  const game=R.parseGame(make(1));game.roster[0].pick="BIBI"
  fixture.groups.push({done:true,w:0,games:[game,game]},{done:false,w:0,games:[game]})
  const b=D.evaluate(map,fixture)
  assert.equal(b.picks.find(x=>x.name==="Bibi").exact,1)
  assert.ok(b.picks.find(x=>x.name==="Bibi").pickScore<a.picks[0].pickScore)
  const bridge=D.match("bridge too far")[0]
  fixture.rank.ready=["8-BIT","NORI","COLT"]
  assert.equal(D.evaluate(bridge,fixture).ban.name,"8-Bit")
  assert.equal(D.evaluate(bridge,fixture,true).picks[0].name,"8-Bit")
  assert.equal(D.evaluate(bridge,{groups:[],rank:{ready:["8-BIT"]}}).picks[0].name,"8-Bit")
  assert.equal(D.evaluate(bridge,{groups:[]}).picks.length,0)
})
test("keyboard, ban locking and removal work without any live call",async()=>{
  const doc={},element=id=>doc[id]??={value:"",innerHTML:"",focus(){},blur(){},classList:{toggle(){}}}
  const document={getElementById:element,querySelectorAll:()=>[]}
  const ctx=vm.createContext({location:{hash:"#draft"},window:{savedReview:{...localModel,state},addEventListener(){},scrollTo(){}},document})
  for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(source(f),ctx)
  await new Promise(r=>setImmediate(r))
  const click=dataset=>element('draft-board').onclick({target:{closest:()=>({dataset})}})
  const input=element('map-find')
  assert.equal((element("map-grid").innerHTML.match(/class="map-cell"/g)||[]).length,24)
  input.value="hp";input.oninput()
  assert.match(element("map-result").innerHTML,/Hot Potato/)
  click({do:"quick"});click({do:"lock"});click({out:"Bibi"})
  assert.match(element("map-result").innerHTML,/Unlock ban/)
  assert.doesNotMatch(element("map-result").innerHTML,/<b>Bibi<\/b>/)
  click({do:"clear"})
  assert.equal(element("map-find").value,"")
  input.value="nonesuch";input.oninput()
  assert.match(element("map-result").innerHTML,/No map matches/)
  click({map:"bridge-too-far"});click({do:"quick"});click({do:"first"})
  assert.match(element("map-result").innerHTML,/Play<\/small><b>8-Bit/)
})

const {collector,storage}=require("./server")
const path=require("node:path"),os=require("node:os")
test("the saved key survives a new process, stays private and rejects invalid replacements",t=>{
  const {spawnSync}=require("node:child_process")
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"coach-file-test-"))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const script=path.join(root,"coach-key.js")
  fs.copyFileSync(path.join(__dirname,"coach-key.js"),script)
  const key=require(script)
  assert.equal(key.readKey(),"")
  const dummy="test-only."+("a".repeat(560))
  const save=input=>spawnSync(process.execPath,[script],{cwd:root,input,encoding:"utf8"})
  const saved=save(dummy+"\n")
  assert.equal(saved.status,0)
  assert.ok(!(saved.stdout+saved.stderr).includes(dummy))
  assert.equal(fs.statSync(key.keyPath).mode&0o777,0o600)
  assert.equal(fs.statSync(path.dirname(key.keyPath)).mode&0o777,0o700)
  assert.equal(key.readKey(),dummy)
  assert.notEqual(save("invalid key").status,0)
  assert.equal(key.readKey(),dummy)
  assert.equal(save(dummy+"b").status,0)
  assert.equal(key.readKey(),dummy+"b")
  fs.chmodSync(key.keyPath,0o644)
  assert.throws(()=>key.readKey())
  fs.renameSync(key.keyPath,key.keyPath+".other")
  fs.symlinkSync(key.keyPath+".other",key.keyPath)
  assert.throws(()=>key.readKey())
})
function playback(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ranked-replay-"))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const store=storage(root)
  const api={time:Date.parse("2026-12-21T16:01:00Z"),calls:[],items:[],root,store,
    cache:{games:[],profiles:[],updated:null},error:null,missing:null,
    async request(tag,log){
      api.calls.push({at:api.time,tag,log})
      if(api.error && (!api.error.tag||api.error.tag===tag))throw api.error
      if(log)return {items:api.items}
      return {tag,rankedElo:tag===api.missing?null:5100,rankedSeasonId:52,rankedRankName:"MYTHIC II",
        brawlers:[{name:"BIBI",power:11,gears:[{name:"SPEED"}]}]}
    },
    start(){
      api.worker=collector({cache:api.cache,request:api.request,save:store.save,copies:store.copies,status:store.status,
        previous:store.read("status.json",{}),now:()=>api.time,wait:async ms=>{api.time+=ms}})
    },
    async next(){
      api.time=Math.max(api.time,api.worker.state.nextAt||0)
      return api.worker.poll()
    }
  }
  api.start()
  return api
}
function windowItems(start,n){
  return Array.from({length:n},(_,i)=>{
    const item=make(1)
    item.battleTime=new Date(Date.UTC(2026,11,10,0,start+i)).toISOString().replaceAll("-","").replaceAll(":","")
    return item
  }).reverse()
}
test("rolling 25-battle windows keep the complete Ranked archive through overlap, repeats and restart",async t=>{
  const a=playback(t),all=windowItems(0,215).reverse()
  for(let end=25;end<=215;end+=10){
    a.items=all.slice(end-25,end).reverse()
    await a.next()
    assert.equal(a.worker.state.continuity,end===25?"baseline":"overlap")
    assert.equal(a.worker.state.lastPoll.added,end===25?25:10)
    assert.equal(a.cache.games.length,end)
    const version=a.cache.updated
    await a.next()
    assert.equal(a.cache.updated,version)
    assert.equal(a.worker.state.lastPoll.added,0)
    if(end===105){a.cache=a.store.load();a.start()}
  }
  assert.equal(a.cache.coverage.gaps,0)
  assert.equal(new Set(a.cache.games.map(g=>g.t)).size,215)
  assert.equal(a.store.read("report.json").games.length,215)
  assert.equal(a.store.read("history-recovery.json").games.length,215)
  assert.equal(S.view(a.cache,state).groups.length,80)
  assert.equal(S.view(a.cache,state).total,215)
  assert.equal(fs.statSync(path.join(a.root,"history-recovery.json")).mode&0o777,0o600)
})
test("gap detector tracks the whole log even when non-Ranked results fill the window",async t=>{
  const a=playback(t)
  a.items=windowItems(0,25)
  for(const row of a.items)row.battle.type="ranked"
  await a.next()
  assert.equal(a.cache.games.length,0)
  const anchor=a.cache.coverage.latestAt
  a.items=windowItems(24,25)
  a.items.at(-1).battle.type="ranked"
  await a.next()
  assert.equal(a.worker.state.continuity,"overlap")
  assert.equal(a.cache.games.length,24)
  assert.ok(a.cache.coverage.latestAt>anchor)
  const previous=a.cache.coverage.latestAt
  a.items=[];await a.next()
  assert.equal(a.cache.coverage.latestAt,previous)
  a.items=windowItems(0,2)
  await a.next()
  assert.equal(a.worker.state.continuity,"stale")
  assert.equal(a.cache.coverage.latestAt,previous)
  a.items=windowItems(90,25)
  await a.next()
  assert.equal(a.worker.state.continuity,"gap")
  assert.equal(a.cache.coverage.lastGap.after,previous)
  assert.equal(a.cache.games.length,51)
  a.cache=a.store.load();a.start();await a.next()
  assert.equal(a.cache.coverage.gaps,1)
  assert.equal(a.worker.state.continuity,"overlap")
  assert.equal(a.cache.games.length,51)
})
test("damaged primary history recovers from the private copy and both being unreadable fails closed",async t=>{
  const a=playback(t)
  a.items=windowItems(0,5)
  await a.next()
  const primary=path.join(a.root,"history.json")
  fs.writeFileSync(primary,"{")
  a.cache=a.store.load()
  assert.ok(a.cache.recoveredAt)
  assert.equal(a.cache.games.length,5)
  a.start();await a.next()
  assert.equal(a.store.read("history.json").games.length,5)
  for(const file of [primary,path.join(a.root,"history-recovery.json")])fs.writeFileSync(file,"{")
  assert.throws(()=>a.store.load(),/Unreadable/)
})
test("offline export errors do not undo the archive, and the export is retried",async t=>{
  const a=playback(t)
  const file=path.join(a.root,"Draft.html")
  fs.mkdirSync(file)
  a.items=windowItems(0,1)
  await a.next()
  assert.equal(a.cache.games.length,1)
  assert.deepEqual(a.worker.state.copyErrors,["offline pages"])
  fs.rmdirSync(file)
  await a.next()
  assert.deepEqual(a.worker.state.copyErrors,[])
  assert.ok(fs.statSync(file).isFile())
})
test("a live set updates the site and files, deduplicates and resumes after a restart",async t=>{
  const a=playback(t)
  const one=make(1,"defeat"),two=make(2),three=make(3),other=make(4)
  other.battle.type="ranked"
  a.items=[one,other]
  await Promise.all([a.next(),a.next()])
  assert.equal(a.calls.filter(c=>c.log).length,1)
  assert.equal(a.cache.games.length,1)
  assert.equal(a.cache.coverage.skipped,1)
  assert.equal(a.worker.state.interval,15000)
  assert.equal(a.cache.account.roster[0].gears[0],"SPEED")
  const version=a.cache.updated
  await a.next()
  assert.equal(a.cache.updated,version)
  a.items=[two,one,other]
  await a.next()
  assert.equal(R.setsOf(a.cache.games)[0].done,false)
  a.items=[three,two,one,other]
  await a.next()
  assert.equal(a.cache.games.length,3)
  assert.equal(R.summary(a.cache.games).won,1)
  assert.equal(a.cache.games.at(-1).lobby.enemies,5100)
  assert.equal(a.cache.games.at(-1).lobby.gap,0)
  assert.equal(a.calls.filter(c=>c.tag!==R.TAG&&!c.log).length,5)
  assert.ok(a.calls.slice(1).every((c,i)=>c.at-a.calls[i].at>=2500))
  assert.equal(a.store.read("report.json").games.length,3)
  assert.ok(!JSON.stringify(a.store.read("report.json")).includes(R.TAG))
  for(const name of ["Draft.html","Review.html"]){
    const page=fs.readFileSync(path.join(a.root,name),"utf8")
    assert.match(page,/"total":3/)
    assert.match(page,/"enemies":5100/)
    assert.match(page,/<title>[^<]*RankScout/)
    assert.match(page,/src="\.\.\/web\/brand\/scout-logo\.png"/)
    assert.match(page,/href="\.\.\/web\/brand\/scout-icon-180\.png"/)
    assert.doesNotMatch(page,/"\/brand\//)
    assert.doesNotMatch(page,/"tag":"#A"/)
  }
  a.cache=a.store.read("history.json")
  a.start()
  await a.next()
  assert.equal(a.cache.games.length,3)
  assert.equal(a.calls.filter(c=>c.tag!==R.TAG&&!c.log).length,5)
  a.time+=21*R.MINUTE
  await a.next()
  assert.equal(a.worker.state.interval,60000)
  a.items=[make(5)]
  await a.next()
  assert.equal(a.worker.state.interval,15000)
  assert.equal(a.cache.games.length,4)
  const read=url=>{
    const res={setHeader(){},writeHead(s){this.status=s},end(v){this.out=v}}
    S.handler(a.cache,a.worker.state,null)({headers:{host:"127.0.0.1:8768"},method:"GET",url},res)
    return JSON.parse(res.out)
  }
  const info=read("/api/status"),full=read("/api/ranked")
  assert.equal(info.updated,full.updated);assert.equal(full.total,4)
  assert.equal(info.state.checkedAt,a.worker.state.checkedAt)
  assert.equal(info.groups,undefined)
})
test("a late scoreboard fills only missing stats and missing Elo is sampled once",async t=>{
  const a=playback(t)
  const first=make(1),second=make(2)
  delete first.battle.teams[1][1].stats.kills
  a.items=[first,second];a.missing="#A"
  await a.next()
  assert.equal(a.cache.games.at(-1).lobby,null)
  assert.equal(a.cache.games[0].roster[0].kills,null)
  const late=make(1)
  delete late.battle.teams[1][1].stats.damageDealt
  a.items=[second,late]
  await a.next()
  assert.equal(a.cache.games[0].roster[0].kills,8)
  assert.equal(a.cache.games[0].roster[0].damage,1000)
  assert.equal(a.cache.games.at(-1).lobbyChecked,true)
  assert.equal(a.calls.filter(c=>c.tag!==R.TAG&&!c.log).length,5)
  assert.equal(a.cache.games.length,2)
})
test("rate limits survive restart, a failed profile never loses a game, auth errors stop requests",async t=>{
  const a=playback(t)
  a.items=[make(1),make(2)]
  a.error={code:429,delay:"375",tag:"#A"}
  assert.equal(await a.next(),375000)
  assert.equal(a.worker.state.phase,"limited")
  assert.equal(a.store.read("history.json").games.length,2)
  const count=a.calls.length
  a.start()
  assert.equal(await a.worker.poll(),375000)
  assert.equal(a.calls.length,count)
  a.error=null;await a.next()
  assert.equal(a.worker.state.phase,"watching")
  assert.ok(a.cache.games.at(-1).lobby)
  a.error={code:"ENOTFOUND"}
  const check=a.worker.state.checkedAt
  assert.equal(await a.next(),30000)
  assert.equal(a.worker.state.checkedAt,check)
  a.error={code:403}
  assert.equal(await a.next(),null)
  assert.equal(a.worker.state.active,false)
  const stopped=a.calls.length
  await a.next()
  assert.equal(a.calls.length,stopped)
})
test("the dashboard polls only lightweight status until a change and keeps a live draft",async()=>{
  const doc={},el=id=>doc[id]??={value:"",innerHTML:"",focus(){},blur(){},classList:{toggle(){}}}
  const document={getElementById:el,querySelectorAll:()=>[],querySelector:q=>q==="#draft-board"?doc["draft-board"]:null}
  const logs=[],s={phase:"watching",message:"Connected",interval:15000,checkedAt:Date.now(),nextAt:Date.now()+15000}
  let version=1
  const fetch=async url=>{logs.push(url);return {ok:true,json:async()=>url==="/api/status"?{state:s,updated:version}:{...localModel,state:s,updated:version}}}
  const ctx=vm.createContext({location:{hash:"#draft/hot-potato"},window:{addEventListener(){},scrollTo(){}},document,fetch,setInterval(){}})
  for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(source(f),ctx)
  await new Promise(r=>setImmediate(r))
  assert.match(el("status").textContent,/Watching · 15s/)
  el("draft-board").onclick({target:{closest:()=>({dataset:{do:"quick"}})}})
  el("draft-board").onclick({target:{closest:()=>({dataset:{do:"lock"}})}})
  await vm.runInContext("reload()",ctx)
  assert.deepEqual(logs,["/api/ranked","/api/status"])
  version++
  await vm.runInContext("reload()",ctx)
  assert.deepEqual(logs.slice(-2),["/api/status","/api/ranked"])
  assert.match(el("map-result").innerHTML,/Hot Potato/)
  assert.match(el("map-result").innerHTML,/Unlock ban/)
})

test("ten-set practice uses decided sets, keeps game order and omits stale seasons",()=>{
  const ctx=vm.createContext({window:{addEventListener(){}},location:{hash:""},document:{},fetch:()=>new Promise(()=>{}),setInterval(){}})
  for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(source(f),ctx)
  const set=(w,l,first,t)=>({done:w===2||l===2,w,l,games:[{result:first,t,map:"Test"}]})
  const sample=[set(1,0,"W",6),set(1,2,"L",5),set(2,0,"W",4),set(0,2,"L",3),set(0,2,"L",2),set(1,2,"L",1)]
  const plan=ctx.openerPlan(sample)
  assert.equal(plan.n,5);assert.equal(plan.wins,1);assert.equal(plan.sweeps,2)
  assert.equal(plan.summary,"You won 0 of 4 sets after losing game one.")
  assert.match(plan.html,/Win 4 of the next 5 openers/)
  assert.match(plan.html,/Avoid another 0–2/)
  assert.ok(plan.html.indexOf('#review/1')<plan.html.indexOf('#review/5'))
  assert.doesNotMatch(plan.html,/#review\/6/)
  const rolled=ctx.openerPlan([...Array(10).fill(set(2,0,"W",8)),...sample])
  assert.equal(rolled.n,10);assert.equal(rolled.wins,10);assert.equal(rolled.sweeps,0)
  assert.match(rolled.html,/Both targets met/)
  vm.runInContext("data={rank:{at:5,elo:4993,season:52},profiles:[{at:2,elo:5068,season:51}]}",ctx)
  assert.equal(ctx.eloTrend(),"")
  vm.runInContext("data.profiles.push({at:3,elo:5068,season:52})",ctx)
  assert.match(ctx.eloTrend(),/-75 Elo/)
})
test("review keeps gem carriers per game, reports sample age and declines incomplete comparisons",()=>{
  const ctx=vm.createContext({window:{addEventListener(){}},location:{hash:""},document:{},fetch:()=>new Promise(()=>{}),setInterval(){}})
  for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(source(f),ctx)
  const rows=[make(1,"defeat"),make(2),make(3,"defeat")].map((row,i)=>{
    row.battle.mode="gemGrab";row.event.map="Gem Fort"
    row.battle.teams.flat().forEach((p,j)=>{
      p.stats.modeStat={type:"gemsHeld",value:j===0?[18,0,2][i]:j===1?[0,0,10][i]:j===4?[2,11,0][i]:0}
    })
    row.battle.teams[0][0].brawler.name="GALE <test>"
    row.battle.teams[0][1].brawler.name="JANET"
    return R.parseGame(row)
  })
  rows[2].lobby={at:rows[2].t+66*60000,me:4993,allies:5162,enemies:5262,gap:156}
  const model=S.view({games:rows,profiles:[],rank:{ready:["BOLT","MR. P"]}},state)
  ctx.model=model
  vm.runInContext("data=model",ctx)
  const s=model.groups[0],html=ctx.review()
  assert.equal(ctx.objective(s),"")
  assert.match(html,/GALE &lt;test&gt; · 18/);assert.match(html,/JANET · 10/)
  assert.match(html,/Sampled 66 min/);assert.match(html,/\+156 rival Elo/)
  assert.match(html,/#draft\/gem-fort/);assert.doesNotMatch(html,/<test>/)
  s.games[0].roster[3].value=null
  assert.doesNotMatch(ctx.tip(s),/18 gems/)
  s.games[0].roster[0].damage=null
  assert.match(ctx.review(),/Damage<\/td><td>—/)
  for(const g of s.games){
    g.mode="Heist"
    g.roster.forEach(p=>{p.objective="safeDamage";p.value=1000})
  }
  assert.match(ctx.gameEvidence(s),/3,000/)
  s.games[0].roster[3].value=null
  assert.equal(ctx.gameEvidence(s),"")
})

test("Ranked maps, game modes, equipment badges and shortlists have valid local PNGs",()=>{
  const catalog=require("./web/catalog"),{valid,validBadge}=require("./sync-assets")
  const norm=s=>s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"")
  const ids=new Set()
  function check(entry){
    assert.ok(entry&&!entry.missing)
    assert.match(String(entry.id),/^\d{8}$/)
    if(ids.has(entry.id))return
    ids.add(entry.id)
    const bytes=fs.readFileSync(path.join(__dirname,"web/art",entry.id+".png"))
    assert.ok(/^23/.test(entry.id)?validBadge(bytes,entry.id):valid(bytes),String(entry.id))
  }
  for(const m of D.indexed){
    check(catalog.maps[m.slug]);check(catalog.modes[m.mode])
    for(const name of Object.keys(m.stats))check(catalog.brawlers[norm(name)])
  }
  assert.equal(catalog.maps["gem-fort"].id,15000010)
  assert.equal(catalog.brawlers.thunderfrogs.id,16000111)
  for(const b of Object.values(catalog.brawlers)){
    if(!b.missing)check(b)
    for(const a of Object.values(b.abilities))check(a)
    if(b.hyper)check(b.hyper)
  }
  for(const gear of Object.values(catalog.gears))if(!gear.missing)check(gear)
})
test("brawler details show current equipment IDs only for unlocked items",()=>{
  const ctx=simulate({groups:[]})
  const upgrades=vm.runInContext("Art.upgrades",ctx)
  const gale={name:"GALE",stars:["FREEZING SNOW"],gadgets:["NORTH WIND WALL"],hyper:["RAGING BLIZZARD"]}
  const html=upgrades(gale)
  assert.match(html,/23000277\.png\?v=2"[^>]*>NORTH WIND WALL/)
  assert.match(html,/23000229\.png\?v=2"[^>]*>FREEZING SNOW/)
  assert.match(html,/23000756\.png\?v=2"[^>]*>RAGING BLIZZARD/)
  assert.doesNotMatch(html,/23000407\.png/)
  assert.doesNotMatch(upgrades({...gale,hyper:[]}),/23000756\.png/)
  assert.doesNotMatch(upgrades({...gale,hyper:null}),/23000756\.png/)
  assert.match(upgrades({name:"THUNDER FROGS",hyper:["TRIPLE THE TRICKS"]}),/23001500\.png/)
  assert.match(upgrades({name:"UNKNOWN",hyper:["NEW POWER"]}),/>NEW POWER</)
  ctx.window.savedReview=true
  assert.match(upgrades(gale),/src="\.\.\/web\/art\/23000756\.png"/)
})
test("public artwork uses private access controls and offline pages use local paths",()=>{
  const remote={host:"sample.test:8768",owner:"owner"}
  const handle=S.handler({games:[],profiles:[]},state,remote)
  const read=(url,login)=>{
    const res={status:200,headers:{},writeHead(code){this.status=code},setHeader(k,v){this.headers[k]=v},end(v){this.body=v}}
    handle({method:"GET",url,headers:{host:remote.host,"tailscale-user-login":login}},res)
    return res
  }
  const url="/art/15000010.png",image=read(url,"owner")
  const logo=read("/ranked.webp","owner")
  assert.equal(logo.headers["Content-Type"],"image/webp")
  assert.equal(logo.body.subarray(8,12).toString(),"WEBP")
  assert.equal(read("/ranked.webp","other").status,403)
  assert.equal(read("/art/58000013.png","owner").headers["Content-Type"],"image/png")
  assert.equal(read("/art/58000013.png","other").status,403)
  assert.equal(read("/ranked.webp/../site.js","owner").status,404)
  for(const [name,w,h] of [["logo",768,199],["icon-64",64,64],["icon-180",180,180],["icon-512",512,512]]){
    const file="/brand/scout-"+name+".png",asset=read(file,"owner")
    assert.equal(read(file,"other").status,403)
    assert.equal(asset.headers["Content-Type"],"image/png")
    assert.match(asset.headers["Cache-Control"],/^private/)
    assert.ok(require("./sync-assets").valid(asset.body))
    assert.equal(asset.body.readUInt32BE(16),w)
    assert.equal(asset.body.readUInt32BE(20),h)
  }
  assert.equal(read("/brand/../site.js","owner").status,404)
  assert.equal(read("/ranked-local/player-tag.txt","owner").status,404)
  assert.equal(read(url,"other").status,403)
  assert.equal(read("/art/15000010.png.txt","owner").status,404)
  assert.equal(image.status,200);assert.equal(image.headers["Content-Type"],"image/png")
  assert.match(image.headers["Cache-Control"],/^private/)
  assert.ok(require("./sync-assets").valid(image.body))
  const badge="/art/23000229.png?v=2"
  assert.equal(read(badge,"other").status,403)
  assert.equal(read(badge+"&file=foo","owner").status,404)
  assert.equal(read("/art/../23000229.png?v=2","owner").status,404)
  assert.deepEqual(read(badge,"owner").body,read("/art/23000229.png","owner").body)
  assert.ok(require("./sync-assets").validBadge(read(badge,"owner").body,23000229))
  const ctx=vm.createContext({document:{},window:{savedReview:true}})
  vm.runInContext(source("maps")+";\n"+source("catalog")+";\n"+source("art")+";\nconst esc=String",ctx)
  assert.match(vm.runInContext("Art.face('Mr. P')",ctx),/src="\.\.\/web\/art\/16\d{6}\.png"/)
  assert.equal(vm.runInContext("Art.face('unknown pick')",ctx),"")
  assert.match(vm.runInContext("Art.preview(Art.findMap('Gem Fort'))",ctx),/data-preview="gem-fort"/)
})

test("other profiles and logs verify the actual six picks without exposing other battles",async t=>{
  const a=playback(t)
  a.items=[make(1),make(2)]
  await a.next()
  const set=R.setsOf(a.cache.games)[0],g=set.last
  const player=g.roster[3]
  const opponent={tag:player.tag,rankedSeasonId:52,rankedElo:5300,highestSeasonRankedElo:5700,
    highestAllTimeRankedElo:7800,"3vs3Victories":456,name:"private",brawlers:[{name:player.pick,trophies:610,highestTrophies:820}]}
  assert.deepEqual(R.scoutProfile(player,opponent,52),{elo:5300,seasonPeak:5700,peak:7800,wins:456,trophies:610,best:820})
  assert.equal(R.scoutProfile(player,opponent,51).elo,null)
  assert.equal(R.scoutProfile(player,{...opponent,tag:"#OTHER"},52),null)
  const rows=[make(0),make(0),make(1,"defeat"),make(2,"defeat"),make(3)]
  assert.deepEqual(R.checkLog(set,3,rows,123),{at:123,matched:2,conflicts:0,w:1,l:0,d:0})
  assert.equal(R.checkLog(set,3,[make(2)],123).conflicts,1)
  assert.equal(R.checkLog(set,1,[make(2)],123).matched,1)
  rows[2].event.map="Unknown"
  assert.equal(R.checkLog(set,3,[rows[2]],123).matched,0)
  await a.next()
  assert.equal(a.cache.games.at(-1).scout.logs.length,4)
  a.start()
  await a.next();await a.next()
  assert.equal(a.calls.filter(c=>c.tag!==R.TAG&&c.log).length,5)
  assert.equal(a.calls.filter(c=>c.tag!==R.TAG&&!c.log).length,5)
  assert.equal(a.cache.games.at(-1).scout.logs.length,6)
  assert.ok(!JSON.stringify(R.exported(a.cache.games)).includes("scout"))
  const v=S.view(a.cache,state)
  assert.equal(v.groups[0].games.at(-1).scout.players.length,6)
  assert.doesNotMatch(JSON.stringify(v),/"tag":|#A"/)
  assert.ok(!JSON.stringify(v).includes(R.TAG))
})

const L=require("./web/lineup")
const fort=D.indexed.find(m=>m.slug==="gem-fort")
function sampleSet(){
  const games=[make(1,"defeat"),make(2,"defeat")].map(R.parseGame)
  for(const g of games){
    g.mode="Gem Grab";g.map="Gem Fort"
    g.roster.forEach((p,i)=>{
      p.pick=["BO","EDGAR","SPIKE","JANET","STARR NOVA","GALE"][i]
      p.ban=["GRIFF","BULL","R-T","GRIFF","EMZ","SURGE"][i]
      p.objective="gemsHeld";p.value=i===3?10:0
    })
  }
  const g=games.at(-1)
  g.scout={at:g.t+3000,season:52,players:[{elo:5000},null,null,{elo:5140},null,null],
    logs:[{matched:2},null,{matched:0,w:0,l:0,d:0},{matched:2,w:4,l:2,d:0},{matched:1,conflicts:1,w:25,l:0,d:0}]}
  return S.view({games,profiles:[],rank:{ready:["BO","MR. P","CHUCK","GRIFF","EDGAR"]}},state)
}
function simulate(model,storage=new Map()){
  const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  const ctx=vm.createContext({model,window:{addEventListener(){},sessionStorage},location:{hash:""},document:{},fetch:()=>new Promise(()=>{}),setInterval(){}})
  for(const f of ["maps","catalog","art","evidence","lineup","loadouts","board","draft","app"])vm.runInContext(source(f),ctx)
  vm.runInContext("data=model;this.board=Board;this.draft=Draft",ctx)
  return ctx
}
test("first pick alternates in pairs and every team seat has one turn",()=>{
  for(const first of [false,true])for(let seat=0;seat<3;seat++){
    const turns=L.turns(first,seat)
    const numbers=first?[1,4,5]:[2,3,6]
    assert.deepEqual(turns.filter(t=>t.ally).map(t=>t.number),numbers)
    assert.deepEqual(turns.filter(t=>t.me).map(t=>t.number),[numbers[seat]])
  }
})
test("map ranking survives an exhausted shortlist, honors bans and ignores unsampled matchups",()=>{
  const all=L.pool.map(x=>x.name)
  assert.equal(new Set(all.map(L.key)).size,all.length)
  assert.ok(all.length>100)
  const catalog=require("./web/catalog")
  for(const name of all)assert.ok(fs.existsSync("web/art/"+catalog.brawlers[L.key(name)].id+".png"),name)
  for(const map of D.indexed){
    const bans=Object.keys(map.stats),blocked=new Set(bans.map(L.key))
    const names=all.filter(x=>!blocked.has(L.key(x)))
    const allies=names.slice(0,2),rivals=names.slice(2,5)
    const {picks}=L.rank(map,{rank:{ready:all}},{bans,allies,rivals})
    assert.equal(picks.length,names.length-5)
    assert.ok(picks.every(p=>!blocked.has(p.id)&&!allies.includes(p.name)&&!rivals.includes(p.name)))
    assert.ok(picks.filter(p=>p.n>0&&p.wr<=100&&p.wr>=0).length>65)
  }
  assert.equal(L.matchup("Bo","Unknown"),null)
  const pair=L.matchup("Mr. P","Janet"),inverse=L.matchup("Janet","Mr. P")
  assert.equal(pair.wr+inverse.wr,100);assert.ok(pair.delta>0&&inverse.delta<0)
})
test("hindsight excludes the selected set and later results from personal form",()=>{
  const model=sampleSet(),s=model.groups[0]
  const shifted=t=>({...s,games:s.games.map(g=>({...g,t:g.t+t}))})
  const one=L.retrospective(fort,model,s)
  assert.equal(one.actual.here,0)
  assert.equal(one.duplicated,true)
  assert.ok(one.picks.every(p=>["bo","mrp","chuck"].includes(p.id)))
  assert.ok(one.other.id!=="bo")
  model.groups.unshift(shifted(3000))
  assert.equal(L.retrospective(fort,model,s).actual.score,one.actual.score)
  model.groups.push(shifted(-3000))
  const extra=L.retrospective(fort,model,s)
  assert.equal(extra.actual.here,1)
  assert.ok(extra.actual.score<one.actual.score)
  model.rank.ready=[]
  assert.equal(L.retrospective(fort,model,s).other,undefined)
})
test("six ban slots permit a cross-team duplicate, block taken picks and restore after refresh",()=>{
  const storage=new Map(),model=sampleSet(),{board}=simulate(model,storage)
  board.open(fort.slug)
  assert.ok(board.act({seat:"2"}))
  assert.equal(board.choices(fort,board.current(),"r-t")[0].name,"R-T")
  assert.equal(board.choices(fort,board.current(),"mr p")[0].name,"Mr. P")
  assert.ok(board.choices(fort,board.current(),"controller").some(b=>b.name==="Bo"))
  assert.ok(board.act({entry:"griff"}))
  assert.ok(!board.act({entry:"griff"}))
  for(const entry of ["bull","rt","griff","emz","surge"])assert.ok(board.act({entry}))
  assert.equal(board.current().at,6)
  assert.ok(!board.act({entry:"rt"}))
  assert.ok(board.act({entry:"janet"}))
  assert.ok(!board.act({entry:"janet"}))
  for(const entry of ["edgar","spike","starrnova","gale"])assert.ok(board.act({entry}))
  assert.equal(board.current().at,11)
  const info=board.context(board.current())
  assert.deepEqual([...info.allies],["Edgar","Spike"])
  assert.deepEqual([...info.rivals],["Janet","Starr Nova","Gale"])
  assert.ok(!board.act({entry:"shelly"}))
  assert.ok(board.act({entry:"mrp"}))
  assert.equal(simulate(model,storage).board.current().at,12)
  assert.ok(board.act({action:"undo"}))
  assert.equal(board.current().at,11)
  assert.ok(board.act({turn:"10"}))
  board.act({action:"clear-slot"})
  assert.equal(board.current().slots[10],"")
  board.act({action:"reset"})
  board.act({side:"us"})
  board.act({action:"picks"})
  assert.equal(board.current().at,6)
  assert.ok(board.act({entry:"bo"}))
  board.act({action:"skip"})
  assert.equal(board.current().at,8)
  const [k,text]=[...storage][0]
  storage.set(k,JSON.stringify({...JSON.parse(text),time:0}))
  assert.equal(simulate(model,storage).board.current().slug,"")
})
test("practice keeps live selections separate and player review distinguishes absent, partial and conflicting checks",()=>{
  const model=sampleSet(),storage=new Map(),ctx=simulate(model,storage)
  ctx.draft.base("hot-potato")
  ctx.board.act({entry:"bull"})
  const saved=storage.get("ranked-board-v1")
  ctx.draft.base(fort.slug,model.groups[0])
  assert.equal(ctx.board.current().at,11)
  assert.equal(ctx.board.current().slots.filter(Boolean).length,11)
  assert.match(ctx.board.boardHTML(fort,model),/simulated order/)
  ctx.board.act({entry:"mrp"})
  assert.equal(storage.get("ranked-board-v1"),saved)
  ctx.draft.base()
  assert.equal(ctx.board.current().slug,"hot-potato")
  assert.equal(ctx.board.current().slots[0],"Bull")
  const html=ctx.review()
  for(const pattern of [/1\/5 logs confirm/,/Conflict/,/No overlap/,/Unavailable/,/Unchecked/,/4–2–0/,/5,140 Elo/,/Try this lineup/,/Both teams banned Griff/])assert.match(html,pattern)
  assert.doesNotMatch(html,/25–0–0|0–0–0|undefined|NaN/)
  const g=model.groups[0].games.at(-1)
  delete g.scout
  assert.match(ctx.review(),/No player lookups/)
})

test("the first screen shows the live pick for every map without recommending the same Brawler as a ban",()=>{
  const model={rank:{ready:L.pool.map(b=>b.name)},groups:[]}
  const {board}=simulate(model)
  for(const m of D.indexed){
    board.open(m.slug)
    const {picks,bans}=board.plan(m,model,board.current())
    assert.equal(picks[0].name,L.rank(m,model).picks[0].name)
    assert.ok(bans.length>0,m.slug)
    assert.ok(!bans.some(b=>picks.some(p=>p.id===L.key(b.name))))
  }
  board.open(fort.slug)
  const html=board.boardHTML(fort,model)
  assert.match(html,/Recommended for you/)
  assert.match(html,/Banned <span>0\/6/)
  assert.match(html,/Picked <span>0\/6/)
  assert.match(html,/Choose your ban/)
  assert.doesNotMatch(html,/<button class="rec-tile/)
  const initial=board.plan(fort,model,board.current()).picks[0]
  board.act({entry:initial.id})
  assert.ok(!board.plan(fort,model,board.current()).picks.some(p=>p.id===initial.id))
  board.act({action:"undo"})
  assert.equal(board.plan(fort,model,board.current()).picks[0].id,initial.id)
})
test("pick #4 follows an ally and two enemies, replaces taken options and activates the right buttons",()=>{
  const model={rank:{ready:L.pool.map(b=>b.name)},groups:[]}
  const {board}=simulate(model),html=()=>board.boardHTML(fort,model)
  const best=()=>board.plan(fort,model,board.current()).picks[0].id
  board.open(fort.slug,true)
  board.act({seat:"1"})
  for(const entry of ["griff","bull","rt","alli","emz","surge"])assert.ok(board.act({entry}))
  assert.match(html(),/Enter ally pick #1/)
  board.act({entry:"spike"})
  assert.match(html(),/Enter enemy pick #2/)
  const first=best()
  board.act({entry:first})
  assert.match(html(),/Enter enemy pick #3/)
  assert.doesNotMatch(html(),/<button class="rec-tile/)
  const second=best()
  assert.notEqual(first,second)
  board.act({entry:second})
  const third=best()
  assert.ok(![first,second].includes(third))
  const current=html()
  assert.match(current,/Banned <span>6\/6/)
  assert.match(current,/Picked <span>3\/6/)
  assert.match(current,/Your turn · Pick #4/)
  assert.ok(current.includes('<button class="rec-tile lead" data-entry="'+third+'"'))
  assert.deepEqual([...current.matchAll(/<strong>#(\d)<\/strong> (You|Ally|Enemy)/g)].map(m=>m[1]+m[2]),
    ["1Ally","4You","5Ally","2Enemy","3Enemy","6Enemy"])
  assert.ok(board.act({entry:third}))
  assert.match(html(),/Enter ally pick #5/)
  assert.match(html(),/You picked/)
  assert.doesNotMatch(html(),/<button class="rec-tile/)
})

test("one tap on any pick number sets both teams without changing the ban or turn",()=>{
  const model=sampleSet(),{board}=simulate(model)
  board.open(fort.slug)
  assert.ok(board.act({entry:"griff"}))
  for(let n=1;n<=6;n++){
    assert.ok(board.act({position:String(n)}))
    const x=board.current()
    assert.equal(x.first,[1,4,5].includes(n))
    assert.equal(L.turns(x.first,x.seat)[n-1].me,true)
    assert.equal(x.slots[0],"Griff")
    assert.equal(x.at,1)
  }
  assert.ok(!board.act({position:"7"}))
})

test("class grid keeps all portraits in place as selections become unavailable",()=>{
  const model=sampleSet(),{board}=simulate(model)
  board.open(fort.slug)
  const grid=()=>board.boardHTML(fort,model).split('id="picker"')[1]
  const ids=()=>[...grid().matchAll(/data-entry="([^"]+)"/g)].map(m=>m[1])
  const original=ids()
  assert.equal(new Set(original).size,L.pool.length)
  assert.equal(grid().match(/class="class-group"/g).length,7)
  assert.ok(board.act({class:"1"}))
  assert.ok(board.choices(fort,board.current(),"").every(b=>b.role==="Assassin"))
  assert.ok(board.act({entry:"griff"}))
  board.act({action:"picks"})
  board.act({entry:"lou"})
  assert.deepEqual(ids(),original)
  assert.match(grid(),/data-entry="griff" disabled aria-label="Griff · Banned"/)
  assert.match(grid(),/data-entry="lou" disabled aria-label="Lou · Picked"/)
  assert.match(grid(),/data-entry="surge" disabled aria-label="Surge · Not P11"/)
  assert.ok(board.choices(fort,board.current(),"thrower").some(b=>b.name==="Sprout"))
})

test("matchup directions complement each other and teammate samples work both ways",()=>{
  const e=require("./web/evidence")
  for(const [a,row] of Object.entries(e.vs))for(const b of Object.keys(row)){
    const p=L.matchup(a,b),q=L.matchup(b,a)
    assert.ok(p.n>=200&&p.n===q.n&&p.wr+q.wr===100)
    assert.ok(Math.abs(p.delta+q.delta)<1e-8)
  }
  for(const [a,row] of Object.entries(e.pairs))for(const b of Object.keys(row)){
    const p=L.duo(a,b),q=L.duo(b,a)
    assert.ok(p.n>=200&&p.n===q.n&&p.wr===q.wr&&p.delta>=0&&p.delta<=1.6)
  }
  assert.equal(L.duo("Bo","Unknown"),null)
})

test("Dueling Beetles replay hides later picks and distinguishes counters from teammates",()=>{
  const model=sampleSet(),s=model.groups[0],m=D.indexed.find(m=>m.slug==="dueling-beetles")
  model.rank.ready=["BO","EMZ","SURGE","CHUCK","SHELLY","FANG","MR. P","CHESTER","SPIKE","KENJI","LOU","SPROUT","NITA"]
  for(const game of s.games){
    game.map=m.name
    game.roster.forEach((p,i)=>{
      p.pick=["FANG","EMZ","BO","SPROUT","LOU","KENJI"][i]
      p.ban=["GRIFF","TICK","CORDELIUS","BIBI","EDGAR","GRIFF"][i]
    })
  }
  const {board}=simulate(model)
  board.open(fort.slug)
  board.act({entry:"gale"})
  board.practice(m,s,"254103")
  const x=board.current(),info=board.context(x)
  assert.equal(x.at,10)
  assert.deepEqual([...x.slots],["Griff","Cordelius","Tick","Griff","Edgar","Bibi","Bo","Kenji","Lou","Emz","",""])
  const {picks}=board.plan(m,model,x)
  assert.deepEqual(Array.from(picks,p=>[p.name,p.label]),[["Surge","Best pick"],["Shelly","vs Kenji"],["Chuck","With Bo"]])
  assert.match(L.reasons(picks[0]).join(" "),/Bo and Emz from Kenji/)
  assert.ok(!picks.some(p=>p.fit.duels.some(d=>d.name==="Sprout")))
  const rank=o=>L.rank(m,model,{before:x.before,bans:info.bans,...o}).picks
  assert.equal(rank({})[0].name,"Chuck")
  const swapped=rank({allies:info.rivals,rivals:info.allies})
  assert.equal(swapped[0].name,"Chuck")
  assert.deepEqual(rank(info).map(p=>p.id).sort(),swapped.map(p=>p.id).sort())
  assert.equal(rank({allies:info.allies,rivals:["Piper","Brock"]})[0].name,"Chuck")
  board.practice(m,s,"254103","4")
  assert.equal(board.current().at,9)
  assert.ok(board.current().slots.slice(9).every(n=>!n))
  assert.match(board.boardHTML(m,model),/Suggest to ally #4/)
  board.practice(m,s,"254103","plan")
  assert.equal(board.current().at,12)
  assert.deepEqual([...board.current().slots.slice(6)],["Bo","Kenji","Lou","Emz","Fang","Sprout"])
  assert.match(board.boardHTML(m,model),/Game plan · Fang/)
  board.practice(m,s,"012345")
  assert.equal(board.current().at,11)
  assert.equal(board.current().ordered,undefined)
  board.resume()
  assert.equal(board.current().slots[0],"Gale")
})

test("ally suggestions respond to the lineup, protect the player's top choice and use the full pool",()=>{
  const m=D.indexed.find(m=>m.slug==="dueling-beetles"),model={rank:{ready:["CHUCK"]},groups:[]}
  const {board}=simulate(model),plan=()=>board.plan(m,model,board.current())
  board.open(m.slug)
  board.act({position:"5"})
  for(const entry of ["griff","cordelius","tick","griff","edgar","bibi","bo"])assert.ok(board.act({entry}))
  assert.equal(plan().teammate.length,0)
  board.act({entry:"kenji"})
  board.act({entry:"lou"})
  const first=plan()
  assert.equal(first.reserve.name,"Chuck")
  assert.equal(first.teammate[0].name,"Surge")
  assert.ok(first.teammate.every(p=>!board.current().slots.includes(p.name)&&p.id!=="chuck"&&p.n>=200))
  assert.ok(board.act({entry:first.teammate[0].id}))
  assert.equal(plan().teammate.length,0)
  assert.equal(plan().picks[0].name,"Chuck")
  for(let i=0;i<3;i++)board.act({action:"undo"})
  board.act({entry:"piper"})
  board.act({entry:"brock"})
  assert.equal(plan().teammate[0].name,"Kenji")
  board.act({entry:"emz"})
  board.act({entry:"chuck"})
  board.act({turn:"9"})
  const edited=plan()
  assert.equal(edited.reserve,null)
  assert.ok(edited.teammate.every(p=>p.name!=="Chuck"))
  assert.deepEqual([...edited.teammate[0].fit.duels].map(d=>d.name).sort(),["Brock","Piper"])
})

test("final plan requires all picks, survives edits and distinguishes team rates from missing data",()=>{
  const model=sampleSet(),{board}=simulate(model)
  const html=()=>board.boardHTML(fort,model)
  board.open(fort.slug,true)
  board.act({action:"picks"})
  for(const entry of ["bo","janet","starrnova","edgar","spike"])assert.ok(board.act({entry}))
  board.act({action:"skip"})
  assert.doesNotMatch(html(),/class="game-plan"/)
  assert.match(html(),/Picks missing/)
  board.act({turn:"11"})
  assert.ok(board.act({entry:"gale"}))
  assert.match(html(),/Game plan · Bo/)
  assert.equal(html().match(/<td[ >]/g).length,9)
  assert.doesNotMatch(html(),/undefined|NaN|class="ally-panel"|id="picker"/)
  board.act({action:"undo"})
  assert.match(html(),/Enter enemy pick #6/)
  board.practice(fort,model.groups[0],"plan")
  assert.match(html(),/Game plan · Bo/)
  board.resume()
  assert.equal(board.current().at,11)
  assert.match(simulate(model).review(),/View game plan/)
  const p=L.opening("Surge",["Bo","Emz"],["Kenji","Lou","Sprout"])
  assert.deepEqual(p.order,[0,1,2])
  assert.equal(p.target,"Kenji")
  assert.equal(p.partner,"Bo")
  assert.equal(p.threat,"Sprout")
  assert.equal(p.rows[0][0].n,9529)
  const missing=L.opening("Surge",["Bo","Emz"],["Unknown","Lou","Sprout"])
  assert.equal(missing.order,null)
  assert.equal(missing.rows[0][0],null)
})

test("all Ranked game plans link four tips to landmarks inside the corresponding map",()=>{
  const model=sampleSet(),{board}=simulate(model),catalog=require("./web/catalog")
  for(const m of D.indexed){
    const html=board.previewPlan(m,"gale,elprimo,bo,bull,chester,rosa")
    assert.ok(html.includes('data-preview="'+m.slug+'"'))
    assert.ok(html.includes('/art/'+catalog.maps[m.slug].id+'.png'))
    assert.match(html,/class="plan-terrain"|class="asset plan-terrain"/)
    assert.ok(html.includes("Expand map"))
    assert.deepEqual([...html.matchAll(/data-spot="(\d)"/g)].map(r=>r[1]),["0","1","2","3"])
    const markers=[...html.matchAll(/data-pin="(\d)" transform="translate\((\d+) (\d+)\)"><circle class="spot-edge" r="(\d+)"/g)]
    assert.equal(markers.length,4,m.slug)
    markers.forEach((match,i)=>{
      const [pin,x,y,r]=match.slice(1).map(Number)
      assert.equal(pin,i)
      assert.ok(x>r&&y>r&&x+r<230&&y+r<350,m.slug)
    })
    assert.doesNotMatch(html,/NaN|undefined|data-action="undo"/)
  }
})

test("the Gale example and live draft share the map without changing the saved draft",()=>{
  const model=sampleSet(),m=D.indexed.find(m=>m.slug==="hard-rock-mine")
  model.rank.ready.push("GALE")
  const storage=new Map(),{board}=simulate(model,storage)
  board.open(m.slug,true)
  board.act({action:"picks"})
  for(const entry of ["gale","bull","chester","elprimo","bo"])assert.ok(board.act({entry}))
  assert.doesNotMatch(board.boardHTML(m,model),/class="plan-guide"/)
  const saved=storage.get("ranked-board-v1")
  const preview=board.previewPlan(m,"gale,elprimo,bo,bull,chester,rosa")
  assert.match(preview,/Example · Gem Grab/)
  for(const bad of ["gale,bo","gale,elprimo,bo,bull,chester,gale","gale,elprimo,bo,bull,chester,unknown",undefined])
    assert.equal(board.previewPlan(m,bad),"")
  assert.equal(storage.get("ranked-board-v1"),saved)
  assert.equal(board.current().at,11)
  assert.ok(board.act({entry:"rosa"}))
  const html=board.boardHTML(m,model)
  for(const page of [preview,html]){
    assert.match(page,/Game plan · Gale/)
    assert.match(page,/Open against.*Bull.*Left bush exit.*Watch.*Chester.*Upper grass.*Help.*El Primo.*Right of the mine.*Objective.*Gem mine/)
    assert.match(page,/data-pin="3" transform="translate\(115 175\)"/)
  }
  board.act({action:"undo"})
  assert.doesNotMatch(board.boardHTML(m,model),/class="plan-guide"/)
})

function mainSet(pick,results,map="Open Business",foe="LOU"){
  const games=Array.from(results,(result,i)=>{
    const g=R.parseGame(make(i,({W:"victory",L:"defeat",D:"draw"})[result]))
    g.mode="Hot Zone";g.map=map
    g.roster.forEach((r,j)=>{
      r.pick=[pick,"EMZ","BO",foe,"GALE","CLANCY"][j]
      r.objective="hotZoneTime";r.value=result==="W"?24:8
    })
    return g
  })
  const w=games.filter(g=>g.result==="W").length,l=games.filter(g=>g.result==="L").length
  return {games,w,l,done:w===2||l===2,comparison:R.comparison(games)}
}
test("My stats counts own games, completed sets and distinct meetings separately",()=>{
  const groups=[mainSet("BULL","WW"),mainSet("FANG","LL"),mainSet("Fang","LWL","Dueling Beetles"),mainSet("BULL","D")]
  for(const g of groups[2].games){
    g.roster[4].pick="SPROUT"
    g.roster[5].pick="KENJI"
  }
  const ctx=simulate({groups,history:[{pick:"Doug",score:"WW"}]})
  const M=vm.runInContext("Mains",ctx),profiles=M.analyze(groups)
  assert.deepEqual(Array.from(profiles,p=>p.name),["Fang","Bull"])
  const [fang,bull]=profiles
  assert.equal(fang.games.length,5);assert.equal(fang.sets.length,2)
  assert.equal(fang.wins,1);assert.equal(fang.losses,4)
  assert.equal(fang.kd,"2.00");assert.equal(fang.dpm,750)
  assert.equal(bull.games.length,3);assert.equal(bull.draws,1);assert.equal(bull.sets.length,1)
  assert.equal(M.encounters(fang,true).find(x=>x.name==="Lou").sets.length,2)
  assert.equal(M.encounters(bull,false).find(x=>x.name==="Bo").sets.length,1)
  const html=M.render("fang")
  assert.match(html,/24<\/b> in 1 win.*8<\/b> in 4 losses/)
  assert.match(html,/Consider banning Lou/)
  assert.match(html,/0–2 against Lou/)
  assert.doesNotMatch(html,/Doug|undefined|NaN|#A/)
  assert.match(M.render("bull"),/2–0–1/)
  assert.ok(M.publicMaps(fang).every(x=>x.row[2]>=1000))
  assert.equal(M.publicMaps(fang).length,3)
  assert.doesNotMatch(M.render("bull"),/Consider banning/)
})
test("My stats preserves zeros, skips incomplete team shares and avoids false rates",()=>{
  const s=mainSet("FANG","DW")
  s.games[0].seconds=null
  s.games[0].roster[1].kills=null
  for(const g of s.games){
    g.roster[0].deaths=0
    g.roster[0].damage=0
  }
  const ctx=simulate({groups:[s]}),M=vm.runInContext("Mains",ctx)
  const [p]=M.analyze([s]),kills=M.share(p.games,"kills")
  assert.equal(p.damage,0);assert.equal(p.dpm,null);assert.equal(p.kd,"—")
  assert.equal(kills.n,1);assert.equal(kills.own,8);assert.equal(kills.total,12);assert.equal(kills.rate,"67%")
  assert.equal(M.share(p.games,"healing").rate,"—")
  assert.equal(p.sets.length,0);assert.equal(M.focus(p),null)
  const html=M.render()
  assert.match(html,/1 partial set/)
  assert.doesNotMatch(html,/Opponents you faced|Infinity|NaN|undefined/)
  s.games[0].seconds=40;s.games[1].seconds=80
  s.games[0].roster[0].damage=900
  assert.equal(M.analyze([s])[0].dpm,450)
})
test("My stats keeps a selected Brawler outside the first four and links back to the scoreboard",()=>{
  const groups=["BULL","SURGE","GRIFF","PIPER","FANG"].map(n=>mainSet(n,"LL"))
  const ctx=simulate({groups}),M=vm.runInContext("Mains",ctx)
  const html=M.render("fang")
  assert.equal(html.match(/class="main-choice"/g).length,4)
  assert.match(html,/href="#mains\/fang" aria-current="page"/)
  assert.match(html,/id="main-choice"/)
  assert.match(html,/href="#review\/\d+"/)
  assert.doesNotMatch(html,/Consider banning/)
})

const Gear=require("./web/loadouts")
test("game plan chooses unlocked Star Powers and Gadgets from map and final lineup",()=>{
  const gale={name:"GALE",stars:["BLUSTERY BLOW","FREEZING SNOW"],gadgets:["NORTH WIND WALL","TWISTER"]}
  const account={roster:[gale]}
  const plan=rivals=>L.opening("Gale",["El Primo","Bo"],rivals)
  const bull=plan(["Bull","Chester","Rosa"]),ranged=plan(["Piper","Brock","Sprout"])
  const mine=D.indexed.find(m=>m.slug==="hard-rock-mine")
  const antiRush=Gear.recommend(mine,bull,account)
  assert.equal(antiRush.stars.name,"FREEZING SNOW")
  assert.equal(antiRush.gadgets.name,"TWISTER")
  assert.match(antiRush.gadgets.why,/Bull/)
  assert.equal(Gear.recommend(mine,ranged,account).gadgets.name,"NORTH WIND WALL")
  assert.equal(Gear.recommend(fort,ranged,account).stars.name,"BLUSTERY BLOW")
  const ctx=simulate({groups:[],account})
  const preview=()=>ctx.board.previewPlan(mine,"gale,elprimo,bo,bull,chester,rosa")
  const html=preview()
  assert.match(html,/Star Power.*Freezing Snow.*Gadget.*Twister/)
  assert.equal(html.match(/asset equip-icon/g).length,2)
  assert.match(html,/src="\/art\/23000229\.png\?v=2".*Freezing Snow/)
  assert.match(html,/src="\/art\/23000407\.png\?v=2".*Twister/)
  ctx.window.savedReview=true
  const offline=preview()
  assert.match(offline,/src="\.\.\/web\/art\/23000229\.png"/)
  assert.match(offline,/src="\.\.\/web\/art\/23000407\.png"/)
  assert.ok(html.indexOf('class="equip"')<html.indexOf('class="plan-guide"'))
  const available={roster:[{...gale,stars:["BLUSTERY BLOW"],gadgets:[]}]}
  assert.equal(Gear.recommend(mine,bull,available).stars.source,"only")
  assert.equal(Gear.recommend(mine,bull,available).gadgets.name,null)
  assert.equal(Gear.recommend(mine,bull).stars.name,null)
  assert.equal(Gear.recommend(mine,bull,{roster:[]}).gadgets.name,null)
})
test("loadout fallbacks follow public item IDs, never assume unverified ownership",()=>{
  const account={roster:[{name:"RICO",stars:["SUPER BOUNCY","ROBO RETREAT"],gadgets:["MULTIBALL LAUNCHER","MULTIBALL"]}]}
  const p=L.opening("Rico",["Carl","Bo"],["Bull","Gale","Piper"])
  const a=Gear.recommend(fort,p,account)
  account.roster[0].stars.reverse()
  account.roster[0].gadgets.reverse()
  assert.deepEqual(Gear.recommend(fort,p,account),a)
  for(const slot of ["stars","gadgets"]){
    assert.equal(a[slot].source,"public")
    assert.ok(a[slot].n>=1000&&a[slot].rate>0&&a[slot].rate<=100)
    assert.ok(fs.existsSync("web/art/"+a[slot].icon.id+".png"))
  }
  account.roster[0].stars=["UNKNOWN A","UNKNOWN B"]
  assert.equal(Gear.recommend(fort,p,account).stars.name,null)
})
test("Session identifies an unconfirmed window and retains an earlier possible gap",()=>{
  const ctx=simulate(sampleSet())
  const html=vm.runInContext('collectionInfo({active:true,checkedAt:1,continuity:"overlap",lastPoll:{added:0},coverage:{received:25,skipped:11,gaps:1,lastGap:{after:1,before:2}}})',ctx)
  assert.match(html,/Overlapping log confirmed/)
  assert.match(html,/Possible gap between/)
  assert.match(html,/25 battles returned · 14 Ranked · 0 new/)
})

test("Session follows every rank boundary and renders the actual tier, next goal and peaks",()=>{
  const rank={tier:"MYTHIC II",elo:5033,season:52,peak:7195}
  const ctx=simulate({rank,account:{seasonPeak:5183},groups:[]})
  const catalog=require("./web/catalog")
  assert.equal(catalog.ranks.length,22)
  for(const [i,r] of catalog.ranks.entries()){
    assert.equal(ctx.rankAt(r.min).level.name,r.name)
    assert.equal(ctx.rankAt(r.min-1).level?.name,catalog.ranks[i-1]?.name)
    assert.ok(require("./sync-assets").valid(fs.readFileSync("web/art/"+r.id+".png")))
  }
  const html=ctx.rankBanner()
  assert.match(html,/rank-mythic.*58000013\.png.*Mythic II.*5,033 Elo/)
  assert.match(html,/467 Elo.*Mythic III.*5,500.*max="500" value="33"/)
  assert.match(html,/Season peak.*5,183.*All-time peak.*Legendary II · 7,195/)
  Object.assign(rank,{tier:"Pro",elo:12000})
  assert.match(ctx.rankBanner(),/rank-pro.*Highest tier reached/)
  assert.doesNotMatch(ctx.rankBanner(),/progress|NaN|undefined/)
  ctx.window.savedReview=true
  Object.assign(rank,{tier:null,elo:6000})
  assert.match(ctx.rankBanner(),/rank-legendary.*\.\.\/web\/art\/58000015.png/)
  rank.elo=null
  assert.match(ctx.rankBanner(),/Waiting for your Ranked profile/)
})

test("Picks only is per tab and skips to the proper first turn, leaving bans editable",()=>{
  const storage=new Map(),model=sampleSet(),{board}=simulate(model,storage)
  board.toggleBans()
  board.open(fort.slug,true)
  const html=()=>board.boardHTML(fort,model)
  assert.equal(board.current().at,6)
  assert.match(html(),/Add bans/)
  assert.match(html(),/Your turn · Pick #1/)
  assert.doesNotMatch(html(),/class="seat [^"]*ban-slot/)
  board.act({position:"4"})
  assert.ok(board.act({entry:"bull"}))
  assert.equal(board.current().at,7)
  const resumed=simulate(model,storage).board
  assert.ok(resumed.picksOnly())
  assert.equal(resumed.current().at,7)
  assert.ok(!simulate(model).board.picksOnly())
  board.act({turn:"0"})
  assert.match(html(),/Skip bans/)
  assert.ok(board.act({entry:"griff"}))
  assert.match(html(),/Skip rest/)
  board.act({action:"picks"})
  assert.equal(board.current().at,7)
  assert.equal(board.current().slots[0],"Griff")
  assert.equal(board.current().slots[6],"Bull")
  assert.equal(board.act({entry:"griff"}),false)
  board.act({action:"undo"})
  assert.equal(board.current().at,1)
  board.toggleBans()
  board.act({action:"reset"})
  assert.equal(board.current().at,0)
})

test("Brawlers separates game records, draws and public map samples, with the same order as Draft",()=>{
  const groups=[mainSet("BULL","WW"),mainSet("FANG","LL"),mainSet("Fang","LWL","Dueling Beetles"),mainSet("BULL","D")]
  const roster=L.pool.map((b,i)=>({name:b.name,power:b.name==="Shelly"?9:11,trophies:i}))
  const model={groups,account:{roster},rank:{ready:roster.filter(x=>x.power===11).map(x=>x.name)}}
  const ctx=simulate(model),art=vm.runInContext("Art",ctx)
  const played=art.compareRoster({played:true}).rows
  assert.deepEqual(Array.from(played,x=>[x.id,x.games,x.p.wins,x.p.losses,x.p.draws]),[["fang",5,1,4,0],["bull",3,2,0,1]])
  assert.ok(played.every(x=>x.best.row[2]>=1000))
  assert.match(art.tiles(),/1W · 4L.*2W · 0L · 1D/)
  assert.match(art.tiles(),/href="#mains\/fang"/)
  assert.match(art.tiles(),/href="#draft\//)
  assert.equal(art.compareRoster({ready:true,query:"shelly"}).rows.length,0)
  assert.equal(art.compareRoster({query:"bo"}).rows[0].id,"bo")
  assert.equal(art.compareRoster({played:true,map:"dueling-beetles"}).rows[0].games,3)
  for(const m of D.indexed){
    const rows=art.compareRoster({map:m.slug,sort:"fit",ready:true}).rows
    const picks=L.rank(m,model).picks
    assert.deepEqual(Array.from(rows,x=>x.id),picks.map(p=>p.id),m.name)
  }
})
