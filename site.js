"use strict"
const fs=require("node:fs"),http=require("node:http"),path=require("node:path")
const {spawn,execFile}=require("node:child_process")
const run=require("node:util").promisify(execFile)
const {exported,summary,setsOf,byTime,comparison}=require("./RankedCoach")
const PORT=8768
const bin='/Applications/Tailscale.app/Contents/MacOS/Tailscale'
const assets=new Map([["/maps.js",["maps.js","text/javascript"]],["/draft.js",["draft.js","text/javascript"]],["/",["index.html","text/html"]],["/app.js",["app.js","text/javascript"]],["/style.css",["style.css","text/css"]]])
for(const name of ["art.js","catalog.js","evidence.js","lineup.js","loadouts.js","board.js"])assets.set("/"+name,[name,"text/javascript"])
assets.set("/ranked.webp",["ranked.webp","image/webp"])
for(const name of ["scout-logo","scout-icon-64","scout-icon-180","scout-icon-512"]){
  const file="brand/"+name+".png"
  assets.set("/"+file,[file,"image/png"])
}
function identity(t,config){
  const owner=t.User?.[String(t.Self?.UserID)]?.LoginName
  const dns=t.Self?.DNSName?.replace(/\.$/,"")
  if(t.BackendState!=="Running" || !owner || !dns) throw Error("No Tailscale identity")
  const host=dns+":"+PORT
  const routes=[config,...Object.values(config?.Foreground||{})]
  if(routes.some(r=>r?.TCP?.[PORT] || r?.Web?.[host] || r?.AllowFunnel?.[host])) throw Error("Tailscale port busy")
  return {host,owner}
}
function allowed(req,remote){
  const host=req.headers.host
  if(remote){
    if(host!==remote.host || req.headers["tailscale-user-login"]!==remote.owner)return false
  }else if(!["localhost:"+PORT,"127.0.0.1:"+PORT].includes(host))return false
  const origin=(remote?"https://":"http://")+host
  // A link from a different site may open the home page in its own tab.
  // Fetches and embedded frames still require a trusted origin.
  const navigation=req.method==="GET" && req.url==="/" && req.headers["sec-fetch-mode"]==="navigate" &&
    req.headers["sec-fetch-dest"]==="document"
  return (!req.headers.origin || req.headers.origin===origin) && (req.headers["sec-fetch-site"]!=="cross-site" || navigation)
}
function view(cache,state) {
  const games=cache.games || []
  const sets=setsOf(games).slice(-80)
  const window=sets.flatMap(s=>s.games)
  const safe=exported(window,true).games
  let i=0
  const groups=sets.map(s=>({done:s.done,w:s.w,l:s.l,comparison:comparison(s.games),
    games:s.games.map(g=>({...safe[i++],comparison:comparison([g])}))})).reverse()
  const legacy=path.join(__dirname,"ranked-snapshots.csv")
  const records=fs.existsSync(legacy)?fs.readFileSync(legacy,"utf8").trim().split(/\r?\n/).slice(1):[]
  const history=records.map(row=>{const [snapshot,mode,map,pick,team,enemy,score]=row.split(",")
    return {snapshot,mode,map,pick,team,enemy,score}})
  return {state,updated:cache.updated,rank:cache.rank,account:cache.account,coverage:cache.coverage,
    profiles:cache.profiles.slice(-100),history,groups,total:games.length,
    stats:summary(window),last:summary(window.slice(-10)),hours:byTime(sets)}
}
function handler(cache,state,remote){
  return (req,res)=>{
    res.setHeader("X-Content-Type-Options","nosniff")
    res.setHeader("Cache-Control","no-store")
    res.setHeader("Referrer-Policy","no-referrer")
    res.setHeader("Content-Security-Policy","default-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    if(!allowed(req,remote)){res.writeHead(403);res.end();return}
    if(req.method!=="GET"){res.writeHead(405);res.end();return}
    try{
      if(req.url==="/api/ranked"||req.url==="/api/status"){
        const data=JSON.stringify(req.url==="/api/status"?{state,updated:cache.updated}:view(cache,state))
        res.setHeader("Content-Type","application/json; charset=utf-8")
        return res.end(data)
      }
      // Keep cached symbols separate from the full badges. Only the matched
      // numeric PNG path is ever passed to the filesystem.
      const png=/^\/(art\/(?:15|16|23|48|58|62)\d{6}\.png)(?:\?v=2)?$/.exec(req.url)
      const route=png?[png[1],"image/png"]:assets.get(req.url)
      if(!route){res.writeHead(404);return res.end()}
      const image=route[1].startsWith("image/")
      const file=path.join(__dirname,"web",route[0])
      if(!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()||
         (image&&!fs.lstatSync(path.dirname(file)).isDirectory())){res.writeHead(404);return res.end()}
      if(image)res.setHeader("Cache-Control","private, max-age=86400")
      res.setHeader("Content-Type",image?route[1]:route[1]+"; charset=utf-8")
      res.end(fs.readFileSync(file))
    }catch{
      res.writeHead(503);res.end("Ranked Coach is starting. Refresh shortly.")
    }
  }
}
function listen(fn,port){
  const s=http.createServer(fn)
  return new Promise((resolve,reject)=>{s.once("error",reject);s.listen(port,"127.0.0.1",()=>resolve(s))})
}
async function start(cache,state){
  await listen(handler(cache,state,null),PORT)
  console.log("Mac   http://127.0.0.1:"+PORT+"/")
  // A login agent may start before Tailscale and without a shell's HOME or USER.
  const user=require("node:os").userInfo()
  const env={...process.env,HOME:user.homedir,USER:user.username,TAILSCALE_BE_CLI:"1"}
  let child,lastFailure=""
  async function cli(args){
    const {stdout}=await run(bin,args,{env,encoding:"utf8",timeout:8000,maxBuffer:4*1024*1024})
    return JSON.parse(stdout)
  }
  function retry(reason){
    if(reason!==lastFailure)console.log("Local site available. Retrying Tailscale in 30s.",reason)
    lastFailure=reason
    setTimeout(connect,30000)
  }
  async function connect(){
    let proxy,stage="identity"
    try{
      const info=await cli(["status","--json"])
      stage="Serve status"
      const config=await cli(["serve","status","--json"])
      stage="owner and port check"
      const remote=identity(info,config)
      stage="loopback proxy"
      proxy=await listen(handler(cache,state,remote),0)
      const target="http://127.0.0.1:"+proxy.address().port
      child=spawn(bin,["serve","--https="+PORT,target],{env,stdio:["ignore","inherit","inherit"]})
      child.once("error",()=>{}) // The close event also follows a spawn failure.
      child.once("close",()=>{child=null;proxy.close();retry("Serve stopped")})
      lastFailure=""
      console.log("Tailscale route requested   https://"+remote.host+"/")
    }catch(e){
      proxy?.close()
      retry(stage+" "+(e.code||e.name))
    }
  }
  for(const signal of ["SIGTERM","SIGINT"])process.once(signal,()=>{child?.kill("SIGTERM");process.exit(0)})
  void connect()
}
module.exports={identity,allowed,view,handler,start}
