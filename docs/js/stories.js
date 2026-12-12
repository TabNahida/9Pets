import { applyStaticI18n, bindLangToggle, getLang } from "./i18n.js";
import { audioHub } from "./audio-hub.js";
import { languages, localText } from "./media-library.js";
import { ModelStage } from "./viewer.js";
import { birthdayCatalog, birthdayLines } from "./birthdays.js";
import { parseStoryInput } from "./text-import.js";
import { resUrl, openMediaPacks } from "./reslib.js";
import { expandReels, extraChapters } from "./story-reel.js";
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
  if(original&&card?.thumb)return card.thumb;
  if(original&&card?.profileImage)return resUrl(card.profileImage);
  const symbol=card?.afflatus?.toLowerCase();
  return badge&&/^(star|plant|intellect|beast|mineral|spirit)$/.test(symbol)?"assets/icons/afflatus-"+symbol+".webp":"";
}
let chapters=[], selected, section="all", lastRead, entries=[], entry, lines=[], cursor=0;
let catalog=[], birthdayVolume, notes={}, linkedSearch=false;
let imageUrl, templateUrl, actor="", ctrl, auto=false, timer, seq=0, awaiting=false;
let scripts={},cast={},backgrounds={},videos={},reels,decisions={},opening=0,musicId,backdropURL;
const cues=new Set();
const reelIds = row => row.storyIds?.filter(id=>scripts[id])||[];
const canRead = row => lookupLines(row).length || reelIds(row).length;
const imageFor = path => backgrounds[path] ? resUrl("story/bg/"+backgrounds[path]+".webp") : "";
const readReels = () => expandReels(reels,decisions,cast,catalog,audioHub.lang);
try { lastRead = JSON.parse(localStorage.getItem(progressKey)); } catch {}
const stage = new ModelStage($("cast"),$("overlay"),{
  onReady(control) {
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
async function json(url){
  const r=await fetch(url);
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
function matches(chapter,row,q) {
  const content=lookupLines(row);
  if(section==="local"&&(row.lines||!content.length))return false;
  return !q||[chapter.id,chapter.hero,chapter.heroId,chapter.title,row.name,row.born,row.episode,row.id,...row.storyIds,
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
    $("mobileChapter").add(new Option(c.title+" · "+rows.length,c.id,false,c===selected));
    const btn=add($("chapters"),"button","");
    add(btn,"small",c===birthdayVolume?"✧":c.kind==="extra"?"◇":String(c.id).padStart(2,"0"));
    add(btn,"strong",c.title);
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
  $("perform").onclick=()=>launch(first);
  const portrait=$("coverPortrait");
  const portraitId=c.heroId||story?.heroId;
  portrait.hidden=!thumbnail(portraitId);
  if(!portrait.hidden){
    portrait.onerror=()=>{portrait.hidden=true};
    portrait.src=thumbnail(portraitId);
  }
  $("volumeNumber").textContent=isBirthday?tr("角色档案","Character archive"):(c.hero?names().hero:names()[c.kind])+"   /   "+String(c.id).padStart(2,"0");
  $("volumeTitle").textContent=c.title;
  const count=entries.filter(e=>lookupLines(e).length).length;
  $("volumeMeta").textContent=isBirthday?
    entries.length+tr(" 位角色 · "," characters · ")+entries.reduce((n,e)=>n+e.lines.length,0)+tr(" 段故事"," passages")
    :[c.hero,entries.length+tr(" 个条目"," entries"),available.length?available.length+tr(" 段演出"," performances"):"",count?count+tr(" 个已导入"," imported"):""].filter(Boolean).join("    ·    ");
  $("readStory").hidden=!story;
  if(story){
    $("readStory").textContent=isBirthday?tr("阅读 · ","Read · ")+story.name:tr("阅读生日故事","Birthday stories");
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
    $("chapterNote").querySelector("span").textContent=note.text;
    const a=$("chapterNote").querySelector("a");
    a.textContent=tr("导读来源 ↗","Source ↗");a.href=note.url;
    $("readStory").hidden=false;
    $("readStory").textContent=tr("阅读导读","Read introduction");
    $("readStory").onclick=()=>openEntry({name:c.title,lines:[{
      speaker:tr("章节导读","Chapter introduction"),text:note.text,chapterNote:c.id
    }]});
  }
  $("profile").hidden=!c.heroId;
  if(c.heroId){
    $("profile").href="character.html?id="+c.heroId;
    $("profile").textContent=c.hero+tr(" · 角色与语音 →"," · Voice archive →");
  }
  $("help").textContent=isBirthday?tr("按生日排列。选择角色，阅读生日故事。","Listed by birthday. Choose a character to read."):
    first?tr("选择一段开始演出，可用 ← → 切换对白。","Choose a scene. Use ← and → to move between lines."):
    tr("打开条目，查看 Wiki、粘贴对白或导入字幕。","Open an entry for Wiki links, dialogue or subtitle import.");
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
      add(btn,"strong",row.name);
      add(btn,"small",row.born);
      add(btn,"span",row.lines.length+tr(" 段 · 阅读"," passages · Read")).className="ready";
      btn.onclick=()=>openEntry(row);
      continue;
    }
    add(btn,"small",c.kind==="extra"?row.storyIds[0]:row.id);
    add(btn,"strong",row.name);
    const scriptsReady=reelIds(row);
    const total=scriptsReady.reduce((n,id)=>n+scripts[id].lines,0);
    const film=scriptsReady.some(id=>videos[id]?.length)?tr(" · 含过场"," · Cutscene"):"";
    add(btn,"span",total?total+tr(" 句"," lines")+film:row.storyIds.length?"ID  "+row.storyIds.join(" · "):c.kind==="cg"?tr("插图索引","CG index"):tr("剧情组","Story group"));
    const lineCount=lookupLines(row).length;
    const state=add(btn,"span",lineCount?lineCount+tr(" 句 · 阅读 →"," lines · Read →"):total?tr("播放演出 →","Play →"):tr("资料与导入 →","Sources & import →"));
    if(lineCount||total)state.className="ready";
    btn.onclick=()=>launch(row);
  }
}

async function launch(row,start=0,choices={},script=null) {
  const all=reelIds(row);
  const ids=all.slice(Math.max(0,all.indexOf(Number(script))));
  if(!ids.length||lookupLines(row).length)return openEntry(row,start);
  const ticket=++opening;
  $("volume").setAttribute("aria-busy","true");
  try {
    const [parts]=await Promise.all([
      Promise.all(ids.map(async id=>({id,...await json(resUrl("story/steps/"+id+".json"))}))),
      audioHub.loadResAudio()
    ]);
    if(ticket!==opening)return;
    openEntry(row,start,false,parts,choices);
  } catch {
    if(ticket!==opening)return;
    openEntry(row);
    $("how").textContent=tr("本段暂未加载。可以挂载完整演出包，或在下方添加自己的对白。","This scene couldn't load. Open a performance pack or paste your own dialogue below.");
  } finally {
    $("volume").removeAttribute("aria-busy");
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
    if(!characters.has(line.heroId))characters.set(line.heroId,await json("registry/v1/characters/"+line.heroId+".json"));
    if(ticket!==stage.loadToken)return;
    const skins=characters.get(line.heroId).character.skins;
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
  if(!url){layer.replaceChildren();return}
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
function soundStage(line){
  const token=seq;
  const schedule=(cue,channel)=>{
    const play=()=>{
      if(token!==seq)return;
      if(channel==="music")musicId=cue.audio;
      audioHub.playEvent(cue.audio,{channel});
    };
    if(cue.delay)cues.add(setTimeout(play,cue.delay*1000));
    else play();
  };
  const music=line.music.find(m=>audioHub.hasEvent(m.audio,"music"));
  if(musicId!==music?.audio){
    audioHub.stopEvent("music");
    musicId=undefined;
    if(music)schedule(music,"music");
  }
  for(const cue of line.fx)if(audioHub.hasEvent(cue.audio,"sfx"))schedule(cue,"sfx");
}
function stopLine() {
  seq++;
  clearTimeout(timer);
  for(const timeout of cues)clearTimeout(timeout);
  cues.clear();
  if(reels)audioHub.stopEvent("sfx");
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
  if(cursor+1===lines.length){setAuto(false);return}
  timer=setTimeout(()=>{if(token===seq&&auto)showLine(cursor+1)},delay);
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
  choices.forEach(([text],n)=>{
    const btn=add(box,"button",text||String(n+1));
    btn.className="btn";
    btn.setAttribute("aria-pressed",String(decisions[line.key]===n));
    btn.onclick=()=>{
      decisions[line.key]=n;
      lines=readReels();
      showLine(Math.min(cursor+1,lines.length-1));
    };
  });
}
function showLine(i) {
  if(!lines[i])return;
  stopLine();
  const token=seq;
  cursor=i;
  const line=lines[i];
  if(entry.id) {
    lastRead={entry:entry.id,index:i,decisions,script:reels?.[0]?.id};
    try {localStorage.setItem(progressKey,JSON.stringify(lastRead))} catch {}
  }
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
  if(reels)soundStage(line);
  setActor(line);
  const clip=audioHub.getClip(line);
  $("replay").hidden=!clip;
  $("clipStatus").textContent=clip?tr("录音","Recording"):line.audio?tr("当前语言暂无对应录音","No recording in this language"):tr("文字","Text");
  $("rate").hidden=!clip;
  const readMs=Math.max(2300, Math.min(13000, 1000+lineText(line).length*115));
  if(!clip){advance(token,readMs);return}
  awaiting=true;
  const play=async()=>{
    if(token!==seq)return;
    const started=await audioHub.cue({...line,inline:true});
    if(token!==seq)return;
    if(!started){
      awaiting=false;
      $("clipStatus").textContent=tr("未播放录音，可点重播","Recording paused. Tap Replay.");
      advance(token,readMs);
    }
  };
  if(line.delay)timer=setTimeout(play,line.delay*1000);
  else play();
}
function openEntry(row,start=0,editing=false,parts=null,choices={}){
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
  $("reader").classList.toggle("performed",!!reels);
  $("watch").hidden=!reels?.some(part=>videos[part.id]?.length);
  $("watch").textContent=tr("观看过场","Watch cutscene");
  $("cueSeek").hidden=!reels||lines.length<2;
  $("loadPack").hidden=editing||!row.storyIds?.length;
  $("editStory").hidden=editing||!source;
  $("subtitles").hidden=Boolean(row.born||lines[0]?.chapterNote);
  $("entryTitle").textContent=row.born?row.name+" · "+birthdayVolume.title:row.name;
  $("playback").hidden=!lines.length;
  $("missing").hidden=!!lines.length;
  if(!$("reader").open)$("reader").showModal();
  $("reader").scrollTop=0;
  if(templateUrl)URL.revokeObjectURL(templateUrl);
  templateUrl=null;
  if(lines.length){
    $("close").focus({preventScroll:true});
    setAuto(false);
    $("history").open=false;
    if(!reels)audioHub.music("story");
    showLine(Math.max(0,Math.min(Number(start)||0,lines.length-1)));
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
  birthdayVolume.title=tr("生日故事","Birthday stories");
  const strings={
    continue:tr("继续上次阅读","Resume"),
    perform:tr("开始演出","Play chapter"),
    mediaPacks:tr("演出资源包","Performance packs"),
    moviePacks:tr("演出资源包","Performance packs"),
    loadPack:tr("打开演出资源包","Open performance packs"),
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
  $("subtitles").ariaLabel=tr("字幕语言","Subtitles");
  $("rate").ariaLabel=tr("播放速度","Playback speed");
  $("cueSeek").ariaLabel=tr("跳转到对白","Jump to a line");
  $("subtitles").options[0].text=tr("字幕跟随界面","Subtitles · UI language");
  $("close").ariaLabel=tr("关闭","Close");
  $("history").querySelector("summary").textContent=tr("对话记录","Transcript");
  drawNav();
}
async function start(){
  const [data,bios,index,reading,library,images,films]=await Promise.all([json("registry/v1/media/stories.json"),birthdayCatalog(),
    json("registry/v1/index.json"),json("registry/v1/media/reading-notes.json").catch(()=>({})),
    json(resUrl("story/index.json")).catch(()=>({})),json(resUrl("story/backgrounds.json")).catch(()=>({})),
    json(resUrl("story-video/index.json")).catch(()=>({})),audioHub.ready]);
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
  languages.forEach((lang,i)=>subtitles.add(new Option(["中文","English","日本語","한국어"][i],lang)));
  try { subtitles.value=localStorage.getItem("ninepets-reading-language")||""; } catch {}
  subtitles.onchange=()=>{
    try { localStorage.setItem("ninepets-reading-language",subtitles.value); } catch {}
    drawText();
  };
  bindLangToggle(translate);
  translate();
  $("find").oninput=()=>{linkedSearch=false;drawNav(true)};
  $("mobileChapter").onchange=e=>{selected=chapters.find(c=>String(c.id)===e.target.value);drawNav()};
  $("continue").onclick=()=>{
    const c=chapters.find(ch=>ch.entries.some(e=>e.id===lastRead.entry));
    selected=c;section="all";linkedSearch=false;$("find").value="";drawNav();
    launch(c.entries.find(e=>e.id===lastRead.entry),lastRead.index,lastRead.decisions,lastRead.script);
  };
  $("loadPack").onclick=$("moviePacks").onclick=$("mediaPacks").onclick=openMediaPacks;
  $("watch").onclick=()=>{
    if(cinema.active){
      cinema.close();
      $("watch").textContent=tr("观看过场","Watch cutscene");
      showLine(cursor);
      return;
    }
    setAuto(false);stopLine();releaseScene();audioHub.music(null);
    musicId=null;
    $("watch").textContent=tr("返回对白","Dialogue");
    cinema.show(reels,videos);
  };
  $("close").onclick=()=>$("reader").close();
  $("editStory").onclick=()=>{
    setAuto(false);stopLine();releaseScene();audioHub.music(null);
    openEntry(entry,0,true);
    $("pastedStory").focus();
  };
  $("reader").onkeydown=e=>{
    if(cinema.active){
      if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
        e.preventDefault();
        $(e.key==="ArrowRight"?"movieNext":"movieBack").click();
      }
      return;
    }
    if(!lines.length||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest("select,textarea,input"))return;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault();
      $(e.key==="ArrowLeft"?"back":"forward").click();
    }
  };
  $("reader").onclose=()=>{
    opening++;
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
    if(cursor+1<lines.length)showLine(cursor+1);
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
  };
  $("auto").onclick=()=>{
    setAuto(!auto);
    if(auto&&!awaiting)advance(seq,1800);
  };
  try {
    const savedRate=localStorage.getItem("ninepets-reading-rate");
    if ([...$("rate").options].some(o=>o.value===savedRate)) $("rate").value=savedRate;
  } catch {}
  $("rate").onchange=()=>{
    if(audioHub.current)audioHub.current.element.playbackRate=Number($("rate").value);
    try { localStorage.setItem("ninepets-reading-rate",$("rate").value); } catch {}
  };
  audioHub.on("change",()=>drawNav());
  audioHub.on("voice",event=>{
    const line=lines[cursor];
    if(reels&&line?.animation&&line.audio===event.audio)Object.assign(event.clip,line.animation);
    event.element.playbackRate=Number($("rate").value);
    $("pause").hidden=false;
    $("pause").textContent=tr("暂停","Pause");
    stage.followVoice(event,ctrl);
  });
  audioHub.on("stop",active=>{
    $("pause").hidden=true;
    stage.stopVoice();
    if(awaiting&&active.started){awaiting=false;advance(seq,500)}
  });
  window.addEventListener("pagehide",()=>{stopLine();releaseScene()});
  const first=selected?.entries.find(wanted);
  if(first)launch(first,0,{},target);
}
start().catch(err=>{ $("empty").hidden=false;$("empty").textContent=tr("无法加载剧情目录","Story index unavailable")+" · "+err.message; });
