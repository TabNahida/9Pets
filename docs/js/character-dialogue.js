// Archive lines belong to an outfit. Story lines belong to a speaker and
// retain their script/step IDs, so they never enter idle, touch or battle pools.
import {title,readStep} from "./reading.js";
import { audioHub } from "./audio-hub.js";
import { getLang } from "./i18n.js";
import { localText } from "./media-library.js";
import { resUrl } from "./reslib.js";

const tr = (zh,en) => getLang()==="zh" ? zh : en;
let index, scripts;
async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error(r.status);
  return r.json();
}
export function nextDialogue(audio) {
  const rows = [...document.querySelectorAll("#dialogueList .voice-row")];
  const i = rows.findIndex(b=>b.dataset.audio===String(audio));
  if (i<0 || rows.length<2) return false;
  rows[(i+1)%rows.length].click();
  return true;
}

export async function renderDialogue(heroId, skinId, current) {
  const panel=document.getElementById("roleDialogue");
  const select=panel.querySelector("select"), link=panel.querySelector("a");
  const list=document.getElementById("dialogueList");
  const selected=select.value;
  list.replaceChildren();
  let data;
  try {
    index ??= json(new URL("../registry/v1/media/role-dialogue.json",import.meta.url));
    data=(await index).characters[heroId] || [];
  } catch { index=null; return; }
  if (!current()) return;
  const groups=new Map();
  let total=0, onlyChinese=0;
  for(const [script,step,audio] of data) {
    if (!audioHub.hasEvent(audio)) {
      if (audioHub.lang!=="zh" && audioHub.hasEvent(audio,"voice","zh")) onlyChinese++;
      continue;
    }
    if (!groups.has(script)) groups.set(script,[]);
    groups.get(script).push([step,audio]);
    total++;
  }
  if (!current() || !(total || onlyChinese)) return;
  panel.hidden=false;
  panel.querySelector("summary").textContent=tr("剧情语音","Story dialogue")+" · "+
    (total || tr("可切换中文","Chinese available"));
  const notice=panel.querySelector(".voice-notice");
  notice.hidden=!onlyChinese;
  if (onlyChinese) {
    notice.textContent=tr("当前配音缺失，可听中文","Unavailable in the selected language, Chinese available")+" · "+onlyChinese;
    const button=document.createElement("button");
    button.type="button";
    button.className="voice-switch";
    button.textContent=tr("切换中文配音","Use Chinese voices");
    button.onclick=()=>audioHub.setVoiceLanguage("zh");
    notice.append(button);
  }
  select.parentElement.hidden=!total;
  if (!total) return;
  select.ariaLabel=tr("选择剧情片段","Select scene");
  link.textContent=tr("观看剧情 →","Watch scene →");
  select.replaceChildren();
  for(const [script,lines] of groups) select.add(new Option("#"+script+" · "+lines.length,script));
  if (groups.has(Number(selected))) select.value=selected;

  // Fetch a single script only when the listener opens its dialogue.
  let version=0;
  const load=async()=>{
    if (!current() || !panel.open) return;
    const id=Number(select.value), ticket=++version;
    link.href="stories.html?story="+id;
    list.textContent=tr("正在载入对白…","Loading dialogue…");
    scripts ??= json(resUrl("story/index.json")).catch(()=>null);
    try {
      const info=await scripts, names=info?.scripts;
      const {frames}=await readStep(id,info?.compressed);
      if (!current() || version!==ticket) return;
      for(const option of select.options) {
        const name=names?.[option.value]?.name;
        if(name) option.text=title(name)+" · "+groups.get(Number(option.value)).length;
      }
      if(getLang()==="en" && Object.values(frames).some(f=>f.translated)){
        notice.hidden=false;
        notice.textContent="Includes machine-translated dialogue.";
      }
      list.replaceChildren();
      for (const [step,audio] of groups.get(id)) {
        const frame=frames[step];
        if (Number(frame?.audio)!==audio) continue;
        const text=localText(frame.text,getLang()).replace(/<\/?[a-z][^>]*>/gi,"").trim();
        const btn=document.createElement("button");
        btn.className="voice-row";
        btn.type="button";
        btn.dataset.audio=audio;
        btn.setAttribute("aria-pressed",String(audioHub.current?.audio===audio));
        const label=document.createElement("span");
        label.textContent=text;
        btn.append(label);
        btn.onclick=()=>{
          if (audioHub.current?.audio===audio) return audioHub.stopVoice();
          return audioHub.cue({heroId,skinId,audio,dialogue:text,inline:true});
        };
        list.append(btn);
      }
      if (!list.childElementCount) throw Error("Script changed");
    } catch {
      if (!current() || version!==ticket) return;
      const retry=document.createElement("button");
      retry.className="btn";
      retry.textContent=tr("对白载入失败，点击重试","Retry loading dialogue");
      retry.onclick=load;
      list.replaceChildren(retry);
    }
  };
  select.onchange=load;
  panel.ontoggle=load;
  if (panel.open) await load();
}
