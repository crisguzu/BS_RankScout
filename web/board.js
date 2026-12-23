"use strict"
// One browser tab owns a draft. Slot 0 is our ban, 1–2 allies, 3–5 rivals.
// Slots 6–11 follow the game's pick order. Empty slots can be skipped.
const Board=(()=>{
  const key=Lineup.key,storageKey="ranked-board-v1"
  const names=new Map(Lineup.pool.map(b=>[key(b.name),b.name]))
  let picksOnly=false
  try{picksOnly=window.sessionStorage.getItem("draft-picks-only")==="1"}catch{}
  function toggleBans(){
    picksOnly=!picksOnly
    try{window.sessionStorage.setItem("draft-picks-only",picksOnly?"1":"0")}catch{}
  }
  const empty=(slug,first=false)=>({slug,first,seat:0,at:0,slots:Array(12).fill("")})
  const newDraft=(slug,first)=>({...empty(slug,first),at:slug&&picksOnly?6:0})
  function restore(){
    try{
      const saved=JSON.parse(window.sessionStorage.getItem(storageKey))
      if(!saved||!Number.isFinite(saved.time)||Math.abs(Date.now()-saved.time)>30*60000)return
      const x=saved.board
      if(typeof x.first!=="boolean"||![0,1,2].includes(x.seat)||!Number.isInteger(x.at)||x.at<0||x.at>12||
        !Array.isArray(x.slots)||x.slots.length!==12||!x.slots.every(n=>n===""||names.get(key(n))===n))return
      if(x.slots.every((n,i)=>!n||allowed(x,i,n)))return {slug:x.slug,first:x.first,seat:x.seat,at:x.at,slots:x.slots}
    }catch{}
  }
  let state=restore()||empty(""),query="",stack=[],note="",live=null,group=-1
  function persist(){
    if(live)return
    try{
      if(!state.slug)window.sessionStorage.removeItem(storageKey)
      else window.sessionStorage.setItem(storageKey,JSON.stringify({board:state,time:Date.now()}))
    }catch{}
  }
  // With a known order, replay the moment you picked. Otherwise simulate last pick.
  // Keep the ongoing live draft, including its undo stack, separate.
  function practice(m,s,sequence,step){
    if(!live)live={state,query,stack,note,group}
    const plan=Lineup.retrospective(m,data,s)
    const {bans,allies:a,rivals:r}=plan
    const slots=[...bans,r[0],a[0],a[1],r[1],r[2],""].map(n=>names.get(key(n))||n||"")
    state={...empty(m.slug),slots,at:11,seat:2,before:s.games[0].t,returnTo:s.games.at(-1).t}
    if(sequence==="plan"){
      slots[11]=Lineup.name(s.games[0].roster[0].pick)
      state.at=12
      state.reviewPlan=true
    }
    // A URL may supply an order as six scoreboard indices. Check both
    // teams against the snake order and hide all picks at or after ours.
    if(/^[0-5]{6}$/.test(sequence)&&new Set(sequence).size===6){
      const ids=sequence.split("").map(Number),at=ids.indexOf(0),first=ids[0]<3
      const turns=Lineup.turns(first,0),roster=s.games[0].roster
      if(ids.every((v,i)=>turns[i].ally===(v<3))){
        const seat=ids.slice(0,at).filter(v=>v<3).length
        const sorted=[0,...ids.filter(v=>v>0&&v<3),...ids.filter(v=>v>=3)]
        const start=step==="plan"?6:/^[1-6]$/.test(step)?Math.min(at,Number(step)-1):at
        const partial=sorted.map(k=>bans[k]).concat(ids.map((k,i)=>i<start?roster[k].pick:""))
        state={...state,first,seat,at:6+start,ordered:true,start,reviewPlan:start===6,slots:partial.map(n=>names.get(key(n))||n||"")}
      }
    }
    query="";group=-1;stack=[];note=""
  }
  function resume(){
    if(!live)return
    ;({state,query,stack,note,group}=live)
    live=null
  }
  function open(slug,first=false){
    if(state.slug===slug)return
    state=newDraft(slug,first);query="";group=-1;stack=[];note="";persist()
  }
  function allowed(x,i,n){
    if(!n||names.get(key(n))!==n||i<0||i>=12)return false
    return x.slots.every((s,j)=>!s||s!==n||i===j||
      (i<6&&j<6&&Math.floor(i/3)!==Math.floor(j/3)))
  }
  const order=x=>Lineup.turns(x.first,x.seat)
  function context(x,focus){
    const allies=[],rivals=[],bans=x.slots.slice(0,6)
    order(x).forEach((turn,i)=>{
      const n=x.slots[i+6]
      if(n&&(focus==null?!turn.me:i+6!==focus))(turn.ally?allies:rivals).push(n)
    })
    return {bans,allies,rivals}
  }
  function set(next,undoable=true){
    if(undoable){stack.push(state);if(stack.length>36)stack.shift()}
    state=next;query="";group=-1;note="";persist()
  }
  function enter(id){
    const x=state,n=names.get(key(id)),i=x.at
    if(!n||!allowed(x,i,n))return false
    if(i>=6&&order(x)[i-6]?.me&&!data.rank?.ready?.some(b=>key(b)===key(n)))return false
    const slots=x.slots.slice()
    slots[i]=n
    let at=i+1
    while(at<12&&slots[at])at++
    set({...x,slots,at})
    if(i<6&&slots.slice(0,6).filter(v=>v===n).length===2)note="Both sides banned "+n+"."
    return true
  }
  function act(d){
    const x=state
    if(d.entry)return enter(d.entry)
    if(d.class!=null){
      const k=Number(d.class)
      if(!Number.isInteger(k)||k< -1||k>=classes.length)return false
      group=k;query=""
      return true
    }
    if(d.position!=null&&!live){
      const n=Number(d.position)
      if(!Number.isInteger(n)||n<1||n>6)return false
      const first=[1,4,5].includes(n),seat=(first?[1,4,5]:[2,3,6]).indexOf(n)
      if(first!==x.first||seat!==x.seat)set({...x,first,seat})
      return true
    }
    if(d.turn!=null){
      const at=Number(d.turn)
      if(at<0||at>11||!Number.isInteger(at))return false
      set({...x,at},false)
    }else if(d.side){
      const first=d.side==="us"
      if(first===x.first)return false
      // A correction changes the team labels, preserving chronological input.
      set({...x,first})
    }else if(d.seat!=null&&[0,1,2].includes(Number(d.seat)))set({...x,seat:Number(d.seat)})
    else if(d.action==="undo"){
      if(!stack.length)return false
      set(stack.pop(),false)
    }else if(d.action==="clear-slot"&&x.at<12){
      const slots=x.slots.slice();slots[x.at]="";set({...x,slots})
    }else if(d.action==="skip"||d.action==="picks"){
      let at=d.action==="picks"?6:x.at+1
      while(at<12&&x.slots[at])at++
      set({...x,at:Math.min(at,12)})
    }else if(d.action==="reset"&&!live)set(newDraft(x.slug,x.first))
    else return false
    return true
  }
  const classes=["Tank","Assassin","Support","Controller","Damage Dealer","Marksman","Artillery"]
  const rarity=["Common","Rare","Super Rare","Epic","Mythic","Legendary","Ultra Legendary"]
  const grouped=classes.map(role=>Lineup.pool.filter(b=>b.role===role)
    .sort((a,b)=>rarity.indexOf(a.rarity)-rarity.indexOf(b.rarity)||a.id-b.id))
  const filters=["All","Tank","Assassin","Support","Control","Damage","Sniper","Thrower"]
  function choices(m,x,search){
    const term=key(search)
    if(!term)return group<0?grouped.flat():grouped[group]
    const priority=b=>key(b.name)===term?3:key(b.name).startsWith(term)?2:1
    return Lineup.pool.filter(b=>[b.name,b.role,filters[classes.indexOf(b.role)+1]].some(n=>key(n).includes(term)))
      .sort((a,b)=>priority(b)-priority(a)||a.name.localeCompare(b.name))
  }
  function picker(m){
    const x=state,term=key(query)
    const ready=new Set((data.rank?.ready||[]).map(key))
    const myTurn=x.at>=6&&order(x)[x.at-6]?.me
    function tile(b){
      const id=key(b.name),enabled=allowed(x,x.at,b.name)&&(!myTurn||ready.has(id))
      const double=x.at<6&&enabled&&x.slots.some((n,i)=>i!==x.at&&n===b.name)
      const why=!enabled?(x.slots.slice(0,6).includes(b.name)?"Banned":x.slots.includes(b.name)?"Picked":"Not P11"):(double?"Also banned":"")
      return '<button class="portrait-pick" data-entry="'+id+'" '+(enabled?'':'disabled ')+
        'aria-label="'+esc(b.name+(why?' · '+why:''))+'">'+Art.face(b.name)+'<b>'+esc(b.name)+'</b>'+
        (double?'<small>×2</small>':!enabled?'<small class="'+key(why)+'">'+why+'</small>':'')+'</button>'
    }
    if(!term&&group<0)return grouped.map((list,i)=>'<section class="class-group"><h3>'+classes[i]+'</h3><div>'+list.map(tile).join("")+'</div></section>').join("")
    return choices(m,x,query).map(tile).join("")||'<p class="sub">No match. Try part of a name.</p>'
  }
  function filterBar(){
    return '<div class="class-tabs" aria-label="Filter by class" role="group">'+filters.map((label,k)=>
      '<button data-class="'+(k-1)+'" aria-pressed="'+(group===k-1)+'">'+label+'</button>').join("")+'</div>'
  }
  function seat(x,i,label,team){
    const n=x.slots[i],ban=i<6
    const title=(ban?"Ban":"Pick #"+(i-5))+" · "+label+" · "+(n||"empty")
    return '<button class="seat '+team+(ban?' ban-slot':' pick-slot')+'" data-turn="'+i+'" aria-pressed="'+(i===x.at)+'" aria-label="'+esc(title)+'" title="'+esc(title)+'">'+
      (n?Art.face(n):'<i aria-hidden="true">'+(ban?"⊘":"+")+'</i>')+
      '<span>'+(ban?'Ban':'<strong>#'+(i-5)+'</strong> '+esc(label))+'</span><b>'+esc(n||"—")+'</b></button>'
  }
  function suggestions(m,model,x,picks){
    const past=(model.groups||[]).filter(s=>s.done&&s.games.at(-1).t<(x.before??Infinity)&&s.games[0].map===m.name).slice(0,80)
    const keep=new Set(picks.map(p=>p.id))
    const risks=[]
    for(const b of Lineup.pool){
      const id=key(b.name),row=draftEvidence.maps[m.slug]?.[id]
      if(!row||row[2]<200||keep.has(id)||x.slots.slice(1).includes(b.name))continue
      const [wr,pr,n]=row
      const meetings=past.filter(s=>s.games[0].roster.slice(3).some(p=>key(p.pick)===id))
      const losses=meetings.filter(s=>s.l===2).length
      const dangers=picks.map(p=>({pick:p.name,d:Lineup.matchup(b.name,p.name)})).filter(v=>v.d&&v.d.delta>1&&v.d.wr>52).sort((a,b)=>b.d.delta-a.d.delta)
      const risk=dangers[0],edge=(wr-50)*n/(n+1800)
      const threat=(edge+(risk?.d.delta||0)*(x.first ? .75 : 1.1))*Math.sqrt(pr/100)*(1+.3*(2*losses-meetings.length)/(4+meetings.length))
      if(threat>0)risks.push({name:b.name,threat,wr,pr,risk})
    }
    return risks.sort((a,b)=>b.threat-a.threat).slice(0,3)
  }
  function plan(m,model,x=empty(m.slug)){
    const info=context(x),turns=order(x),turn=turns[x.at-6]
    const mine=x.slots[6+turns.findIndex(t=>t.me)]
    const options=Lineup.rank(m,model,{...info,before:x.before,played:mine})
    const picks=Lineup.options(options.picks,info)
    const reserve=mine?null:picks[0]
    const teammate=turn?.ally&&!turn.me?Lineup.suggest(m,context(x,x.at),reserve?.id):[]
    return {picks,teammate,reserve,actual:options.actual,info,bans:x.at===0?suggestions(m,model,x,picks):[]}
  }
  function advice(m,x,my,picks,actual){
    const choosing=x.at===my,mine=x.slots[my],locked=mine&&!choosing,top=picks[0]
    if(locked)return '<section class="now-panel confirmed" aria-live="polite">'+Art.profile(mine)+
      '<div><strong>You picked '+esc(mine)+'</strong><p>'+esc(Lineup.reasons(actual).join(" ")||m.cue)+'</p></div></section>'
    const heading=choosing?'Your turn · Pick #'+(my-5):'Recommended for you'
    const status=choosing?'Tap to pick':'Your pick · #'+(my-5)
    const tiles=picks.map((p,j)=>{
      const label=j?p.label:"Best pick"
      const tag=choosing?"button":"div"
      return '<'+tag+' class="rec-tile'+(j?'':' lead')+'"'+(choosing?' data-entry="'+p.id+'" aria-label="Pick '+esc(p.name)+'"':'')+'>'+
        Art.face(p.name)+'<span><small>'+esc(label)+'</small><b>'+esc(p.name)+'</b></span>'+(choosing?shortcut(j):'')+'</'+tag+'>'
    }).join("")
    let reason="No available Power 11 Brawler. Check the bans and picks."
    if(top){
      const details=Lineup.reasons(top)
      reason=details.join(" ")||(top.n?top.wr.toFixed(1)+'% wins on '+m.name+' · '+top.role:top.role)
    }
    return '<section class="now-panel'+(choosing?' my-turn':'')+'" aria-live="polite" aria-label="Your Brawler recommendation">'+
      '<div class="flow-line"><strong>'+heading+'</strong><span>'+status+'</span></div>'+
      '<div class="rec-tiles">'+tiles+'</div><p>'+esc(reason)+'</p></section>'
  }
  const shortcut=i=>'<kbd aria-hidden="true">'+(i+1)+'</kbd>'
  function allyPanel(teammate,reserve,turn){
    if(!teammate.length)return ""
    const top=teammate[0],hint=Lineup.reasons(top)[0]||top.wr.toFixed(1)+"% map wins · "+top.role
    return '<section class="ally-panel" aria-label="Teammate suggestions">'+
      '<div class="between"><strong>Suggest to ally #'+turn.number+'</strong><span>'+(reserve?'Saving '+esc(reserve.name)+' for you':'Your pick is locked')+'</span></div>'+
      '<div class="rec-tiles">'+teammate.map((p,i)=>
        '<button class="ally-option" data-entry="'+p.id+'" aria-label="Record '+esc(p.name)+' for ally '+turn.number+'">'+
        Art.face(p.name)+'<span><small>'+esc(p.label)+'</small><b>'+esc(p.name)+'</b></span>'+shortcut(i)+'</button>').join("")+
      '</div><p>'+esc(top.name)+' · '+esc(hint)+'</p><small>Any roster · Tap only after they pick.</small></section>'
  }
  function tracker(x,turns,my){
    const count=start=>x.slots.slice(start,start+6).filter(Boolean).length
    const compact=x.at>=6&&!count(0)
    function team(blue){
      let ally=1
      const members=turns.filter(t=>t.ally===blue).map((t,k)=>{
        const ban=blue?(t.me?0:ally++):3+k
        const label=t.me?"You":blue?"Ally":"Enemy",who=t.me?"you":blue?"ally":"rival"
        return '<div class="member '+who+'">'+seat(x,t.number+5,label,who)+(compact?'':seat(x,ban,label,who))+'</div>'
      })
      return '<section class="squad '+(blue?'blue':'red')+'"><h3>'+(blue?"Your team":"Enemy team")+'</h3><div class="members">'+members.join("")+'</div></section>'
    }
    const counts='<div class="track-counts"><b>Picked <span>'+count(6)+'/6</span></b>'+
      (compact?'':'<b>Banned <span>'+count(0)+'/6</span></b>')+'</div>'
    const next=x.at<6?'<button data-action="picks">'+(count(0)?'Skip rest':'Skip bans')+' →</button>':
      compact?'<button data-turn="0">+ Add bans</button>':''
    const jump=x.at!==my?'<button class="jump-pick" data-turn="'+my+'">'+(x.slots[my]?'Edit my pick':'My turn')+' #'+(my-5)+' →</button>':''
    return '<div class="tracker'+(compact?' picks-only':'')+'">'+counts+team(true)+team(false)+'<div class="skip-to">'+next+jump+'</div></div>'
  }
  function quickEntries(m,x){
    const counts=new Map()
    const isBan=x.at<6
    const stats=draftEvidence.maps[m.slug]||{}
    for(const s of data.groups.filter(s=>s.done&&s.games.at(-1).t<(x.before??Infinity)).slice(0,20)){
      for(const p of s.games[0].roster){
        const k=key(isBan?p.ban:p.pick)
        counts.set(k,(counts.get(k)||0)+1)
      }
    }
    const weight=b=>(counts.get(key(b.name))||0)+(stats[key(b.name)]?.[1]||0)/8
    const rows=Lineup.pool.filter(b=>allowed(x,x.at,b.name)).sort((a,b)=>weight(b)-weight(a)).slice(0,8)
    return '<div class="fast-row"><span>Frequent<br>'+(isBan?"bans":"picks")+'</span>'+rows.map(b=>
      '<button data-entry="'+key(b.name)+'" aria-label="Enter '+esc(b.name)+'" title="'+esc(b.name)+'">'+Art.face(b.name)+'</button>').join("")+'</div>'
  }
  function entryPanel(m,x,turns,{bans,teammate,reserve}){
    const i=x.at,done=i===12,turn=turns[i-6]
    const prompt=done?'Picks missing':i===0?'Choose your ban':i<3?'Enter ally '+i+'’s ban':i<6?'Enter enemy '+(i-2)+'’s ban':
      turn.me?'Your pick · #'+turn.number:'Enter '+(turn.ally?'ally':'enemy')+' pick #'+turn.number
    const controls='<div class="entry-prompt"><h2 aria-live="polite">'+prompt+'</h2>'+
      '<button data-action="undo" '+(stack.length?'':'disabled')+'>Undo</button>'+
      (!done&&x.slots[i]?'<button data-action="clear-slot">Remove</button>':'')+
      (!done?'<button data-action="skip">Skip</button>':'')+'</div>'
    const suggested=bans.length?'<div class="ban-options">'+bans.map((b,k)=>
      '<button class="ban-option" data-entry="'+key(b.name)+'" aria-label="Ban '+esc(b.name)+'">'+Art.face(b.name)+
      '<span><small>'+(k?'Other ban':'Ban first')+'</small><b>'+esc(b.name)+'</b></span>'+shortcut(k)+'</button>').join("")+'</div>':''
    const ban=bans[0]
    const caption=ban?(ban.risk?ban.risk.d.wr.toFixed(1)+"% wins vs "+ban.risk.pick+" across all maps":ban.wr.toFixed(1)+"% wins · "+ban.pr.toFixed(1)+"% pick rate on this map"):""
    const hint=i<6?'Search Brawlers to ban…':turn?.me?'Search my Power 11 Brawlers…':turn?.ally?'Search for your ally’s pick…':'Search for the enemy pick…'
    return '<div class="picker-area">'+controls+suggested+allyPanel(teammate,reserve,turn)+(ban?'<div class="ban-why">'+esc(ban.name)+' · '+esc(caption)+'</div>':'')+(note?'<p class="sub">'+esc(note)+'</p>':'')+
      (done?'<p>Tap a missing pick to complete your game plan.</p>':'<input id="pick-find" type="search" inputmode="search" enterkeyhint="go" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="'+hint+'" aria-label="Find Brawler by name or role" value="'+esc(query)+'">'+
      filterBar()+(!turn?.me?quickEntries(m,x):'')+'<div id="picker" class="'+(key(query)||group>=0?"filtered":"by-class")+'">'+picker(m)+'</div>')+'</div>'
  }
  // A preview URL supplies the player, two allies and three opponents. It
  // carries no ban or pick order, and never opens or saves a live board.
  function previewPlan(m,lineup){
    if(!m||typeof lineup!=="string"||lineup.length>200)return ""
    const players=lineup.split(",").map(id=>names.get(id))
    if(players.length!==6||players.some(n=>!n)||new Set(players).size!==6)return ""
    const played=players[0],info={allies:players.slice(1,3),rivals:players.slice(3)}
    const {actual}=Lineup.rank(m,data,{...info,played})
    return '<section id="turn-board" class="plan-preview"><div class="flow-head">'+Art.preview(m)+
      '<div><span class="eyebrow">Example · '+esc(m.mode)+'</span><h1>'+esc(m.name)+'</h1></div>'+
      '<a class="button" href="#draft">Live draft</a></div>'+gamePlan(m,actual,info,true)+'</section>'
  }
  function gamePlan(m,actual,{allies,rivals},preview=false){
    const p=Lineup.opening(actual.name,allies,rivals)
    const guide=Art.planGuide(m,[
      {label:p.target?"Open against":"First move",name:p.target,tip:p.play,cls:"target"},
      {label:"Watch",name:p.threat,tip:p.caution,cls:"watch"},
      {label:"Help",name:p.partner,tip:p.help,cls:"partner"},
      {label:"Objective",tip:m.cue,cls:"objective"}
    ])
    const lanes=p.order?'<div class="assignments">'+p.order.map((j,i)=>
      '<div>'+Art.face(p.team[i])+'<span>'+(i?esc(p.team[i]):"You")+'</span><i>vs</i>'+Art.face(rivals[j])+'<span>'+esc(rivals[j])+'</span></div>').join("")+'</div>':''
    const rate=r=>r.wr.toFixed(1)+'%<small>'+fmt(r.n)+' sets</small>'
    const stats='<table class="matchup-grid"><thead><tr><th>Our team</th>'+rivals.map(n=>'<th>'+Art.face(n)+esc(n)+'</th>').join("")+
      '</tr></thead><tbody>'+p.rows.map((row,i)=>'<tr><th>'+Art.face(p.team[i])+esc(p.team[i])+'</th>'+
      row.map((v,j)=>'<td'+(p.order?.[i]===j?' class="lane"':'')+'>'+(v?rate(v):"—")+'</td>').join("")+'</tr>').join("")+'</tbody></table>'
    const partner=p.pairs.map(r=>'<p>With <b>'+esc(r.name)+'</b> · '+r.wr.toFixed(1)+'% over '+fmt(r.n)+' sets</p>').join("")
    return '<section class="game-plan" aria-live="polite"><div class="plan-head">'+Art.profile(actual.name)+
      '<div><strong>Game plan · '+esc(actual.name)+'</strong><p>'+esc(actual.role)+' · '+esc(m.mode)+'</p></div>'+
      (!preview?'<button data-action="undo" '+(stack.length?'':'disabled')+'>Undo</button>':'')+'</div>'+
      Art.loadout(m,p)+guide+'</section>'+
      '<div class="plan-detail">'+(lanes?'<h3>Try these matchups if lanes allow</h3>'+lanes:'<p>Limited matchup evidence. Stay flexible on lanes.</p>')+
      '<details class="method"><summary>Matchup stats and sample sizes</summary>'+
      '<p><b>'+esc(actual.name)+' on '+esc(m.name)+'</b> · '+(actual.n?actual.wr.toFixed(1)+'% wins over '+fmt(actual.n)+' sets':'No public sample')+
      (actual.here?' · Your record here with this pick is '+actual.won+'–'+(actual.here-actual.won):'')+'</p>'+
      '<h3>Our team’s win rates against each enemy</h3>'+stats+partner+
      '<p>Each cell shows team results across all maps. A dash means fewer than 200 sets or no sample. Published teammate pairs are limited. '+
      'Suggested lanes balance all three matchups using adjusted team results. Actual lanes, individual duel odds and the outcome are unknown. '+
      '<a href="https://draftlookout.com/draft/" target="_blank" rel="noreferrer">Draft Lookout</a> · '+Lineup.date+'</p></details>'+
      (preview?'<p class="sub">Example only. Your live draft stays separate.</p>':
        '<p class="sub">Tap a pick to correct it. Tap your portrait for upgrades.</p>'+
        (live?'<a class="button" href="#draft">Live draft</a>':''))+'</div>'
  }
  function boardHTML(m,model){
    const x=state,turns=order(x),my=turns.findIndex(t=>t.me)+6
    const result=plan(m,model,x),{picks,actual,info}=result
    const header='<div class="flow-head">'+Art.preview(m)+'<div><span class="eyebrow">'+Art.mode(m.mode)+esc(m.mode)+'</span><h1>'+esc(m.name)+'</h1></div>'+
      (live?'<a class="button" href="#review/'+x.returnTo+'">Review</a>':'<button data-do="clear">Maps</button><button data-action="reset">Reset</button>')+'</div>'
    const setup='<div class="flow-options"><div role="group" aria-label="Who picks first?">'+["Us","Them"].map((side,k)=>
      '<button data-side="'+(k?"them":"us")+'" aria-pressed="'+(x.first===!k)+'">'+side+' first</button>').join("")+
      '</div><div role="group" aria-label="Your pick number"><strong>My pick</strong>'+turns.map(t=>
        '<button data-position="'+t.number+'" aria-pressed="'+t.me+'" aria-label="I pick at '+t.number+'">#'+t.number+'</button>').join("")+'</div></div>'
    const replay=x.reviewPlan?'<b>Practice · Final teams</b> · '+(x.ordered?'Recorded pick order.':'Simulated order.'):
      x.ordered?'<b>Practice · Start at #'+(x.start+1)+'</b> · You pick #'+(my-5)+'. Later picks start hidden.':
      '<b>Practice · You pick last</b> · Final teams in simulated order.'
    const config=live?'<p class="replay-label">'+replay+' Your live draft stays separate.</p>':setup
    const start='<section id="turn-board"><div class="flow-top">'+header+config+'</div><div class="flow-layout">'+tracker(x,turns,my)
    if(x.at===12&&actual&&x.slots.slice(6).every(Boolean))
      return start+gamePlan(m,actual,info)+'</div></section>'
    const details=list=>list.map(p=>'<p><b>'+esc(p.name)+'</b> · '+esc(p.role)+' · '+(p.n?p.wr.toFixed(1)+'% map wins over '+fmt(p.n)+' sets':'No map sample')+' · '+esc(Lineup.explanation(p))+'</p>').join("")
    const locked=actual&&x.at!==my
    return start+advice(m,x,my,picks,actual)+entryPanel(m,x,turns,result)+'</div>'+
      '<div class="flow-foot"><span>Tap your number to set both teams. Edit any slot. Enter selects the first match. 1 / 2 / 3 records a suggestion when search is empty.</span>'+
      (live?'<a class="button" href="#draft">Live draft</a>':'<button data-do="quick">Quick view</button>')+'</div>'+
      '<details class="method"><summary>Why this pick?</summary><p>'+esc(m.cue)+'</p>'+
      (result.teammate.length?'<h3>Ally #'+(x.at-5)+' · Unlocks unknown</h3>'+details(result.teammate):'')+
      '<h3>'+(locked?'Your pick':'Your options')+'</h3>'+details(locked?[actual]:picks)+
      '<p>Best pick combines the map, opponents and team roles, plus earlier results for your own pick. “vs” suggests a counter, “With” highlights a measured duo, and “Help” uses roles. Matchup and duo rates reflect team wins across all maps with at least 200 sets. Only some teammate pairs are published. <a href="https://draftlookout.com/maps/'+m.slug+'/" target="_blank" rel="noreferrer">Map data</a> · <a href="https://draftlookout.com/draft/" target="_blank" rel="noreferrer">Matchups</a> · <a href="https://draftlookout.com/brawlers/" target="_blank" rel="noreferrer">Team results</a> · '+Lineup.date+'</p></details></section>'
  }
  function mount(m,redraw){
    const input=el("pick-find"),grid=el("picker")
    if(!input||!grid)return
    input.oninput=()=>{
      query=input.value;group=-1
      grid.className=key(query)?"filtered":"by-class"
      grid.innerHTML=picker(m);grid.scrollTop=0
      el("turn-board")?.querySelectorAll?.("[data-class]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.class==="-1")))
    }
    input.onkeydown=e=>{
      if(e.repeat||e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return
      if(!query&&/^[123]$/.test(e.key)){
        const button=el("turn-board").querySelectorAll("button.ban-option,button.rec-tile,button.ally-option")[Number(e.key)-1]
        if(button){e.preventDefault();button.click();return}
      }
      if(e.key==="Escape"){input.value="";input.oninput()}
      if(e.key==="Enter"&&key(query)){
        e.preventDefault()
        const first=grid.querySelector("button")
        if(first&&!first.disabled&&enter(first.dataset.entry)){
          redraw()
          el("pick-find")?.focus?.({preventScroll:true})
        }
      }
    }
  }
  return {open,practice,resume,act,plan,boardHTML,previewPlan,mount,choices,context,allowed,current:()=>state,toggleBans,picksOnly:()=>picksOnly}
})()
