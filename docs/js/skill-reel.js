// Skill previews run in an isolated practice session, never in a saved formation.
import { InteractiveBattleSession } from "./sim-engine.js";
import { getLang } from "./i18n.js";
import { fightSkin } from "./combat-roster.js";
import { previewRoster } from "./aisling-preview.js";
import { resUrl, openMediaPacks } from "./reslib.js";
const params = new URLSearchParams(globalThis.location?.search);
const tr = (zh,en) => getLang()==="zh" ? zh : en;
export const isSkillReel = params.get("mode")==="skills";
export const focusUltimate = isSkillReel && params.get("skill")==="ult";
const slots=["s1","s2","ult"];
const name = ch => tr(ch.nameZh||ch.nameEn,ch.nameEn||ch.nameZh);

export function practiceConfig(index){
  const hero = index.get(params.get("hero")) || index.get("3066") || index.values().next().value;
  const skin = hero.skins.find(s=>s.skinId===fightSkin(params.get("skin"))) ||
    (params.has("hero") ? hero.skins[0] : hero.skins.find(s=>s.skinId==="306604") || hero.skins[0]);

  return {
    slots:[{charId:hero.id,skinId:skin.skinId}],
    enemySlots:["enemy_dummy_single","enemy_dummy_aoe"],enemyAttacks:false,seed:1999,turns:3
  };
}

export function skillEvents(config,seed){
  const session = new InteractiveBattleSession({...config,enemyAttacks:false},seed);
  session.allyStates[0].moxie=5;
  session.queue=slots.map((slot,uid)=>({type:"card",card:{
    memberIdx:0,slot,uid,rank:1,isUlt:slot==="ult"
  }}));
  const events=session.executeTurn().filter(ev=>ev.actorIdx===0 && ev.side!=="enemy" && slots.includes(ev.skillSlot));
  if(params.get("cut")==="short" && session.members[0].skinId==="315501"){
    const ult=events.find(ev=>ev.skillSlot==="ult");
    if(ult)ult.timeline="sxnwhnj_315501_unique_1";
  }
  return events;
}

export function mountSkillMenu(state,{pause,resume,jump}){
  const member=state.members[0];
  const roles=previewRoster(state.characters);
  const btn=document.createElement("button");
  btn.className="btn";
  btn.id="skillPicker";
  btn.textContent=tr("选角色","Cast");
  const bar=document.getElementById("replayControlsBar");
  if(state.stage?._effects?.[0]?.preview){
    const note=document.createElement("small");
    note.textContent=tr("动作预览 · 暂无原版过场","Motion preview · Cinematic unavailable");
    bar.prepend(note);
  } else if(!state.stage?._effects?.[0]?.atlas){
    const load=document.createElement("button");
    load.className="btn active";load.type="button";
    load.textContent=tr("无法载入 · 重试","Retry scene");
    load.onclick=()=>location.reload();
    bar.prepend(load);
  }
  bar.prepend(btn);
  const d=document.createElement("dialog");
  d.className="reel-picker";
  document.body.append(d);
  const add=(node,tag,text,cls)=>{
    const el=document.createElement(tag);
    el.textContent=text;
    if(cls) el.className=cls;
    node.append(el);
    return el;
  };
  const header=add(d,"header","");
  const heading=add(header,"h2",tr("全角色技能演出","Skill performances"));
  heading.id="skillPickerTitle";
  d.setAttribute("aria-labelledby",heading.id);
  add(header,"button",tr("关闭","Close"),"btn").onclick=()=>d.close();
  const query=add(d,"input","");
  query.type="search";
  query.placeholder=tr("查找角色、编号或衣着","Search names, IDs or garments");
  query.setAttribute("aria-label",query.placeholder);
  const options=add(d,"div","","reel-filter");
  const cuts=add(options,"button",tr("仅有过场视频","Cinematic cuts"),"btn");
  cuts.hidden=true;
  cuts.setAttribute("aria-pressed","false");
  add(options,"button",tr("高清与离线下载","Downloads"),"btn").onclick=openMediaPacks;
  const count=add(options,"small","");
  const list=add(d,"div","","reel-list");
  let onlyVideo=false, wasPlaying=false;
  const videoSkins=new Set();
  function render(){
    const q=query.value.toLowerCase().trim();
    list.replaceChildren();
    for(const hero of roles){
      const skins=hero.skins.filter(s=>
        (!onlyVideo||videoSkins.has(s.skinId)) &&
        [hero.id,hero.nameZh,hero.nameEn,s.skinId,s.nameZh,s.nameEn].join(" ").toLowerCase().includes(q));
      if(!skins.length)continue;
      const row=add(list,"section","");
      const img=add(row,"img","");
      img.loading="lazy";img.alt="";img.src=hero.thumb;
      const col=add(row,"div","");
      add(col,"strong",name(hero));
      const garments=add(col,"div","");
      for(const skin of skins){
        const label=(videoSkins.has(skin.skinId)?"▶ ":"")+(name(skin)||skin.skinId);
        const a=add(garments,"a",label);
        a.dataset.skin=skin.skinId;
        a.href="battle.html?mode=skills&hero="+hero.id+"&skin="+skin.skinId+(onlyVideo?"&skill=ult":"");
        if(skin.skinId==="315501"){
          const short=add(garments,"a",tr("▶ 终结技短版","▶ Short cut"));
          short.href="battle.html?mode=skills&hero=3155&skin=315501&skill=ult&cut=short";
        }
        if(isSkillReel && member.skinId===skin.skinId) a.setAttribute("aria-current","true");
      }
    }
    count.textContent=list.childElementCount+" / "+roles.length;
  }
  cuts.onclick=()=>{onlyVideo=!onlyVideo;cuts.setAttribute("aria-pressed",String(onlyVideo));render();};
  query.oninput=render;
  d.onclose=()=>{if(wasPlaying)resume();};
  btn.onclick=()=>{
    wasPlaying=state.demoPlaying;
    if(wasPlaying)pause();
    render();d.showModal();query.focus();
  };
  fetch(resUrl("video/cues.json")).then(r=>r.ok?r.json():null).then(cues=>{
    for(const key of Object.keys(cues?.videos||{})){
      const id=key.match(/_(3\d{5})/);
      if(id)videoSkins.add(id[1]);
    }
    cuts.hidden=!videoSkins.size;
    if(d.open) render();
  }).catch(()=>{});
  if(!isSkillReel)return;
  const strip=add(bar,"div","","reel-skills");
  for(const [i,slot] of slots.entries()){
    const b=add(strip,"button",member.skills[slot]?.nameZh||slot,"btn");
    b.dataset.slot=slot;
    b.onclick=()=>jump(i);
  }
  document.body.classList.add("skill-preview");
}
