// The editor writes the scene graph out of order. Only follow reachable steps.
// Keep paths deterministic so saving a branch and a line number can restore it.
const languageIndex = {zh:0,en:2,ja:4,ko:6};
const cueDelay = (seconds,lang) => Math.max(0,Number(typeof seconds==="number"?seconds:seconds?.[languageIndex[lang]] ?? seconds?.[0]) || 0);
const normalize = name => name?.trim().toLowerCase();

function track(channels,lang) {
  const timeline=[];
  for (const raw of channels?.[lang]?.split("|") || []) {
    const [name,from,to]=raw.split("#");
    const at=Number(from||0), end=Number(to);
    if(!name || name==="_auto" || !Number.isFinite(at))continue;
    timeline.push({name,at,...(end>at?{end}:{})});
  }
  return timeline;
}

export function expandReels(reels, decisions, cast, catalog, lang) {
  const byName=new Map();
  for(const c of catalog){
    if(c.nameZh)byName.set(normalize(c.nameZh),c.charId);
    if(c.nameEn)byName.set(normalize(c.nameEn),c.charId);
  }
  const lines=[];
  for(const {id,start,frames} of reels){
    let step=start, bg="", music=[], stages=[];
    const startIndex=lines.length;
    const visited=new Set();
    while(frames[step]&&!visited.has(step)){
      visited.add(step);
      const frame=frames[step];
      bg=frame.bg||bg;
      const fx=[], events=[];
      for(const [audio,op,delays,gain,ramp] of frame.fx||[]){
        const cue={audio,op,gain:gain??1,fade:cueDelay(ramp,lang),delay:cueDelay(delays,lang)};
        events.push(cue);
        if(op===0)music=[cue,...music.filter(m=>m.audio!==audio)];
        if(op===1&&gain>0)fx.push(cue);
        if(op===2)music=music.filter(m=>m.audio!==audio);
        if(op===3)music=music.map(m=>m.audio===audio?{...m,gain}:m);
      }
      const timing={hold:cueDelay(frame.hold,lang),read:cueDelay(frame.read,lang),
        textDelay:cueDelay(frame.textDelay,lang),fade:cueDelay(frame.fade,lang),card:frame.card,events};
      if(!frame.text)stages.push({step,bg,fx,music,...timing});
      if(frame.text){
        const speaker=frame.names?.zh||"";
        // This character's name is withheld for the first meeting. Keep the
        // subtitle as written even when the story file identifies the rig.
        const masked=id===101435&&frame.cast?.find(a=>[4020,4030].includes(a[0]));
        const slot=masked||frame.cast?.find(a=>normalize(cast[a[0]])===normalize(speaker)) ||
          frame.cast?.find(a=>a[2]?.[lang]&&!cast[a[0]]);
        // Full-screen illustrations already include the actors.
        const solo=!frame.cast&&!frame.title&&!/(?:cg\/|\/at_|heiping)/.test(bg);
        const heroId=masked?"3161":slot||solo?byName.get(normalize(speaker)):undefined;
        const animation=slot?{mouth:track(slot[2],lang),motion:track(slot[3],lang),face:track(slot[4],lang)}:null;
        lines.push({script:id,step,speaker,names:frame.names,text:frame.text,title:!!frame.title,heroId,
          animation,position:slot?.[1]??1,audio:frame.audio,delay:cueDelay(frame.delay,lang),bg,fx,music,
          ...timing,stages,translated:frame.translated});
        stages=[];
      }
      const key=id+"-"+step;
      let next=frame.next;
      if(frame.options?.length&&lines.length){
        const line=lines.at(-1);
        line.options=frame.options;
        line.key=key;
        const choice=decisions[key];
        next=frame.options[choice]?.[1]??next;
        if(choice===undefined&&frame.options.length>1) return lines;
      }
      step=next;
    }
    if(stages.length && lines.length>startIndex)lines.at(-1).outro=stages;
  }
  return lines;
}

// Only fold clips into a continuous performance when their frames belong to
// the selected story path. Stop before the next uncovered line or branch.
export function sceneCuts(reels,library,lines,from) {
  const positions=new Map(lines.map((l,n)=>[l.script+"-"+l.step,n]));
  let next=from;
  const cuts=[];
  for(const {id,frames} of reels){
    for(const cut of library[id]||[]){
      const indices=cut.cues.map(([step])=>positions.get(id+"-"+step)).filter(Number.isInteger);
      if(!indices.length||indices[0]!==next)continue;
      const end=indices.at(-1);
      if(end-next+1!==indices.length||indices.some(n=>lines[n].options?.length>1))continue;
      cuts.push({...cut,frames});
      next=end+1;
    }
  }
  return {cuts,next};
}

// Group the additional scenario files by their editorial title without
// attaching unlisted scenarios to unrelated chapter or character IDs.
export function extraChapters(chapters,scripts) {
  const seen=new Set(chapters.flatMap(c=>c.entries.flatMap(e=>e.storyIds.map(String))));
  const groups=new Map();
  for(const [id,{name}] of Object.entries(scripts)){
    if(seen.has(id)||Number(id)<100000||/测试/.test(name))continue;
    const title=name.replace(/(?:【[^】]*】)?-?\d+(?:\.\d+)?$/,"")
      .replace(/【[^】]+】$/,"").replace(/荒原经营驯化.*$/,"荒原经营驯化")||name;
    if(!groups.has(title))groups.set(title,[]);
    groups.get(title).push({id:1_000_000_000+Number(id),storyIds:[Number(id)],name});
  }
  return [...groups].map(([title,entries],i)=>({title,entries,id:71001+i,kind:"extra"}));
}
