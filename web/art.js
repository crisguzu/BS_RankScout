"use strict"
// Only public numeric IDs are used for image paths. Game and player data stay local.
const Art=(()=>{
  const norm=s=>String(s??"").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"")
  const catalog=typeof coachCatalog==="undefined"?{brawlers:{},maps:{},modes:{}}:coachCatalog
  const lookup=n=>catalog.brawlers[norm(n)]
  const findMap=name=>rankedMaps.find(m=>norm(m.name)===norm(name))
  function picture(entry,cls,alt="",lazy=true){
    if(!Number.isSafeInteger(entry?.id)||entry.missing)return ""
    const badge=/^23\d{6}$/.test(entry.id)
    const src=(window.savedReview?"../web/art/":"/art/")+entry.id+".png"+(badge&&!window.savedReview?"?v=2":"")
    return '<img class="asset '+cls+'" src="'+src+'" alt="'+esc(alt)+'" '+(lazy?'loading="lazy" ':'')+'decoding="async">'
  }
  const face=(name,cls="")=>picture(lookup(name),"portrait "+cls)
  function profile(name){
    const img=face(name)
    if(!img||!roster().some(b=>norm(b.name)===norm(name)))return img
    return '<button type="button" class="view-fighter" data-fighter="'+norm(name)+'" aria-label="My '+esc(name)+' upgrades">'+img+'</button>'
  }
  const mode=name=>picture(catalog.modes[name],"mode-art")
  const rankIcon=entry=>picture(entry,"rank-art","",false)
  const map=(m,cls="")=>picture(catalog.maps[m?.slug],"map-art "+cls)
  function loadout(m,plan){
    const {stars,gadgets}=Loadouts.recommend(m,plan,data.account)
    function item(label,x){
      const name=x.name?x.name.toLowerCase().replace(/(^|[\s-])\p{L}/gu,s=>s.toUpperCase()):"—"
      return '<span class="equip-item">'+(x.icon?picture(x.icon,"equip-icon","",false):"")+
        '<span><small>'+label+'</small><strong>'+esc(name)+'</strong><span class="equip-why">'+esc(x.why)+'</span></span></span>'
    }
    function basis(label,x){
      const note=x.source==="plan"?"Suggested for this draft":x.source==="public"?"Public comparison":x.why
      return '<p><b>'+label+'</b> · '+esc(note)+(x.n?' · '+x.rate.toFixed(1)+'% wins across '+fmt(x.n)+' public picks':'')+'</p>'
    }
    return '<details class="equip"><summary>'+item("Star Power",stars)+item("Gadget",gadgets)+
      '<span class="equip-more" aria-hidden="true">⌄</span><span class="equip-sr">Toggle larger badges and recommendation details</span></summary>'+
      '<div>'+basis("Star Power",stars)+basis("Gadget",gadgets)+
      '<p>Choose these in Brawl Stars before play. Coach only sees current unlocks. The battle log does not tell us what you equipped.</p>'+
      '<p>Public rates cover all maps and modes in the Dec 21, 2026 snapshot. Each item is measured separately using players with only one unlock in its category. '+
      'These samples cannot predict your Ranked result. When rates are within half a percentage point, Coach favors the larger sample. Draft advice takes priority.</p>'+
      '<a href="https://brawltime.ninja/tier-list/starpowers" target="_blank" rel="noreferrer">Star Power data</a> · '+
      '<a href="https://brawltime.ninja/tier-list/gadgets" target="_blank" rel="noreferrer">Gadget data</a></div></details>'
  }
  function preview(m){
    const image=map(m)
    if(!image)return ""
    return '<button type="button" class="map-zoom" data-preview="'+esc(m.slug)+'" aria-label="Enlarge '+esc(m.name)+' map">'+image+'<span aria-hidden="true">⤢</span></button>'
  }
  function upgrades(b){
    const entry=lookup(b.name)
    return [["Gadgets",b.gadgets],["Star Powers",b.stars],["Gears",b.gears],["Hypercharge",b.hyper]].map(([name,values])=>{
      const images=name==="Gears"?catalog.gears:entry?.abilities
      const labels=Array.isArray(values)?(values.map(x=>{
        const icon=name==="Hypercharge"?entry?.hyper:images?.[norm(x)]
        return '<span>'+picture(icon,"upgrade-art")+esc(x)+'</span>'
      }).join("")||"None"):"Unknown"
      return '<div class="upgrade-line"><b>'+name+'</b><div>'+labels+'</div></div>'
    }).join("")
  }
  const filters={query:"",ready:false,played:false,map:"",sort:"games"}
  function roster(){
    return data.account?.roster||data.rank?.ready?.map(name=>({name,power:11}))||[]
  }
  // Reuse the same game totals as My stats, and Draft's pre-ban map order.
  function compareRoster(options){
    const term=norm(options.query),m=rankedMaps.find(x=>x.slug===options.map)
    const groups=(data.groups||[]).filter(s=>!m||norm(s.games[0].map)===norm(m.name))
    const stats=new Map(Mains.analyze(groups).map(p=>[p.id,p]))
    const order=new Map((m?Lineup.rank(m,data).picks:[]).map((p,i)=>[p.id,i]))
    const rows=[]
    for(const b of roster()){
      const id=norm(b.name),entry=lookup(b.name),p=stats.get(id)
      if(options.ready&&b.power!==11||options.played&&!p)continue
      if(term&&![b.name,entry?.role].some(v=>norm(v).includes(term)))continue
      const best=m?{m,row:draftEvidence.maps[m.slug]?.[id]}:Mains.publicMaps({id})[0]
      rows.push({b,id,entry,p,best,position:order.get(id),games:p?.games.length||0})
    }
    const priority=id=>id===term?2:id.startsWith(term)?1:0
    rows.sort((a,b)=>{
      const search=priority(b.id)-priority(a.id)
      const alpha=a.b.name.localeCompare(b.b.name)
      if(search)return search
      if(options.sort==="name")return alpha
      if(options.sort==="trophies")return (b.b.trophies??-1)-(a.b.trophies??-1)||alpha
      if(options.sort==="fit"&&m){
        const fit=(a.position??Infinity)-(b.position??Infinity)
        if(fit)return fit
      }
      return b.games-a.games||(b.b.power||0)-(a.b.power||0)||alpha
    })
    return {rows,m}
  }
  function fighterCard({b,id,entry,p,best,position,games},m){
    const name=esc(entry?.name||b.name),row=best?.row
    const record=p?'<a class="fighter-record" href="#mains/'+id+'" aria-label="My Ranked stats with '+name+'">'+
      '<b>'+p.wins+'W · '+p.losses+'L'+(p.draws?' · '+p.draws+'D':'')+' ›</b>'+
      '<small>'+games+(games===1?' game':' games')+(p.kd!=="—"?' · '+p.kd+' K/D':'')+'</small></a>':
      '<span class="fighter-record"><b>'+fmt(b.trophies)+' trophies</b><small>'+(m?'No games here':'No Ranked games')+'</small></span>'
    const link=m?'<div class="fighter-map map-sample">'+(row?.[2]?'<b>'+row[0].toFixed(1)+'% public wins</b><span>'+row[1].toFixed(1)+'% picked · '+fmt(row[2])+' sets</span>':'No public sample')+'</div>':
      best?.m?'<a class="fighter-map" href="#draft/'+best.m.slug+'" aria-label="Draft on '+esc(best.m.name)+'">'+
      map(best.m)+'<b>'+esc(best.m.name)+'</b><span>'+(row?.[2]?row[0].toFixed(1)+'% · '+fmt(row[2])+' sets':'No sample')+'</span> →</a>':
      '<div class="fighter-map">No map with 1,000 public sets</div>'
    return '<article class="fighter-card"><button class="fighter" data-fighter="'+id+'" aria-label="View '+name+' upgrades">'+
      '<span class="fighter-photo">'+face(b.name)+'<span class="power-badge'+(b.power===11?' max':'')+'">P'+fmt(b.power)+'</span></span>'+
      '<span><b>'+name+'</b><small>'+esc(entry?.role||"Role unknown")+'</small>'+
      (m&&position<3?'<em>Draft #'+(position+1)+'</em>':'')+'</span></button>'+record+link+'</article>'
  }
  function tiles(){
    const {rows,m}=compareRoster(filters)
    const note=m?'Your games here':'Your games · Best public map by win rate'
    return '<div class="roster-count sub"><span>'+rows.length+' of '+roster().length+' · '+note+'</span>'+
      (m?'<a class="strong" href="#draft/'+m.slug+'">'+mode(m.mode)+'Draft here →</a>':'')+'</div>'+
      (rows.length?'<div class="fighter-grid">'+rows.map(r=>fighterCard(r,m)).join("")+'</div>':
      '<p class="panel">'+(roster().length?'No matches. <button id="clear-fighters">Clear filters</button>':'Your Brawlers will appear after the next profile sync.')+'</p>')
  }
  function gallery(){
    const a=data.account
    const games=(data.groups||[]).reduce((n,s)=>n+s.games.length,0)
    const options=rankedMaps.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(m=>
      '<option value="'+m.slug+'" '+(m.slug===filters.map?'selected':'')+'>'+esc(m.name)+'</option>').join("")
    return '<section id="brawlers"><div class="roster-head"><h1>Brawlers</h1><span>'+fmt(data.rank?.ready?.length)+' Power 11 · '+fmt(games)+' recent Ranked games</span></div>'+
      '<div class="roster-tools"><input id="fighter-search" type="search" autocomplete="off" placeholder="Name or role" aria-label="Search roster by name or role" value="'+esc(filters.query)+'">'+
      '<button id="ready-only" aria-pressed="'+filters.ready+'">Power 11</button><button id="played-only" aria-pressed="'+filters.played+'">Played</button>'+
      '<select id="fighter-map" aria-label="Filter games and draft picks by map"><option value="">All maps</option>'+options+'</select>'+
      '<select id="fighter-sort" aria-label="Sort Brawlers">'+sortOptions()+'</select></div>'+
      '<div id="fighter-results">'+tiles()+'</div>'+
      '<details class="method"><summary>About these numbers</summary><p>Your record covers individual games from the last 80 Ranked sets, including partial sets. K/D is total kills divided by deaths. Tap your record to see all maps.</p>'+
      '<p>Map percentages show team wins in public Ranked sets from '+esc(Lineup.date)+'. All maps shows each Brawler’s highest win rate among maps with 1,000 or more sets. Choose a map to see the same Power 11 order as Draft before bans and picks. <a href="https://draftlookout.com/maps/" target="_blank" rel="noreferrer">Map data</a></p>'+
      (a?'<p>'+fmt(a.trophies)+' trophies · '+fmt(a.peakTrophies)+' peak · '+fmt(a.wins3v3)+' lifetime 3v3 wins'+(a.club?' · '+esc(a.club):'')+
        (data.rank?.at?' · Profile synced '+when(data.rank.at)+' CT':'')+'</p>':'')+'</details></section>'
  }
  function sortOptions(){
    const options={...(filters.map?{fit:"Best picks"}:{}),games:"Most played",trophies:"Trophies",name:"A–Z"}
    return Object.entries(options).map(([k,v])=>'<option value="'+k+'" '+(filters.sort===k?'selected':'')+'>'+v+'</option>').join("")
  }
  function bindGallery(){
    const search=el("fighter-search"),ready=el("ready-only"),played=el("played-only"),map=el("fighter-map"),sort=el("fighter-sort")
    if(!search||!ready)return
    const update=()=>{
      el("fighter-results").innerHTML=tiles()
      const clear=el("clear-fighters")
      if(clear)clear.onclick=()=>{
        Object.assign(filters,{query:"",map:"",sort:"games",ready:false,played:false})
        search.value=map.value="";sort.innerHTML=sortOptions()
        ready.setAttribute("aria-pressed","false");played.setAttribute("aria-pressed","false");update()
      }
    }
    search.oninput=()=>{filters.query=search.value;update()}
    for(const [button,key] of [[ready,"ready"],[played,"played"]]){
      button.onclick=()=>{filters[key]=!filters[key];button.setAttribute("aria-pressed",String(filters[key]));update()}
    }
    map.onchange=()=>{filters.map=map.value;filters.sort=map.value?"fit":"games";sort.innerHTML=sortOptions();update()}
    sort.onchange=()=>{filters.sort=sort.value;update()}
  }
  function details(b){
    const entry=lookup(b.name)
    const played=data.groups?.some(s=>norm(s.games[0].roster[0].pick)===norm(b.name))
    const matches=rankedMaps.filter(m=>Object.keys(m.stats).some(x=>norm(x)===norm(b.name)))
    const links=matches.map(m=>'<a href="#draft/'+esc(m.slug)+'">'+map(m)+esc(m.name)+'</a>').join("")
    return '<div class="fighter-head">'+face(b.name)+'<div><span class="eyebrow">'+esc([entry?.rarity,entry?.role].filter(Boolean).join(" · "))+'</span>'+
      '<h2 id="art-title">'+esc(entry?.name||b.name)+'</h2><p>Power '+fmt(b.power)+(Number.isFinite(b.trophies)?' · '+fmt(b.trophies)+' trophies · '+fmt(b.peak)+' peak':'')+'</p></div></div>'+
      '<div class="fighter-info">'+upgrades(b)+'<p class="sub">Your unlocked items. Match equipment may differ.</p>'+
      (played?'<a class="strong" href="#mains/'+norm(b.name)+'">My Ranked stats with '+esc(entry?.name||b.name)+' →</a>':'')+
      (links?'<h3>On the draft shortlist</h3><div class="shortlist-links">'+links+'</div>':'')+
      (entry?'<a class="strong" href="https://brawlify.com/brawlers/'+entry.id+'" rel="noreferrer" target="_blank">Brawlify profile ↗</a>':'')+'</div>'
  }
  // Coordinates on the 230 × 350 layout, viewed from the blue side.
  // Each row marks an opening, a threat to check, a support angle and the objective.
  // They describe terrain only. The game does not report live positions.
  const landmarks={
    "hard-rock-mine":[[61,198,"Left bush exit"],[116,106,"Upper grass"],[162,189,"Right of the mine"],[115,175,"Gem mine"]],
    "gem-fort":[[88,208,"Lower grass"],[67,164,"Left bush lane"],[142,138,"Upper right gap"],[115,175,"Gem mine"]],
    "undermine":[[37,215,"Left bush lane"],[193,154,"Right bushes"],[148,189,"Right of the mine"],[115,175,"Gem mine"]],
    "double-swoosh":[[86,242,"Lower bush bend"],[177,173,"Right bush exit"],[74,177,"Left opening"],[115,175,"Gem mine"]],
    "kaboom-canyon":[[61,187,"Lower crossing"],[175,149,"Upper bushes"],[185,201,"Right crossing"],[115,51,"Enemy safe"]],
    "safe-zone":[[106,217,"Center crossing"],[190,128,"Right entrance"],[53,163,"Left approach"],[115,51,"Enemy safe"]],
    "hot-potato":[[85,217,"Lower bush bend"],[149,133,"Upper bush bend"],[176,192,"Right opening"],[115,51,"Enemy safe"]],
    "bridge-too-far":[[116,200,"Middle bridge"],[33,161,"Left bridge"],[192,188,"Right bridge"],[115,51,"Enemy safe"]],
    "shooting-star":[[109,216,"Left of the pool"],[167,117,"Right grass"],[55,185,"Left angle"],[115,168,"Blue star"]],
    "hideout":[[95,212,"Lower left gap"],[78,151,"Left grass"],[162,145,"Upper right angle"],[115,168,"Blue star"]],
    "layer-cake":[[65,185,"Left wall gap"],[152,138,"Upper bush exit"],[171,186,"Right approach"],[115,168,"Blue star"]],
    "dry-season":[[74,195,"Left sightline"],[197,199,"Right bushes"],[153,159,"Right sightline"],[115,168,"Blue star"]],
    "triple-dribble":[[82,182,"Left grass"],[158,146,"Right pillars"],[173,200,"Right passing lane"],[115,174,"Ball"]],
    "sneaky-fields":[[56,181,"Left bush lane"],[159,163,"Right bush lane"],[122,218,"Lower opening"],[115,174,"Ball"]],
    "pinball-dreams":[[75,189,"Left corner"],[167,166,"Right grass"],[165,217,"Lower right gap"],[115,174,"Ball"]],
    "center-stage":[[69,182,"Left wing"],[162,158,"Right wing"],[117,216,"Lower grass"],[115,174,"Ball"]],
    "open-business":[[113,221,"Lower entrance"],[171,147,"Right bushes"],[67,160,"Left angle"],[115,175,"Scoring zone",33]],
    "parallel-plays":[[129,219,"Home approach"],[45,154,"Left bush exit"],[157,158,"Far approach"],[65,255,"Home zone",33]],
    "ring-of-fire":[[71,215,"Left entrance"],[151,134,"Upper right gap"],[128,228,"Lower angle"],[115,175,"Scoring zone",33]],
    "dueling-beetles":[[63,191,"Left entrance"],[163,147,"Right entrance"],[172,207,"Right angle"],[115,175,"Scoring zone",33]],
    "belles-rock":[[76,183,"Left corner"],[166,141,"Right gap"],[135,222,"Lower right gap"],[115,168,"Center crossing"]],
    "flaring-phoenix":[[63,205,"Left opening"],[174,118,"Upper right bushes"],[133,218,"Lower bush line"],[115,168,"Center crossing"]],
    "out-in-the-open":[[83,208,"Left lane"],[182,155,"Right bushes"],[147,215,"Lower grass"],[115,168,"Center crossing"]],
    "new-horizons":[[73,212,"Left wall exit"],[173,158,"Right corner"],[149,213,"Right angle"],[115,168,"Center crossing"]]
  }
  function planGuide(m,cues){
    const points=landmarks[m.slug],img=picture(catalog.maps[m.slug],"plan-terrain",m.name+" map, blue side at the bottom",false)
    const mapped=!!(points&&img)
    const cards=cues.map(({label,name,tip,cls},i)=>{
      const tag=mapped?"button":"div"
      return '<'+tag+' class="play-cue '+cls+'"'+(mapped?' type="button" data-spot="'+i+'" aria-pressed="'+(i===0)+'"':'')+'>'+
        (mapped?'<span class="spot-number">'+(i+1)+'</span>':'')+(name?face(name):mode(m.mode))+
        '<span class="cue-copy"><strong>'+esc(label)+(name?' <span class="cue-name">'+esc(name)+'</span>':'')+'</strong>'+
        (mapped?'<span class="landmark">'+esc(points[i][2])+'</span>':'')+
        '<span class="cue-tip">'+esc(tip)+'</span></span></'+tag+'>'
    }).join("")
    if(!mapped)return '<div class="play-cues">'+cards+'</div>'
    const pins=points.map(([x,y,,r=15],i)=>
      '<g class="spot '+cues[i].cls+(i===0?' selected':'')+'" data-pin="'+i+'" transform="translate('+x+' '+y+')">'+
      '<circle class="spot-edge" r="'+r+'"/><circle class="spot-ring" r="'+r+'"/>'+
      '<g transform="translate(-'+Math.round(r*.72)+' -'+Math.round(r*.72)+')">'+
      '<circle class="spot-badge" r="8.6"/><text y="3.7" text-anchor="middle">'+(i+1)+'</text></g></g>').join("")
    return '<div class="plan-guide"><button type="button" class="plan-map" data-preview="'+esc(m.slug)+'" aria-label="Enlarge '+esc(m.name)+' with game plan">'+
      '<span class="map-surface">'+img+'<svg viewBox="0 0 230 350" aria-hidden="true">'+pins+'</svg></span>'+
      '<span class="map-action">⤢ Expand map</span></button>'+
      '<div class="play-cues">'+cards+'</div>'+
      '<div class="spot-tip" aria-live="polite"></div>'+
      '<p class="map-key">Tap a tip to highlight a suggested area. Blue starts below.</p></div>'
  }
  function selectSpot(guide,i){
    const control=guide.querySelector('[data-spot="'+i+'"]')
    if(!control)return
    guide.querySelectorAll("[data-spot]").forEach(b=>b.setAttribute("aria-pressed",String(b===control)))
    guide.querySelectorAll(".spot").forEach((s,j)=>s.classList.toggle("selected",j===Number(i)))
    const tip=guide.querySelector(".spot-tip")
    tip.replaceChildren(control.querySelector(".landmark").cloneNode(true),control.querySelector(".cue-tip").cloneNode(true))
    centerSpot(guide)
  }
  function mapHeading(m,tools=""){
    return '<div class="map-caption">'+mode(m.mode)+'<div><span class="eyebrow">'+esc(m.mode)+'</span><h2 id="art-title">'+esc(m.name)+'</h2></div>'+tools+'</div>'
  }
  function mapDetail(m){
    return mapHeading(m)+
      '<div class="map-canvas">'+picture(catalog.maps[m.slug],"full-map",m.name+" layout",false)+'</div><p class="map-cue">'+esc(m.cue)+'</p>'
  }
  function expandedPlan(m,guide){
    const d=el("art-view")
    const controls='<button type="button" data-toggle-pins>Hide markers</button><button type="button" data-zoom>2×</button>'
    const enlarged=guide.cloneNode(true),area=document.createElement("div")
    area.className="plan-map plan-scroll"
    area.tabIndex=0
    area.setAttribute("role","region")
    area.setAttribute("aria-label",m.name+" terrain")
    area.append(enlarged.querySelector(".map-surface"))
    enlarged.querySelector(".plan-map").replaceWith(area)
    show(mapHeading(m,controls),"expanded-plan")
    d.append(enlarged)
    selectSpot(enlarged,enlarged.querySelector('[data-spot][aria-pressed=true]').dataset.spot)
    setZoom(d,area.clientWidth<guide.querySelector(".plan-map").clientWidth)
    d.addEventListener("close",()=>{
      const active=enlarged.querySelector('[data-spot][aria-pressed=true]')
      if(active&&guide.isConnected)selectSpot(guide,active.dataset.spot)
      enlarged.remove()
    },{once:true})
  }
  function centerSpot(guide){
    const area=guide.querySelector(".plan-scroll.zoomed")
    if(!area)return
    const pin=area.querySelector(".selected .spot-ring").getBoundingClientRect(),box=area.getBoundingClientRect()
    area.scrollLeft+=pin.left+pin.width/2-box.left-box.width/2
    area.scrollTop+=pin.top+pin.height/2-box.top-box.height/2
  }
  function setZoom(d,zoomed){
    const button=d.querySelector("[data-zoom]"),guide=d.querySelector(".plan-guide")
    button.textContent=zoomed?"Fit":"2×"
    button.setAttribute("aria-label",zoomed?"Fit whole map":"Zoom map to 2×")
    guide.querySelector(".plan-scroll").classList.toggle("zoomed",zoomed)
    centerSpot(guide)
  }
  function setPins(guide,visible){
    const button=guide.closest("dialog")?.querySelector("[data-toggle-pins]")
    if(!button)return
    button.textContent=visible?"Hide markers":"Show markers"
    guide.querySelector(".plan-map").classList.toggle("no-pins",!visible)
  }
  function show(contents,type){
    const d=el("art-view")
    if(!d||!d.showModal)return
    d.className=type
    d.innerHTML='<button class="close-art" aria-label="Close" autofocus>×</button>'+contents
    d.showModal()
    d.scrollTop=0
  }
  document.addEventListener?.("error",e=>{
    if(e.target?.classList?.contains("asset"))(e.target.closest(".map-zoom,.view-fighter")||e.target).hidden=true
  },true)
  document.addEventListener?.("click",e=>{
    const control=e.target.closest?.("button, a, dialog")
    if(!control)return
    const d=el("art-view")
    if(d?.open&&(control===d&&e.target===d||control.matches(".close-art, a[href^='#']"))){d.close();return}
    const pin=e.target.closest?.("[data-pin]")
    if(pin)selectSpot(pin.closest(".plan-guide"),pin.dataset.pin)
    if(control.dataset.spot!=null){
      const guide=control.closest(".plan-guide")
      setPins(guide,true)
      selectSpot(guide,control.dataset.spot)
    }else if(control.dataset.togglePins!=null){
      setPins(d.querySelector(".plan-guide"),!!d.querySelector(".no-pins"))
    }else if(control.dataset.zoom!=null){
      setZoom(d,!d.querySelector(".zoomed"))
    }else if(control.dataset.preview){
      const m=rankedMaps.find(m=>m.slug===control.dataset.preview)
      const guide=control.closest("#turn-board")?.querySelector(".plan-guide")
      if(m&&guide)expandedPlan(m,guide)
      else if(m)show(mapDetail(m),"map-detail")
    }
    if(control.dataset.fighter){
      const b=roster().find(b=>norm(b.name)===control.dataset.fighter)
      if(b)show(details(b),"fighter-detail")
    }
  })
  return {face,profile,mode,rankIcon,map,preview,findMap,upgrades,gallery,bindGallery,tiles,compareRoster,details,mapDetail,planGuide,selectSpot,loadout}
})()
