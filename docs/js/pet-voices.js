import {audioHub} from "./audio-hub.js";
import {getLang} from "./i18n.js";

const $ = id => document.getElementById(id);
const tr = (zh,en) => getLang()==="zh" ? zh : en;
export const triggers = {petTap:[13,12,17], petDrag:[25,23,24,12,13], petIdle:[16,20,21,15]};

export function bindPet(state, skin) {
  const heroId = state.char.charId, skinId = skin.skinId;
  const key = "ninepets-pet-"+skinId;
  let prefs = {};
  try { prefs=JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  const save = () => {try { localStorage.setItem(key, JSON.stringify(prefs)); } catch {}};
  const mute = $("petMute");
  $("petBar").hidden = false;
  audioHub.mount($("petAudio"));
  let rows=[], timer, revision=0, engaged=false;
  function status() {
    mute.textContent = prefs.muted ? tr("开启语音","Unmute") : tr("静音","Mute");
    mute.setAttribute("aria-pressed",String(!!prefs.muted));
    $("petHint").textContent = !rows.length ? tr("当前语言暂无录音，请切换配音。","No recordings. Choose another voice language.")
      : Number(skinId)===30660001 ? tr("沿用 37 初始衣着录音，绑定单独保存。","Uses 37’s default recordings with separate bindings.")
      : tr("轻触角色开始互动，绑定按衣着保存。","Tap to begin. Bindings are saved per garment.");
  }
  function schedule() {
    clearTimeout(timer);
    if (engaged && !document.hidden && !prefs.muted && !audioHub.current && prefs.petIdle!=="off")
      timer = setTimeout(()=>play("petIdle"),60000);
  }
  async function play(event) {
    engaged = true;
    schedule();
    if (document.hidden || prefs.muted || audioHub.current || !state.currentControls) return;
    const choice = $(event).value;
    if (choice==="off") return;
    let pool = rows.filter(row=>choice==="auto" ? triggers[event].includes(row.type) : String(row.audio)===choice);
    if (choice==="auto" && event==="petDrag" && pool.some(row=>row.type===25)) pool=pool.filter(row=>row.type===25);
    if (pool.length>1) pool=pool.filter(row=>row.audio!==audioHub.lastAudio);
    const row = pool[Math.floor(Math.random()*pool.length)];
    if (row) await audioHub.cue({heroId,skinId,audio:row.audio,type:row.type}).catch(()=>false);
  }
  async function refresh() {
    const rev=++revision;
    rows=[];
    const all = await audioHub.list(heroId,skinId).catch(()=>[]);
    if (rev!==revision) return;
    rows=all.filter(r=>audioHub.getClip({heroId,skinId,audio:r.audio}));
    for (const event of Object.keys(triggers)) {
      const el=$(event);
      el.replaceChildren(new Option(tr("随机匹配","Automatic"),"auto"),new Option(tr("关闭","Off"),"off"));
      for (const r of rows) el.add(new Option(audioHub.typeName(r.type)+" · "+r.audio,String(r.audio)));
      el.value=prefs[event]||"auto";
      if (el.selectedIndex<0) el.value="auto";
      el.onchange=()=>{
        prefs[event]=el.value;
        save();
        audioHub.stopVoice();
        if (el.value!=="off") play(event);
      };
    }
    status();
    schedule();
  }
  mute.onclick=()=>{
    prefs.muted=!prefs.muted;
    save();
    if (prefs.muted) audioHub.stopVoice();
    status();
    schedule();
  };
  audioHub.on("change",refresh);
  audioHub.on("voice",event=>{
    clearTimeout(timer);
    state.stage.followVoice(event,state.currentControls);
  });
  audioHub.on("stop",()=>{state.stage.stopVoice();schedule();});
  for (const event of ["pointerdown","pointerup","keydown","wheel","visibilitychange"]) document.addEventListener(event,schedule,{passive:true});
  window.addEventListener("pagehide",()=>clearTimeout(timer));
  window.addEventListener("pageshow",schedule);
  refresh();
  return play;
}
