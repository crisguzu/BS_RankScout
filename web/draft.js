"use strict"
// Rank a short, researched set of candidates locally. Scores are ordering
// heuristics, not win forecasts. A best-of-three contributes one observation.
const Draft = (()=>{
  const norm=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"")
  const maps=typeof module==="undefined"?rankedMaps:require("./maps")
  const indexed=maps.map(m=>({...m,id:norm(m.name),initials:m.name.split(" ").map(s=>s[0]).join("").toLowerCase()}))
  const modes=[...new Set(indexed.map(m=>m.mode))]
  const labels={"Gem Grab":"GG","Brawl Ball":"BB","Knockout":"KO","Heist":"HE","Hot Zone":"HZ","Bounty":"BY"}
  let chosen={slug:"",first:false,blocked:new Set(),locked:"",query:""}
  let quick=false,typing=false,restored=false,live=null
  const previews=new WeakMap()
  function preview(map){
    if(!previews.has(data))previews.set(data,new Map())
    const cards=previews.get(data)
    if(!cards.has(map.slug))cards.set(map.slug,Board.plan(map,data))
    return cards.get(map.slug)
  }
  function match(query){
    const key=norm(query)
    if(!key)return indexed
    const exact=indexed.find(m=>m.id===key)
    if(exact)return [exact]
    const initials=indexed.filter(m=>m.initials===key)
    if(initials.length && key.length>1)return initials
    return indexed.filter(m=>m.id.includes(key)||norm(m.mode).startsWith(key)||norm(labels[m.mode])===key)
      .sort((a,b)=>Number(b.id.startsWith(key))-Number(a.id.startsWith(key)))
  }
  function evaluate(m,model,first=false,blocked=new Set(),locked=""){
    const ready=new Set((model.rank?.ready||[]).map(norm))
    const recent=model.groups.filter(s=>s.done).slice(0,80)
    const mapSets=recent.filter(s=>norm(s.games[0].map)===m.id)
    const candidates=Object.entries(m.stats).map(([name,[wr,pr,n]])=>{
      const id=norm(name)
      let wins=0,plays=0,lossesTo=0,opponents=0,exact=0,exactWins=0
      for(const s of recent){
        const game=s.games[0],won=Number(s.w===2),here=norm(game.map)===m.id
        if(norm(game.roster[0].pick)===id){
          const weight=here ? 1 : (norm(game.mode)===norm(m.mode) ? 0.35 : 0.1)
          wins+=won*weight;plays+=weight
          if(here){exact++;exactWins+=won}
        }
        if(here && game.roster.slice(3).some(p=>norm(p.pick)===id)){
          lossesTo+=1-won;opponents++
        }
      }
      const publicEdge=(wr-50)*n/(n+1800)
      const personal=Math.max(-5,Math.min(5,(wins*100-wr*plays)/(40+plays)))
      const pickScore=publicEdge+personal
      const threat=publicEdge*Math.sqrt(pr/100)*(1+.3*(2*lossesTo-opponents)/(4+opponents))
      return {name,wr,pr,n,pickScore,threat,exact,exactWins,opponents,lossesTo,ready:ready.has(id)}
    })
    const free=candidates.filter(x=>!blocked.has(x.name))
    const picks=free.filter(x=>x.ready).sort((a,b)=>b.pickScore-a.pickScore)
    const protect=first||picks.length===1?picks[0]:null
    const threats=free.filter(x=>x.name!==protect?.name&&x.threat>0).sort((a,b)=>b.threat-a.threat)
    const ban=locked?candidates.find(x=>x.name===locked):threats[0]
    const playable=picks.filter(x=>x!==ban)
    const bans=locked?[]:threats.filter(x=>x!==ban&&!playable.slice(0,4).includes(x)).slice(0,2)
    return {ban,bans,picks:playable,candidates,mapSets,readyCount:ready.size}
  }
  function select(slug){
    chosen.slug=slug;chosen.locked="";chosen.blocked.clear()
    quick=false
    Board.open(slug,chosen.first)
  }
  function base(slug,practice,sequence,step){
    if(live&&!practice){
      Board.resume()
      chosen=live.chosen;quick=live.quick;typing=live.typing;live=null
    }
    if(!restored){
      restored=true
      const saved=Board.current()
      if(indexed.some(m=>m.slug===saved.slug)){
        chosen.first=saved.first;chosen.slug=saved.slug
      }
    }
    if(practice){
      if(!live)live={chosen,quick,typing}
      chosen={...chosen,slug,query:"",first:false};quick=typing=false
      Board.practice(indexed.find(m=>m.slug===slug),practice,sequence,step)
    }else if(slug && slug!==chosen.slug && indexed.some(m=>m.slug===slug)){select(slug);chosen.query=""}
    return '<section id="draft-board"><div class="between draft-tools"><div class="map-query">'+
      '<label for="map-find" class="eyebrow">Find your map</label><input type="search" id="map-find" autocomplete="off" spellcheck="false" placeholder="Map name or initials  ·  HP, TD, OB…" value="'+esc(chosen.query)+'"><button data-do="clear" aria-label="Clear map and start a new draft">Reset</button></div>'+
      '<div class="order" role="group" aria-label="Who has the first pick?"><button data-do="later" aria-pressed="'+!chosen.first+'">Enemy first / unsure</button><button data-do="first" aria-pressed="'+chosen.first+'">Our first pick</button></div></div>'+
      '<div id="map-result"></div><div id="map-grid"></div>'+
      '<details class="method"><summary>How the picks work</summary><p>The public snapshot was checked on Dec 21, 2026. Each map has a shortlist of candidates from <a href="https://draftlookout.com/maps/" target="_blank" rel="noopener noreferrer">Draft Lookout</a>. Win rate and pick share cover all Ranked levels. The numbers are descriptive. They are not your predicted chance of winning.</p>'+
      '<p>Tap your pick number to set both teams. Your picks use your Power 11 roster and up to 80 earlier decided sets. Ally suggestions use the public roster because their unlocks are unknown. Both adapt to the map, teammate roles and opponents. Larger samples get more weight.</p>'+
      '<p>Ban priority weighs map results, pick frequency, threats to your picks and your losses here. The board keeps your three recommended picks out of the suggested bans. Enter the actual bans and picks manually. After six picks, check the game plan for opening matchups and the objective.</p></details></section>'
  }
  function chip(x,kind){
    if(!x)return '<div class="call '+kind+'"><small>'+kind+'</small><b>—</b><span>No candidate left</span></div>'
    const label=kind==="ban"?(chosen.locked?"Banned":"Ban"):kind==="pick"?"Play":"Backup"
    return '<div class="call '+kind+'">'+Art.profile(x.name)+'<small>'+label+'</small><b>'+esc(x.name)+'</b><span>'+x.wr.toFixed(1)+'% wins · '+x.pr.toFixed(1)+'% picked</span></div>'
  }
  function recentDraft(r){
    const recent=data.groups.filter(s=>s.done).slice(0,10)
    const s=r.mapSets[0]
    const game=s?.games.at(-1)
    const history=game?'<a href="#review/'+game.t+'">Last here · '+esc(game.roster[0].pick)+' '+s.w+'–'+s.l+' ↗</a>':''
    const ban=recent[0]?.games[0].roster[0].ban
    const count=ban?recent.filter(x=>x.games[0].roster[0].ban===ban).length:0
    const repeated=count>=3&&count===recent.length?'Your last '+count+' bans were '+esc(ban)+'.':''
    return history||repeated?'<div class="draft-memory">'+history+'<span>'+repeated+'</span></div>':''
  }
  function unlocks(picks){
    const cards=picks.slice(0,2).map(x=>{
      const b=data.account?.roster?.find(b=>norm(b.name)===norm(x.name))
      if(!b)return ""
      return '<div><h3>'+Art.face(x.name)+esc(x.name)+' · Power '+fmt(b.power)+'</h3>'+Art.upgrades(b)+'</div>'
    }).join("")
    return cards?'<details class="pick-roster"><summary>My unlocks for these picks</summary><div>'+cards+
      '</div><p class="sub">Your synced profile shows unlocked items. Equipped items may differ.</p></details>':''
  }
  function body(m,r){
    const p=r.picks[0],b=r.ban
    const pickProof=p?(p.exact?"You on "+esc(p.name)+" here · "+p.exactWins+"–"+(p.exact-p.exactWins):esc(p.name)+" is Power 11 · no recorded sets with this pick here."):"No available Power 11 candidate from this shortlist."
    const banProof=b?.opponents?' You lost '+b.lossesTo+' of '+b.opponents+' sets against '+esc(b.name)+' here.':''
    const shortlist=(label,players)=>players.length?'<span><small>'+label+'</small><b>'+players.map(x=>esc(x.name)).join(' · ')+'</b></span>':''
    const otherBans=r.bans.length?'<span><small>Lock instead</small>'+r.bans.map(x=>
      '<button data-ban="'+esc(x.name)+'" aria-label="Lock ban '+esc(x.name)+'">'+Art.face(x.name)+esc(x.name)+'</button>').join("")+'</span>':''
    const alternatives=otherBans+shortlist("More picks",r.picks.slice(2,4))
    const summary=[b,p,r.picks[1]].filter(Boolean).map(x=>esc(x.name)+" "+fmt(x.n)).join(" · ")
    return '<section class="draft-answer">'+Art.preview(m)+'<div class="between"><span class="eyebrow">'+Art.mode(m.mode)+esc(m.mode)+'</span><span class="sub">'+r.mapSets.length+' personal set'+(r.mapSets.length===1?'':'s')+' on this map</span></div>'+
      '<h1>'+esc(m.name)+'</h1><div class="calls">'+chip(b,"ban")+chip(p,"pick")+chip(r.picks[1],"backup")+'</div>'+
      (alternatives?'<div class="alternatives">'+alternatives+'</div>':'')+
      '<div class="between draft-note"><b>'+esc(m.cue)+'</b>'+(b?'<button data-do="lock">'+(chosen.locked?"Unlock ban":"Lock ban · "+esc(b.name))+'</button>':'')+'</div>'+
      '<div class="sub">'+pickProof+banProof+'</div>'+recentDraft(r)+'</section>'+
      '<div class="unavailable"><strong>Already banned or taken?</strong> '+r.candidates.map(x=>'<button data-out="'+esc(x.name)+'" aria-pressed="'+(chosen.blocked.has(x.name)||chosen.locked===x.name)+'" '+(chosen.locked===x.name?'disabled':'')+'>'+Art.face(x.name)+esc(x.name)+'</button>').join(' ')+'</div>'+
      unlocks(r.picks)+'<p class="sub source">Public Ranked sets · '+summary+' · <a href="https://draftlookout.com/maps/'+m.slug+'/" target="_blank" rel="noopener noreferrer">Map data</a> · Dec 21 snapshot</p>'
  }
  function redraw(){
    const found=match(chosen.query)
    const m=indexed.find(m=>m.slug===chosen.slug)
    const wrapper=el("draft-board")
    wrapper?.classList?.toggle("guided",!!m&&!quick)
    wrapper?.classList?.toggle("typing-map",typing)
    wrapper?.classList?.toggle("shortlist",!!m&&quick)
    if(m&&!quick){
      const active=el("pick-find")&&document.activeElement===el("pick-find")
      const completing=el("picker")&&Board.current().at===12&&Board.current().slots.slice(6).every(Boolean)
      const top=el("picker")?.scrollTop||0,filtered=el("picker")?.className==="filtered"
      const opened=el("map-result").querySelector?.(".method")?.open
      const equip=el("map-result").querySelector?.(".equip")?.open
      const spot=el("map-result").querySelector?.('[data-spot][aria-pressed=true]')?.dataset.spot
      el("map-grid").innerHTML=""
      el("map-result").innerHTML=Board.boardHTML(m,data)
      Board.mount(m,redraw)
      if(spot!=null&&el("map-result").querySelector(".plan-guide"))
        Art.selectSpot(el("map-result").querySelector(".plan-guide"),spot)
      if(active)el("pick-find")?.focus?.({preventScroll:true})
      if(el("picker"))el("picker").scrollTop=filtered&&el("picker").className!=="filtered"?0:top
      if(opened)el("map-result").querySelector(".method").open=true
      if(equip&&el("map-result").querySelector(".equip"))el("map-result").querySelector(".equip").open=true
      if(completing)window.scrollTo(0,0)
      return
    }
    const rec=x=>evaluate(x,data,chosen.first,x===m?chosen.blocked:new Set(),x===m?chosen.locked:"")
    const ready=data.rank?.ready?.length||0
    const opened=el("map-result").querySelector?.(".pick-roster")?.open
    el("map-result").innerHTML=m?'<button class="resume-board" data-do="guided">Back to turn-by-turn draft →</button>'+body(m,rec(m)):
      '<div class="quick-intro"><div><span class="eyebrow">Ranked draft · '+ready+' Power 11</span><h1>'+(found.length?"Choose a map":"No map matches")+'</h1></div>'+
      (found.length?'<button data-do="picks-only" aria-pressed="'+Board.picksOnly()+'"><span aria-hidden="true"></span>Picks only</button>':
        '<span class="sub">Clear the search or use a different spelling.</span>')+'</div>'
    const roster=el("map-result").querySelector?.(".pick-roster")
    if(opened&&roster)roster.open=true
    el("map-grid").innerHTML=modes.map(mode=>{
      const maps=found.filter(x=>x.mode===mode)
      if(!maps.length)return ""
      return '<section class="map-row"><h3>'+Art.mode(mode)+mode+'</h3>'+maps.map(x=>{
        const r=preview(x)
        const option=(player,ban)=>'<span class="map-option'+(ban?' ban-label':'')+'">'+Art.face(player?.name)+'<i>'+(ban?'Ban':'Play')+'</i>'+esc(player?.name)+'</span>'
        return '<button class="map-cell" data-map="'+x.slug+'" aria-pressed="'+(m===x)+'">'+Art.map(x)+'<span class="map-info"><b>'+esc(x.name)+'</b>'+(Board.picksOnly()?'':option(r.bans[0],true))+option(r.picks[0],false)+'</span></button>'
      }).join("")+'</section>'
    }).join("")
  }
  function mount(){
    const input=el("map-find"), board=el("draft-board")
    if(!input||!board)return
    function clearLink(){
      if(location.hash.startsWith("#draft/"))window.history?.replaceState(null,"","#draft")
    }
    function reset(){clearLink();typing=false;select("");chosen.query="";chosen.first=false;input.value="";update();if(window.matchMedia?.("(pointer:fine)").matches)input.focus()}
    function update(){
      const first=board.querySelector?.('[data-do="first"]'),later=board.querySelector?.('[data-do="later"]')
      first?.setAttribute("aria-pressed",String(chosen.first))
      later?.setAttribute("aria-pressed",String(!chosen.first))
      redraw()
    }
    function focusPicker(){
      if(!quick&&window.matchMedia?.("(pointer:fine)").matches)el("pick-find")?.focus?.({preventScroll:true})
    }
    const showMap=slug=>{clearLink();typing=false;select(slug);chosen.query="";input.value="";input.blur();update();window.scrollTo(0,0);focusPicker()}
    input.oninput=()=>{
      clearLink()
      typing=true
      chosen.query=input.value
      const hits=match(chosen.query)
      const one=hits.length===1?hits[0].slug:""
      if(one!==chosen.slug)select(one)
      redraw()
    }
    input.onkeydown=e=>{
      if(e.key==="Escape"){e.preventDefault();reset()}
      if(e.key==="Enter"){
        const hits=match(chosen.query)
        if(hits.length===1)showMap(hits[0].slug)
      }
    }
    board.onclick=e=>{
      const button=e.target.closest("button")
      if(!button)return
      const d=button.dataset
      if(d.preview||d.fighter||d.spot!=null)return
      if(d.do==="clear"){reset();return}
      if(d.do==="picks-only"){Board.toggleBans();redraw();board.querySelector('[data-do="picks-only"]')?.focus({preventScroll:true});return}
      if(d.map){showMap(d.map);return}
      if(d.do==="quick"||d.do==="guided"){
        quick=d.do==="quick";typing=false;chosen.first=Board.current().first;update();return
      }
      if(d.action||d.side||d.class!=null||d.position!=null||d.seat!=null||d.turn!=null||d.entry){
        if(Board.act(d)){
          typing=false;chosen.first=Board.current().first
          if(d.entry||d.action){chosen.query="";input.value=""}
          update()
          if(el("picker")&&(d.class!=null||d.action==="reset"||d.action==="picks"))el("picker").scrollTop=0
          // A short screen can end just below the class buttons. Bring the
          // first two rows into reach without moving the active pick offscreen.
          if(d.class!=null&&el("picker")){
            const box=el("picker").getBoundingClientRect?.()
            if(box&&box.top+Math.min(132,box.height)>window.innerHeight)
              window.scrollBy(0,box.top+Math.min(132,box.height)-window.innerHeight+5)
          }
          focusPicker()
        }
        return
      }
      if(d.do==="first"||d.do==="later")chosen.first=d.do==="first"
      if(chosen.slug&&!quick&&(d.do==="first"||d.do==="later"))Board.act({side:chosen.first?"us":"them"})
      if(d.ban&&!chosen.locked&&!chosen.blocked.has(d.ban))chosen.locked=d.ban
      if(d.do==="lock"){
        const m=indexed.find(x=>x.slug===chosen.slug)
        chosen.locked=chosen.locked?"":evaluate(m,data,chosen.first,chosen.blocked).ban?.name||""
      }
      if(d.out && d.out!==chosen.locked){
        if(chosen.blocked.has(d.out))chosen.blocked.delete(d.out)
        else chosen.blocked.add(d.out)
      }
      update()
    }
    if(!chosen.slug&&window.matchMedia?.("(pointer:fine)").matches)input.focus()
    update()
  }
  return {base,mount,evaluate,match,indexed,redraw}
})()

if(typeof module!=="undefined") module.exports=Draft
