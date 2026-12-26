import { applyStaticI18n, bindLangToggle, getLang } from "./i18n.js";
import { audioHub } from "./audio-hub.js";
import { languages, localText } from "./media-library.js";
import { ModelStage } from "./viewer.js";
import { birthdayCatalog, birthdayLines } from "./birthdays.js";
import { parseStoryInput } from "./text-import.js";
import { resUrl, openMediaPacks } from "./reslib.js";
import { expandReels, extraChapters, sceneCuts } from "./story-reel.js";
import {readingReady,readStep,title,englishSource,englishSourceURL} from "./reading.js";
import { moviePlayer } from "./story-video.js";

const $ = id => document.getElementById(id);
const tr = (zh,en) => getLang()==="zh" ? zh : en;
const cinema=moviePlayer(tr,()=>$("subtitles").value||getLang());
const names = () => ({
  all:tr("全部","All"), main:tr("主线","Main"), hero:tr("角色故事","Characters"),
  cg:tr("插图","CG"), local:tr("已导入","Local"),
  birthday:tr("生日","Birthdays"), extra:tr("活动与支线","Side stories")
});
const params = new URLSearchParams(location.search);
const progressKey = "ninepets-reading-position";
const scenes = ["riverside","nightwoods","storm","suitcase"];
const scene = chapter => 'url("assets/fight/scene-' + scenes[(chapter.id-1)%scenes.length] + '.webp")';
const characters = new Map();
const portraits = new Map();
function thumbnail(id,badge=false,original=true){
  const card=portraits.get(String(id));
  if(original&&card?.cardThumb)return card.cardThumb;
  if(original&&card?.thumb)return card.thumb;
  if(original&&card?.profileImage)return resUrl(card.profileImage);
  const symbol=card?.afflatus?.toLowerCase();
  return badge&&/^(star|plant|intellect|beast|mineral|spirit)$/.test(symbol)?"assets/icons/afflatus-"+symbol+".webp":"";
}
let chapters=[], selected, section="all", lastRead, entries=[], entry, lines=[], cursor=0;
let catalog=[], birthdayVolume, notes={}, linkedSearch=false;
let imageUrl, templateUrl, actor="", ctrl, auto=false, timer, seq=0, awaiting=false;
let compressed=false,scripts={},coverage={},cast={},backgrounds={},videos={},reels,decisions={},opening=0,musicId,backdropURL;
let loading,hasAudio=false,voiceEvents,gate=false;
const cues=new Set();
const reelIds = row => row.storyIds?.filter(id=>scripts[id])||[];
const canRead = row => lookupLines(row).length || reelIds(row).length;
const imageFor = path => backgrounds[path] ? resUrl("story/bg/"+backgrounds[path]+".webp") : "";
const readReels = () => expandReels(reels,decisions,cast,catalog,audioHub.lang);
try { lastRead = JSON.parse(localStorage.getItem(progressKey)); } catch {}
const stage = new ModelStage($("cast"),$("overlay"),{
  onReady(control) {
    if(cinema.active||!actor||!$("reader").open)return;
    ctrl=control;
    $("understudy").hidden=true;
    adjustPortrait();
    if (audioHub.current) stage.followVoice(audioHub.current, ctrl);
  }
});
// Cubism already projects into the viewport. With the taller cinematic frame,
// hold its model scale constant when the browser or dialog changes dimensions.
function adjustPortrait(){
  if(!reels||ctrl?.kind!=="live2d"||!stage.live2dModel)return;
  stage.zoom=.8/stage.baseScale;
  stage._applyTransform();
}
new ResizeObserver(adjustPortrait).observe($("cast"));
const add=(parent,tag,text)=>{
  const el=document.createElement(tag);
  el.textContent=text;
  parent.append(el);
  return el;
};
async function json(url,signal){
  const r=await fetch(url,{signal});
  if(!r.ok) throw Error(r.status);
  return r.json();
}
function lookupLines(row){
  if(row.lines)return row.lines;
  const direct=audioHub.getStory(row.id);
  return direct.length ? direct : row.storyIds.flatMap(id=>audioHub.getScript(id));
}
const wikiPath = title => "https://res1999.huijiwiki.com/wiki/" + title.split("/").map(encodeURIComponent).join("/");
function chapterSource(c, row){
  if(c.kind==="extra")return wikiPath("Data:Story/"+(row||c.entries[0]).storyIds[0]+".json");
  if(c.kind==="cg")return wikiPath("CG/主线剧情");
  if(c.hero)return wikiPath(c.hero+"·"+c.title);
  return wikiPath("章节列表/主线故事")+"#:~:text="+encodeURIComponent(row?.name||c.title);
}
function showSources(row){
  $("sources").replaceChildren();
  const link=(title,url)=>{
    const a=add($("sources"),"a",title+" ↗");
    a.href=url;a.target="_blank";a.rel="noopener noreferrer";
  };
  link(tr("灰机 Wiki 章节","Wiki chapter"),chapterSource(selected,row));
  for(const id of row.storyIds)link(tr("分段数据 ","Story data ")+id,wikiPath("Data:Story/"+id+".json"));
}
function buildBirthdays(bios){
  const entries=Object.entries(bios).map(([heroId,bio])=>({
    id:"birthday-"+heroId,heroId,born:bio.birthday,name:bio.name,storyIds:[],lines:birthdayLines(heroId,bio)
  }));
  const dateKey=r=>r.born.split("/").reduce((n,v)=>n*100+Number(v),0);
  entries.sort((a,b)=>dateKey(a)-dateKey(b)||a.name.localeCompare(b.name,"zh"));
  return {id:70001,kind:"birthday",title:tr("生日故事","Birthday stories"),entries};
}
// Counts are per scripted audio cue, including alternate branches. Narration
// without a recording ID is excluded from the denominator.
function englishCoverage(ids){
  let total=0, en=0;
  for(const id of ids){
    if(!coverage[id])return null;
    total+=coverage[id][0];
    en+=coverage[id][2];
  }
  return {total,en};
}
function recordingLabel(ids){
  const counts=englishCoverage(ids);
  if(!counts)return tr("播放对白 →","Play dialogue →");
  if(!counts.total)return tr("文字阅读 →","Read text →");
  if(!counts.en)return tr("暂无英文录音 →","No English audio →");
  return tr("英文配音 ","EN voice ")+counts.en+"/"+counts.total+" →";
}
const langNames=["中文","English","日本語","한국어"];
function syncVoice(){
  $("storyVoice").options[0].text=tr("跟随页面 · 中文","Follow page · English");
  $("storyVoice").value=audioHub.settings.lang;
  $("storyVoiceControl").hidden=!reels||!lines.length;
  if(!reels)return;
  const cues=lines.filter(line=>line.audio&&!audioHub.sharedStorySound(line.audio));
  const count=cues.filter(line=>audioHub.getClip(line)).length;
  $("voiceCount").textContent=cues.length ? count+"/"+cues.length : tr("纯文字","Text only");
  $("voiceCount").title=tr("当前剧情路线可用录音 / 有录音编号的对白","Available recordings / scripted cues on this path");
}
function matches(chapter,row,q) {
  const filter=$("voiceFilter").value;
  if(filter){
    const count=englishCoverage(reelIds(row));
    if(!count?.en || (filter==="full"&&count.en<count.total))return false;
  }
  const content=lookupLines(row);
  if(section==="local"&&(row.lines||!content.length))return false;
  return !q||[title(chapter.title),title(row.name),title(chapter.hero),chapter.id,chapter.hero,chapter.heroId,chapter.title,row.name,row.born,row.episode,row.id,...row.storyIds,
    ...content.flatMap(l=>[l.speaker,l.heroId,l.audio,...(typeof l.text==="string"?[l.text]:Object.values(l.text))])]
    .some(t=>t!=null&&String(t).toLowerCase().includes(q));
}
function drawNav(reset=false){
  const q=$("find").value.trim().toLowerCase();
  const choices=chapters.filter(c=>section==="all"||section==="local"||(section==="hero"?!!c.hero:c.kind===section))
    .map(c=>[c,c.entries.filter(row=>matches(c,row,q))]).filter(([,rows])=>rows.length);
  if(reset||!choices.some(([c])=>c===selected)) selected=choices[0]?.[0];
  entries=choices.find(([c])=>c===selected)?.[1] || [];
  $("chapters").replaceChildren();
  $("mobileChapter").replaceChildren();
  $("sections").replaceChildren();
  for (const [code,name] of Object.entries(names())) {
    const btn=add($("sections"),"button",name);
    btn.className="btn"+(section===code?" active":"");
    btn.setAttribute("aria-pressed",String(section===code));
    btn.onclick=()=>{
      if(linkedSearch&&section!==code){
        $("find").value="";
        linkedSearch=false;
      }
      section=code;
      drawNav(true);
    };
  }
  for(const [c,rows] of choices) {
    $("mobileChapter").add(new Option(title(c.title)+" · "+rows.length,c.id,false,c===selected));
    const btn=add($("chapters"),"button","");
    add(btn,"small",c===birthdayVolume?"✧":c.kind==="extra"?"◇":String(c.id).padStart(2,"0"));
    add(btn,"strong",title(c.title));
    add(btn,"small",rows.length);
    if(c===selected)btn.setAttribute("aria-current","true");
    btn.onclick=()=>{selected=c;drawNav()};
  }
  const current=$("chapters").querySelector("[aria-current]");
  if(current){
    const box=$("chapters");
    const y=current.offsetTop-box.offsetTop;
    if(y<box.scrollTop || y+current.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=y-40;
  }
  $("volume").hidden=!selected;
  $("empty").hidden=!!selected;
  $("empty").textContent=section==="local"?tr("没有符合条件的本地剧情。可从音频设置导入清单。","No matching local stories. Import a manifest in Audio."):tr("未找到匹配条目","No matching entries");
  $("mobileChapter").disabled=!selected;
  if(!selected)return;
  const c=selected;
  const isBirthday=c===birthdayVolume;
  const story=isBirthday?entries[0]:birthdayVolume.entries.find(e=>e.heroId===String(c.heroId));
  const available=entries.filter(e=>reelIds(e).length);
  const first=available[0];
  const cover=first&&imageFor(scripts[reelIds(first)[0]].cover);
  $("cover").style.backgroundImage=cover?'url("'+cover+'"),'+scene(c):scene(c);
  $("perform").hidden=!first;
  $("perform").onclick=()=>launch(first,{mode:"perform"});
  const portrait=$("coverPortrait");
  const portraitId=c.heroId||story?.heroId;
  portrait.hidden=!thumbnail(portraitId);
  if(!portrait.hidden){
    portrait.onerror=()=>{portrait.hidden=true};
    portrait.src=thumbnail(portraitId);
  }
  $("volumeNumber").textContent=isBirthday?tr("角色档案","Character archive"):(c.hero?names().hero:names()[c.kind])+"   /   "+String(c.id).padStart(2,"0");
  $("volumeTitle").textContent=title(c.title);
  const count=entries.filter(e=>lookupLines(e).length).length;
  $("volumeMeta").textContent=isBirthday?
    entries.length+tr(" 位角色 · "," characters · ")+entries.reduce((n,e)=>n+e.lines.length,0)+tr(" 段故事"," passages")
    :[title(c.hero),entries.length+tr(" 个条目"," entries"),available.length?available.length+tr(" 段演出"," performances"):"",count?count+tr(" 个已导入"," imported"):""].filter(Boolean).join("    ·    ");
  $("readStory").hidden=!story;
  if(story){
    $("readStory").textContent=isBirthday?tr("阅读 · ","Read · ")+title(story.name):tr("阅读生日故事","Birthday stories");
    $("readStory").onclick=()=>openEntry(story);
  }
  $("chapterWiki").hidden=isBirthday;
  if(!isBirthday){
    $("chapterWiki").href=chapterSource(c);
    $("chapterWiki").textContent=tr("灰机 Wiki ↗","Wiki ↗");
  }
  const note=notes[c.id];
  $("chapterNote").hidden=!note;
  if(note){
    $("chapterNote").querySelector("span").textContent=title(note.text);
    const a=$("chapterNote").querySelector("a");
    a.textContent=tr("导读来源 ↗","Source ↗");a.href=note.url;
    $("readStory").hidden=false;
    $("readStory").textContent=tr("阅读导读","Read introduction");
    $("readStory").onclick=()=>openEntry({name:c.title,lines:[{
      speaker:tr("章节导读","Chapter introduction"),text:title(note.text),chapterNote:c.id
    }]});
  }
  $("profile").hidden=!c.heroId;
  if(c.heroId){
    $("profile").href="character.html?id="+c.heroId;
    $("profile").textContent=title(c.hero)+tr(" · 角色与语音 →"," · Voice archive →");
  }
  $("help").textContent=isBirthday?tr("按生日排列。选择角色，阅读生日故事。","Listed by birthday. Choose a character to read."):
    first?tr("选择一段开始演出，可用 ← → 切换对白。","Choose a scene. Use ← and → to move between lines."):
    tr("选择条目查看资料。","Choose an entry to view its sources.");
  $("continue").hidden=!lastRead||!chapters.some(ch=>ch.entries.some(e=>e.id===lastRead.entry&&canRead(e)));
  $("entries").replaceChildren();
  $("entries").classList.toggle("birthday-grid",isBirthday);
  for (const row of entries) {
    const btn=add($("entries"),"button","");
    if(isBirthday){
      const img=add(btn,"img","");
      img.alt="";img.loading="lazy";
      const thumb=thumbnail(row.heroId,true);
      img.onerror=()=>{
        img.onerror=null;
        const icon=thumbnail(row.heroId,true,false);
        if(icon)img.src=icon;
        else img.hidden=true;
      };
      if(thumb)img.src=thumb;
      else img.hidden=true;
      add(btn,"strong",title(row.name));
      add(btn,"small",row.born);
      add(btn,"span",row.lines.length+tr(" 段 · 阅读"," passages · Read")).className="ready";
      btn.onclick=()=>openEntry(row);
      continue;
    }
    add(btn,"small",c.kind==="extra"?row.storyIds[0]:row.id);
    add(btn,"strong",title(row.name));
    const scriptsReady=reelIds(row);
    const total=scriptsReady.reduce((n,id)=>n+scripts[id].lines,0);
    const film=scriptsReady.some(id=>videos[id]?.length)?tr(" · 含过场"," · Cutscene"):"";
    add(btn,"span",total?total+tr(" 句"," lines")+film:row.storyIds.length?"ID  "+row.storyIds.join(" · "):c.kind==="cg"?tr("插图索引","CG index"):tr("剧情组","Story group"));
    const lineCount=lookupLines(row).length;
    const state=add(btn,"span",lineCount?lineCount+tr(" 句 · 阅读 →"," lines · Read →"):total?recordingLabel(scriptsReady):tr("查看资料 →","View sources →"));
    if(lineCount||total)state.className="ready";
    btn.onclick=()=>launch(row);
  }
}

async function launch(row,{start=0,choices={},script=null,mode="line"}={}) {
  const all=reelIds(row);
  const ids=all.slice(Math.max(0,all.indexOf(Number(script))));
  if(!ids.length||lookupLines(row).length)return openEntry(row,start);
  if(mode==="perform"&&ids.some(id=>videos[id]?.length))cinema.unlock();
  const ticket=++opening;
  loading?.abort();
  loading=new AbortController();
  setAuto(false);stopLine();releaseScene();audioHub.music(null);
  cinema.close();
  $("entryTitle").textContent=title(row.name);
  for(const id of ["missing","playback","watch","editStory","retryScene","storyVoiceControl"])$(id).hidden=true;
  $("sceneLoad").hidden=false;
  $("sceneLoad").setAttribute("aria-busy","true");
  $("loadStatus").textContent=tr("正在载入剧情和配音…","Loading scene and audio…");
  if(!$("reader").open)$("reader").showModal();
  $("close").focus({preventScroll:true});
  try {
    const [parts,ready]=await Promise.all([
      Promise.all(ids.map(async id=>({id,...await readStep(id,compressed,loading.signal)}))),
      audioHub.loadResAudio()
    ]);
    if(ticket!==opening||!$("reader").open)return;
    hasAudio=ready;
    openEntry(row,start,false,{parts,choices,mode});
  } catch {
    if(ticket!==opening)return;
    $("sceneLoad").setAttribute("aria-busy","false");
    $("loadStatus").textContent=tr("未能载入这段剧情。请检查网络后重试。","Could not load this scene. Check your connection and try again.");
    $("retryScene").hidden=false;
    $("retryScene").onclick=()=>launch(row,{start,choices,script,mode});
  }
}
function nextEntry(){
  const n=entries.indexOf(entry);
  return reels&&n>=0&&entries[n+1]&&canRead(entries[n+1])?entries[n+1]:null;
}
function releaseScene(){
  actor="";ctrl=null;
  $("understudy").hidden=true;
  stage.loadToken++;
  stage.destroyCurrent();
  stage.setOverlay("");
}
async function setActor(line) {
  const key=line.heroId?line.heroId+":"+String(line.skinId||0):"";
  $("scene").dataset.position=line.position??1;
  if(key===actor)return;
  releaseScene();
  actor=key;
  const ticket=stage.loadToken;
  if(!line.heroId)return;
  if(reels&&thumbnail(line.heroId)){
    const portrait=$("understudy");
    portrait.onerror=()=>{portrait.hidden=true};
    portrait.src=thumbnail(line.heroId);
    portrait.hidden=false;
  }
  try {
    const card=portraits.get(String(line.heroId));
    if(card?.profileModel&&stage.loadProfileLive2D){
      await stage.loadProfileLive2D(card.profileModel);
      return;
    }
    if(card?.profileOnly)return;
    if(!characters.has(line.heroId)){
      const request=json("registry/v1/characters/"+line.heroId+".json");
      characters.set(line.heroId,request);
      request.catch(()=>characters.delete(line.heroId));
    }
    const info=await characters.get(line.heroId);
    if(ticket!==stage.loadToken||!$("reader").open)return;
    const skins=info.character.skins;
    const skin=(line.skinId?skins.find(s=>Number(s.skinId)===line.skinId):skins[0]);
    const model=skin?.models;
    if(model?.live2d)await stage.loadLive2D(model.live2d);
    else if(model?.standingSpine)await stage.loadSpine(model.standingSpine,"",true);
  }catch{if(actor===key)stage.setOverlay("")}
}
function setBackdrop(line) {
  const url=imageFor(line.bg);
  const dark=/heiping/.test(line.bg);
  $("scene").classList.toggle("intertitle",Boolean(line.title));
  const fallback=scene(selected||{id:1});
  $("scene").style.backgroundImage=dark||url?"none":imageUrl?'url("'+imageUrl+'")':fallback;
  if(url===backdropURL)return;
  backdropURL=url;
  const layer=$("backdrop");
  layer.replaceChildren();
  if(!url)return;
  const img=new Image();
  img.alt="";
  img.onload=()=>{if(backdropURL===url)layer.replaceChildren(img)};
  img.onerror=()=>{
    if(backdropURL!==url)return;
    layer.replaceChildren();
    backdropURL=null;
    if(!dark)$("scene").style.backgroundImage=fallback;
  };
  img.src=url;
}
const rate=()=>Number($("rate").value)||1;
let staging=false,lineStart=0;
function later(fn,seconds){
  const id=setTimeout(()=>{cues.delete(id);fn()},seconds*1000/rate());
  cues.add(id);
}
function warmLine(line){
  if(!line)return;
  if(line.audio&&audioHub.settings.voice)audioHub.warm(line.audio);
  for(const e of line.events||[])if((e.op===0&&audioHub.settings.music)||(e.op===1&&audioHub.settings.effects))audioHub.warm(e.audio,e.op?"sfx":"music");
}
function soundStage(line,restore=false){
  function trigger(cue){
    const {audio,op,gain,fade}=cue;
    if(op===0){
      if(!audioHub.hasEvent(audio,"music"))return;
      musicId=audio;
      audioHub.playEvent(audio,{channel:"music",gain,fade:fade/rate()});
    }else if(op===1&&gain>0){
      audioHub.playEvent(audio,{channel:"sfx",gain,speed:rate()});
    }else if(op===2&&musicId===audio){
      musicId=undefined;
      if(fade)audioHub.ramp(audioHub.bgm,0,fade/rate(),true);
      else audioHub.stopEvent("music");
    }else if(op===3&&musicId===audio){
      audioHub.ramp(audioHub.bgm,gain,fade/rate());
    }else if(op===4){
      for(const el of audioHub.effects)if(el.eventId===audio){el.pause();el.dispose?.();audioHub.effects.delete(el)}
    }
  }
  if(restore){
    const active=line.music.find(c=>audioHub.hasEvent(c.audio,"music"));
    if(!active){audioHub.stopEvent("music");musicId=undefined}
    else if(active.audio!==musicId&&!line.events.some(e=>e.op===0&&e.audio===active.audio))trigger(active);
  }
  for(const cue of line.events){
    if(cue.delay)later(()=>trigger(cue),cue.delay);
    else trigger(cue);
  }
}
function playStages(steps,done){
  const token=seq,scene=$("scene"),card=$("sceneCard");
  staging=true;
  $("options").hidden=true;
  $("forward").disabled=false;
  $("forward").textContent=tr("跳过转场","Skip intro");
  $("replay").hidden=$("pause").hidden=true;
  $("back").disabled=cursor===0;
  $("position").textContent=(cursor+1)+" / "+lines.length;
  let index=0;
  const run=()=>{
    if(token!==seq)return;
    const step=steps[index++];
    if(!step){
      staging=false;
      scene.classList.remove("staging");
      card.hidden=true;
      done();
      return;
    }
    if(steps[index])warmLine(steps[index]);
    else warmLine(lines[cursor]);
    const changed=imageFor(step.bg)!==backdropURL;
    scene.style.setProperty("--fade",(changed?step.fade/rate():0)+"s");
    if(changed){scene.classList.remove("staging");void scene.offsetWidth}
    scene.classList.add("staging");
    setBackdrop(step);
    soundStage(step);
    card.hidden=!step.card;
    if(step.card){
      const [kind,name,part]=step.card;
      card.classList.toggle("location",kind===1);
      card.querySelector("small").textContent=part||"";
      card.querySelector("strong").textContent=localText(name,$("subtitles").value||getLang());
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches)
        card.animate([{opacity:0},{opacity:1,offset:.19},{opacity:1,offset:.84},{opacity:0}],{duration:step.hold*1000/rate()});
    }
    later(run,step.hold);
  };
  run();
}
function stopLine(continuous=false) {
  seq++;
  voiceEvents?.abort();
  gate=false;
  $("startSound").hidden=true;
  $("lineChinese").hidden=true;
  clearTimeout(timer);
  staging=false;
  $("scene").classList.remove("staging");
  $("sceneCard").hidden=true;
  $("text").parentElement.style.visibility="";
  if(!continuous){
    for(const timeout of cues)clearTimeout(timeout);
    cues.clear();
    if(reels)audioHub.stopEvent("sfx");
  }
  awaiting=false;
  $("pause").hidden=true;
  audioHub.stopVoice();
  if(imageUrl)URL.revokeObjectURL(imageUrl);
  imageUrl=null;
}
function setAuto(value) {
  auto=value;
  if(!auto&&!awaiting)clearTimeout(timer);
  $("auto").setAttribute("aria-pressed",String(value));
  $("auto").textContent=value?tr("停止自动","Stop auto"):tr("自动","Auto");
}
function advance(token,delay){
  if(token!==seq||!auto)return;
  if(lines[cursor]?.options?.length>1)return;
  timer=setTimeout(()=>{
    if(token!==seq||!auto)return;
    const next=()=>{
      if(cursor+1===lines.length){
        setAuto(false);
        $("forward").textContent=nextEntry()?tr("下一段","Next scene"):tr("下一句","Next");
        $("forward").disabled=!nextEntry();
        return;
      }
      showLine(cursor+1,true,false,false,true);
    };
    const outro=lines[cursor].outro;
    if(outro?.length)playStages(outro,next);else next();
  },delay);
}
function lineText(line) {
  const lang=$("subtitles").value||getLang();
  const text=localText(line.text,lang)||audioHub.getClip(line,lang)?.subtitle||"";
  return reels?text.replace(/<\/?[a-z][^>]*>/gi,""):text;
}
function label(line){
  return localText(line.names,$("subtitles").value||getLang())||line.speaker||tr("旁白","Narrator");
}
function drawText(){
  $("speaker").textContent=label(lines[cursor]);
  $("text").textContent=lineText(lines[cursor]);
  const note=$("translationNote"), line=lines[cursor];
  const english=($("subtitles").value||getLang())==="en";
  note.textContent=english?(entry.born&&line.translated?"Unofficial translation":englishSource(line)):"";
  if(english&&line.english&&englishSourceURL()){
    const link=document.createElement("a");
    link.href=englishSourceURL();link.target="_blank";link.rel="noopener noreferrer";
    link.textContent=note.textContent+" ↗";
    note.replaceChildren(link);
  }
  $("text").parentElement.scrollTop=0;
  $("log").replaceChildren();
  for(let n=0;n<=cursor;n++){
    const btn=add($("log"),"button","");
    add(btn,"b",label(lines[n]));
    add(btn,"span",lineText(lines[n]));
    if(n===cursor)btn.setAttribute("aria-current","true");
    btn.onclick=()=>showLine(n);
  }
}
function drawChoices(line){
  const box=$("options");
  box.replaceChildren();
  const choices=line.options||[];
  box.hidden=choices.length<2;
  if(box.hidden)return;
  choices.forEach(([text,,en],n)=>{
    if(($("subtitles").value||getLang())==="en"&&en)text=en;
    const btn=add(box,"button",text||String(n+1));
    btn.className="btn";
    btn.setAttribute("aria-pressed",String(decisions[line.key]===n));
    btn.onclick=()=>{
      decisions[line.key]=n;
      lines=readReels();
      syncVoice();
      showLine(Math.min(cursor+1,lines.length-1));
    };
  });
}
function status(text,state=""){
  $("clipStatus").textContent=text;
  $("clipStatus").dataset.state=state;
}
function noVoice(line){
  if(!line.audio)return tr("文字","Text only");
  if(!audioHub.settings.voice)return tr("配音已静音","Voice muted");
  if(reels&&!hasAudio)return tr("声音索引未载入，请刷新后重试","Audio index unavailable. Reload to try again.");
  if(audioHub.events?.[line.audio]?.[audioHub.lang])return tr("这句录音暂不可用","This recording is unavailable");
  if(reels&&!languages.some(lang=>audioHub.getClip(line,getLang(),lang)))return tr("这句尚未收录配音","No recording for this line");
  if(audioHub.lang==="en")return tr("这句暂无英文配音","No recording in English");
  return tr("当前语言暂无这句配音","No recording in this language");
}
function stopMovie(){
  cinema.close();
  $("watch").textContent=tr("观看过场","Watch cutscene");
}
function playMovie(cuts,next){
  const resumeAuto=auto;
  setAuto(false);stopLine();releaseScene();audioHub.music(null);
  musicId=null;
  $("watch").textContent=tr("返回对白","Dialogue");
  cinema.show(cuts,()=>{
    stopMovie();
    if(next<lines.length){
      setAuto(resumeAuto);
      showLine(next,true);
    }else if(nextEntry())launch(nextEntry(),{mode:resumeAuto?"perform":"line"});
    else showLine(lines.length-1);
  });
}
function showLine(i,perform=false,direct=false,staged=false,continuous=false) {
  if(!lines[i])return;
  stopLine(continuous);
  const token=seq;
  cursor=i;
  const line=lines[i];
  if(entry.id) {
    lastRead={entry:entry.id,index:i,decisions,script:reels?.[0]?.id};
    try {localStorage.setItem(progressKey,JSON.stringify(lastRead))} catch {}
  }
  const sequence=reels?sceneCuts(reels,videos,lines,i):null;
  const film=!!sequence?.cuts.length;
  const needsGesture=!!reels&&(direct||(navigator.userActivation&&!navigator.userActivation.hasBeenActive));
  if(perform&&film&&!needsGesture){
    playMovie(sequence.cuts,sequence.next);
    return;
  }
  if(perform&&!needsGesture&&!staged&&line.stages?.length){
    playStages(line.stages,()=>showLine(i,false,false,true,true));
    return;
  }
  lineStart=performance.now();
  if(reels&&needsGesture){warmLine(line.stages[0]);warmLine(line)}
  $("position").textContent=(i+1)+" / "+lines.length;
  $("cueSeek").max=lines.length-1;
  $("cueSeek").value=i;
  $("cueSeek").style.setProperty("--played",100*i/Math.max(lines.length-1,1)+"%");
  drawChoices(line);
  drawText();
  if(reels&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
    $("text").animate([{opacity:0,transform:"translateY(4px)"},{opacity:1,transform:"translateY(0)"}],{duration:line.title?420:170,easing:"ease-out"});
  }
  $("back").disabled=i===0;
  const final=i===lines.length-1;
  const sequel=final&&$("options").hidden&&nextEntry();
  $("forward").disabled=(final&&!sequel)||!$("options").hidden;
  $("forward").textContent=sequel?tr("下一段","Next scene"):tr("下一句","Next");
  if(line.image)imageUrl=URL.createObjectURL(line.image);
  setBackdrop(line);
  setActor(line);
  const clip=audioHub.getClip(line);
  const muted=!audioHub.settings.voice;
  const offerChinese=!clip&&!muted&&audioHub.lang!=="zh"&&!!audioHub.getClip(line,getLang(),"zh");
  $("lineChinese").hidden=!offerChinese;
  $("replay").hidden=!clip||muted;
  $("rate").hidden=!clip||muted;
  if(needsGesture&&(direct||film||(clip&&!muted))){
    gate=true;
    $("replay").hidden=true;
    $("startSound").hidden=offerChinese&&!film;
    $("startSound").textContent=film?tr("播放过场","Play cutscene"):clip&&!muted?tr("播放原声","Play voice"):tr("开始演出","Play scene");
    const track={zh:tr("中文配音","Chinese voice"),en:tr("英文配音","English voice"),ja:tr("日文配音","Japanese voice"),ko:tr("韩文配音","Korean voice")};
    status(clip&&!muted?(clip.shared?tr("共用音效","Shared sound"):track[audioHub.lang]):noVoice(line));
    return;
  }
  if(reels&&!needsGesture){
    soundStage(line,!continuous);
    if(auto)warmLine(lines[i+1]?.stages?.[0]||lines[i+1]);
  }
  if(line.textDelay&&!needsGesture){
    const box=$("text").parentElement;
    box.style.visibility="hidden";
    later(()=>{if(token===seq)box.style.visibility=""},line.textDelay);
  }
  const readMs=reels?1000*Math.max(line.hold,line.read+line.textDelay,.2)/rate():
    Math.max(2300,Math.min(13000,1000+lineText(line).length*115));
  if(!clip||muted){
    const unavailable=!!line.audio&&reels&&!hasAudio;
    status(noVoice(line),unavailable?"error":"");
    advance(token,readMs);
    return;
  }
  awaiting=true;
  status(line.delay?tr("等待配音","Voice queued"):tr("正在载入配音…","Loading voice…"));
  const play=async()=>{
    if(token!==seq)return;
    const started=await audioHub.cue({...line,inline:true,speed:Number($("rate").value)});
    if(token!==seq)return;
    if(!started){
      awaiting=false;
      setAuto(false);
      status(tr("配音未能播放，可点重播","Could not play voice. Try Replay."),"error");
    }
  };
  if(line.delay)timer=setTimeout(play,line.delay*1000/rate());
  else play();
}
function openEntry(row,start=0,editing=false,{parts=null,choices={},mode="line"}={}){
  opening++;
  cinema.close();
  stopLine();
  musicId=null;
  audioHub.music(null);
  reels=parts;
  decisions=choices;
  const source=audioHub.storySource(row.id);
  entry=row;
  lines=editing?[]:reels?readReels():row.lines||lookupLines(row);
  syncVoice();
  $("reader").classList.toggle("performed",!!reels);
  $("sceneLoad").hidden=true;
  $("watch").hidden=!reels?.some(part=>videos[part.id]?.length);
  $("watch").textContent=tr("观看过场","Watch cutscene");
  $("cueSeek").hidden=!reels||lines.length<2;
  $("loadPack").hidden=editing||!row.storyIds?.length;
  $("editStory").hidden=editing||!source;
  $("subtitles").hidden=Boolean(lines[0]?.chapterNote);
  $("entryTitle").textContent=row.born?title(row.name)+" · "+birthdayVolume.title:title(row.name);
  $("playback").hidden=!lines.length;
  $("missing").hidden=!!lines.length;
  if(!$("reader").open)$("reader").showModal();
  $("reader").scrollTop=0;
  if(templateUrl)URL.revokeObjectURL(templateUrl);
  templateUrl=null;
  if(lines.length){
    $("close").focus({preventScroll:true});
    setAuto(mode==="perform");
    $("history").open=false;
    if(!reels)audioHub.music("story");
    showLine(Math.max(0,Math.min(Number(start)||0,lines.length-1)),mode==="perform",mode==="direct");
  } else {
    $("how").textContent=editing?
      tr("修改后点「保存并阅读」更新本条对白。关闭窗口会保留上次保存的版本。","Save & read updates this entry. Close to keep your previous version."):
      tr("本站暂未收录本段对白。可在灰机 Wiki 查阅资料，或粘贴自己的剧本，每行一句。","This entry has no local script. Visit the Wiki or paste your own dialogue, one line per speaker.");
    $("pastedStory").value=source;
    $("parseStatus").textContent="";
    $("advancedStory").open=false;
    showSources(row);
    $("reference").textContent=tr("条目 ","Entry ")+row.id+(row.storyIds.length?"  /  "+tr("剧情 ","Story ")+row.storyIds.join(" · "):"");
    const manifest={stories:[{entry:row.id,lines:[{speaker:tr("旁白","Narrator"),text:tr("在此填写你自己的对白。","Replace this with your own dialogue.")}]}]};
    templateUrl=URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:"application/json"}));
    $("template").href=templateUrl;
    $("template").download="story-"+row.id+".json";
  }
}
function translate(){
  applyStaticI18n();
  $("archiveNotice").textContent=tr("剧情演出目录暂时无法载入，仍可浏览章节资料和生日故事。","Performances are temporarily unavailable. Chapter notes and birthday stories remain accessible.");
  birthdayVolume.title=tr("生日故事","Birthday stories");
  const strings={
    continue:tr("继续上次阅读","Resume"),
    perform:tr("开始演出","Play chapter"),
    mediaPacks:tr("管理离线资源","Manage offline media"),
    moviePacks:tr("离线资源","Offline media"),
    loadPack:tr("离线资源","Offline media"),
    retryScene:tr("重新载入","Try again"),
    lineChinese:tr("切换中文并播放","Play in Chinese"),
    editStory:tr("编辑对白","Edit text"),
    readText:tr("保存并阅读","Save & read"),
    template:tr("下载本条模板","Get template"),import:tr("导入文件","Import files"),
    replay:tr("重播","Replay"),forward:tr("下一句","Next"),back:tr("上一句","Previous")
  };
  for(const [key,value] of Object.entries(strings))$(key).textContent=value;
  $("openText").querySelector("span").textContent=tr("选择剧本或字幕","Choose script or subtitles");
  $("pastedStory").placeholder=tr("37：今天有新消息吗？\n旁白：窗外传来了雨声。\n也可粘贴 SRT、VTT 或单段 JSON。","Speaker: Dialogue\nOr paste SRT, WebVTT or a single story JSON.");
  $("pastedStory").ariaLabel=tr("粘贴对白","Paste dialogue");
  $("advancedStory").querySelector("summary").textContent=tr("导入带录音或插图的清单","Import audio or illustrations with a manifest");
  $("find").placeholder=tr("章节、角色、编号或对白","Title, character, ID or line");
  $("find").ariaLabel=$("find").placeholder;
  $("mobileChapter").ariaLabel=tr("选择章节","Choose a chapter");
  $("voiceLabel").textContent=tr("配音","Voice");
  $("voiceFilter").ariaLabel=tr("筛选英文录音","English recording filter");
  const filters=[tr("全部剧情","All stories"),tr("有英文配音（含部分）","Any English voice"),tr("英文配音齐全","Full English voice")];
  filters.forEach((text,i)=>$("voiceFilter").options[i].text=text);
  syncVoice();
  langNames.forEach((name,i)=>$("subtitles").options[i+1].text=tr("字幕 · ","Text · ")+name);
  $("subtitles").ariaLabel=tr("字幕语言","Subtitles");
  $("rate").ariaLabel=tr("播放速度","Playback speed");
  $("cueSeek").ariaLabel=tr("跳转到对白","Jump to a line");
  $("subtitles").options[0].text=tr("字幕跟随界面","Subtitles · UI language");
  $("close").ariaLabel=tr("关闭","Close");
  $("history").querySelector("summary").textContent=tr("对话记录","Transcript");
  drawNav();
}
async function start(){
  $("archiveStatus").textContent=tr("正在载入剧情目录…","Loading story archive…");
  const [data,bios,index,reading,library,images,films,counts]=await Promise.all([json("registry/v1/media/stories.json"),birthdayCatalog(),
    json("registry/v1/index.json"),json("registry/v1/media/reading-notes.json").catch(()=>({})),
    json(resUrl("story/index.json")).catch(()=>({})),json(resUrl("story/backgrounds.json")).catch(()=>({})),
    json(resUrl("story-video/index.json")).catch(()=>({})),
    json("registry/v1/media/story-coverage.json").catch(()=>({})),audioHub.ready,readingReady]);
  compressed=!!library.compressed;
  coverage=counts;
  $("voiceFilter").hidden=!Object.keys(counts).length;
  $("voiceFilter").onchange=()=>drawNav(true);
  $("storyVoice").onchange=e=>{
    audioHub.setVoiceLanguage(e.target.value);
    if(cinema.active)cinema.replay();
    else if(reels)showLine(cursor);
  };
  scripts=library.scripts||{};
  cast=library.cast||{};
  backgrounds=images;
  videos=films;
  catalog=index.characters;
  for(const card of catalog)portraits.set(String(card.charId),card);
  notes=reading;
  birthdayVolume=buildBirthdays(bios);
  chapters=data.chapters;
  chapters.push(...extraChapters(chapters,scripts));
  if(birthdayVolume.entries.length)chapters.unshift(birthdayVolume);
  const hero=params.get("hero");
  const birthday=params.get("birthday");
  const owner=chapters.find(c=>c.heroId&&String(c.heroId)===hero);
  const target=params.get("story"),entryId=params.get("entry");
  const wanted=row=>row.storyIds.some(id=>String(id)===target)||String(row.id)===entryId;
  selected=owner||chapters.find(c=>String(c.id)===params.get("chapter"))||
    chapters.find(c=>c.entries.some(wanted))||
    chapters.find(c=>c.kind==="main"&&c.entries.some(e=>reelIds(e).length))||chapters[0];
  if(owner)section="hero";
  else if(birthday||hero){
    const match=birthdayVolume.entries.find(e=>e.heroId===(birthday||hero));
    if(match){section="birthday";$("find").value=match.heroId}
    else if(hero)$("find").value=hero;
    linkedSearch=Boolean($("find").value);
  }
  audioHub.mount($("audioSettings"));
  const subtitles=$("subtitles");
  subtitles.add(new Option("",""));
  languages.forEach((lang,i)=>subtitles.add(new Option(langNames[i],lang)));
  try { subtitles.value=localStorage.getItem("ninepets-reading-language")||""; } catch {}
  subtitles.onchange=()=>{
    try { localStorage.setItem("ninepets-reading-language",subtitles.value); } catch {}
    drawText();drawChoices(lines[cursor]);
  };
  bindLangToggle(translate);
  $("archiveStatus").hidden=true;
  $("archiveNotice").hidden=Object.keys(scripts).length>0;
  $("storyLayout").hidden=false;
  $("mediaPacks").hidden=false;
  translate();
  $("find").oninput=()=>{linkedSearch=false;drawNav(true)};
  $("mobileChapter").onchange=e=>{selected=chapters.find(c=>String(c.id)===e.target.value);drawNav()};
  $("continue").onclick=()=>{
    const c=chapters.find(ch=>ch.entries.some(e=>e.id===lastRead.entry));
    selected=c;section="all";$("voiceFilter").value="";linkedSearch=false;$("find").value="";drawNav();
    launch(c.entries.find(e=>e.id===lastRead.entry),{start:lastRead.index,choices:lastRead.decisions,script:lastRead.script});
  };
  $("loadPack").onclick=$("moviePacks").onclick=$("mediaPacks").onclick=openMediaPacks;
  $("lineChinese").onclick=()=>{
    const start=gate;
    audioHub.setVoiceLanguage("zh");
    if(start)setAuto(true);
    showLine(cursor);
  };
  $("startSound").onclick=()=>{
    if(!gate)return;
    setAuto(true);
    showLine(cursor,true);
  };
  $("watch").onclick=()=>{
    if(cinema.active){
      stopMovie();
      showLine(cursor);
      return;
    }
    const current=sceneCuts(reels,videos,lines,cursor);
    if(current.cuts.length)playMovie(current.cuts,current.next);
    else {
      const cuts=reels.flatMap(r=>(videos[r.id]||[]).map(c=>({...c,frames:r.frames})));
      playMovie(cuts,cursor);
    }
  };
  $("close").onclick=()=>{setAuto(false);stopLine();cinema.close();audioHub.music(null);$("reader").close()};
  $("editStory").onclick=()=>{
    setAuto(false);stopLine();releaseScene();audioHub.music(null);
    openEntry(entry,0,true);
    $("pastedStory").focus();
  };
  $("reader").onkeydown=e=>{
    if(e.target.closest("select,textarea,input"))return;
    if(!$("sceneLoad").hidden)return;
    if(cinema.active){
      if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
        e.preventDefault();
        $(e.key==="ArrowRight"?"movieNext":"movieBack").click();
      }
      return;
    }
    if(!lines.length||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault();
      $(e.key==="ArrowLeft"?"back":"forward").click();
    }
  };
  $("reader").onclose=()=>{
    opening++;
    loading?.abort();
    cinema.close();
    setAuto(false);stopLine();releaseScene();audioHub.music(null);
    reels=null;
    backdropURL=null;
    $("backdrop").replaceChildren();
    if(templateUrl)URL.revokeObjectURL(templateUrl);
    templateUrl=null;drawNav();
  };
  $("import").onclick=()=>{$("reader").close();audioHub.openSettings()};
  $("storyFile").onchange=async()=>{
    const file=$("storyFile").files[0],row=entry;
    $("storyFile").value="";
    if(!file)return;
    try{
      if(file.size>4*1024*1024)throw Error(tr("请按章节导入 4 MB 以内的文件","Select one chapter under 4 MB"));
      const raw=await file.text();
      if(entry===row){$("pastedStory").value=raw;$("parseStatus").textContent=file.name}
    }catch(err){$("parseStatus").textContent=err.message}
  };
  $("readText").onclick=async()=>{
    const row=entry;
    $("readText").disabled=true;
    try{
      const source=$("pastedStory").value;
      const content=parseStoryInput(source,catalog);
      await audioHub.saveStory(row.id,content,source);
      if(entry===row&&$("reader").open)openEntry(row);
    }catch(err){$("parseStatus").textContent=err.message}
    finally{$("readText").disabled=false}
  };
  $("cueSeek").onchange=()=>showLine(Number($("cueSeek").value));
  $("forward").onclick=()=>{
    if(staging){showLine(cursor);return}
    if(cursor+1<lines.length)showLine(cursor+1,auto);
    else if(nextEntry())launch(nextEntry());
  };
  $("back").onclick=()=>showLine(cursor-1);
  $("replay").onclick=()=>showLine(cursor);
  $("pause").onclick=async()=>{
    const el=audioHub.current?.element;
    if(!el)return;
    if(el.paused)await el.play().catch(()=>{});
    else el.pause();
    $("pause").textContent=el.paused?tr("继续","Resume"):tr("暂停","Pause");
    status(el.paused?tr("已暂停","Paused"):tr("配音播放中","Playing"),el.paused?"":"playing");
  };
  $("auto").onclick=()=>{
    if(gate){$("startSound").click();return}
    setAuto(!auto);
    if(auto&&!awaiting&&!staging)advance(seq,Math.max(200,1000*(lines[cursor]?.read||1.8)/rate()-(performance.now()-lineStart)));
  };
  try {
    const savedRate=localStorage.getItem("ninepets-reading-rate");
    if ([...$("rate").options].some(o=>o.value===savedRate)) $("rate").value=savedRate;
  } catch {}
  $("rate").onchange=()=>{
    if(audioHub.current)audioHub.current.element.playbackRate=Number($("rate").value);
    try { localStorage.setItem("ninepets-reading-rate",$("rate").value); } catch {}
  };
  audioHub.on("change",change=>{
    if(change?.language&&reels)lines=readReels();
    syncVoice();
    drawNav();
  });
  audioHub.on("voice",event=>{
    const line=lines[cursor];
    if(reels&&line?.animation&&line.audio===event.audio)Object.assign(event.clip,line.animation);
    event.element.playbackRate=Number($("rate").value);
    $("pause").hidden=false;
    $("pause").textContent=tr("暂停","Pause");
    const token=seq;
    voiceEvents=new AbortController();
    const playing=()=>{
      if(token===seq)status((event.clip.shared?tr("音效播放中","Playing sound"):tr("配音播放中","Playing"))+(event.element.hq?" · HQ":""),"playing");
    };
    event.element.addEventListener("playing",playing,{signal:voiceEvents.signal});
    event.element.addEventListener("waiting",()=>{
      if(token===seq)status(tr("正在缓冲配音…","Buffering voice…"));
    },{signal:voiceEvents.signal});
    playing();
    stage.followVoice(event,ctrl);
  });
  audioHub.on("stop",active=>{
    $("pause").hidden=true;
    stage.stopVoice();
    if(awaiting&&active.started){
      awaiting=false;
      if(active.element.error){
        setAuto(false);
        status(tr("录音中断，可点重播","Playback interrupted. Try Replay."),"error");
      }else{
        status(tr("播放完毕","Finished"));
        const line=lines[cursor];
        advance(seq,reels?Math.max(200/rate(),1000*Math.max(line.hold,line.read+line.textDelay)/rate()-(performance.now()-lineStart)):500);
      }
    }
  });
  window.addEventListener("pagehide",()=>{stopLine();releaseScene()});
  const first=selected?.entries.find(wanted);
  if(first)launch(first,{script:target,mode:"direct"});
}
start().catch(()=>{ $("archiveStatus").textContent=tr("剧情目录未能载入，请刷新后重试。","Could not load the archive. Reload to try again."); });
