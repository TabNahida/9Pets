import { getLang, showToast } from "./i18n.js";
import { languages, library, localText, readPack } from "./media-library.js";
import { resUrl, openMediaPacks, hasLocalResource } from "./reslib.js";

import {soundIndex,SoundClip,hasTrack,prepare,primeTracks} from "./soundtrack.js";
import {sharedBattleVoice,spellTakes} from "./battle-audio.js";

const names = {
  zh: "其他 编队 进入战斗 一、二阶咒语 三阶咒语 至终的仪式 受击 战斗结算 退场 获得衣着 突破 召唤 特殊触碰 普通触碰 天气变化 主界面欢迎 主界面闲置 问候 技能 缩略图问候 特殊闲置一 特殊闲置二 限定入场 特殊互动 特殊回应 拖动回应 多段语音 第三技能牌".split(" "),
  en: "Other|Formation|Enter battle|Rank 1–2|Rank 3|Ultimate|Hit|Result|Retreat|Garment|Breakthrough|Summon|Special touch|Touch|Weather|Welcome|Idle|Greeting|Skill|Portrait|Idle I|Idle II|Entrance|Interaction|Response|Drag|Dialogue|Third skill".split("|"),
};
const tr = (zh,en) => getLang() === "zh" ? zh : en;
const prefsKey = "9pets-audio-v1";
const defaults = { hq:true, lang:"auto", voice:0.85, effects:0.55, music:0.3, captions:true };
const target = new EventTarget();
function emit(type, payload) { target.dispatchEvent(new CustomEvent(type, {detail:payload})); }

// Exact event IDs from story_audio_main / story_role_audio. Some bonus rows
// omit a locale when the same clip also belongs to a scene, or when Wwise
// supplies multiple takes. Resolve those locales through the event library.
const bonusStoryIds = new Map([
  ["play_plotvoc_hero3003_2389_2", 610001168],
  ["play_plotvoc_hero3029_2035_2", 610001027],
  ["play_hero3053_mainstory_46_2", 6205309],
  ["play_hero3014_mainstory_39", 6201405],
  ["play_hero3014_mainstory_40", 6201406],
]);

class AudioHub {
  constructor() {
    this.settings = { ...defaults };
    try {
      const saved = JSON.parse(localStorage.getItem(prefsKey));
      Object.assign(this.settings, saved);
      // The previous version wrote its default "zh" even on a volume change.
      if (!languages.includes(saved?.lang) || (saved.lang==="zh" && !saved.explicitLang)) {
        this.settings.lang="auto";
      }
    } catch {}
    window.addEventListener("ninepets-language", () => {
      if (this.settings.lang==="auto") this.stopVoice();
    });
    this.items = new Map();
    this.bonus = new Map();
    this.urls = new Map();
    this.effects = new Set();
    this.eventVoices = new WeakMap();
    this.eventPaths = new WeakMap();
    this.events = {};
    this.effectVersion = 0;
    this.musicVersion = 0;
    this.paused = new Set();
    this.version = 0;
    this.ready = library("list").then(rows => {
      for (const row of rows) this.items.set(row.key, row);
    }).catch(() => { this.unavailable = true; });
    const unlock = () => {
      this.unlockVoice();
      if (this.bgm?.paused && this.settings.music) this.bgm.play().catch(()=>{});
      if (this.pendingEntrance) this.cue(this.pendingEntrance);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("click", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("pagehide", () => this.stopAll());
    window.addEventListener("pageshow", e => { if(e.persisted) this.music(this.scene); });
  }

  // A cutscene may last longer than the browser's transient user activation.
  // Prime the dialogue element during the gesture with 1 ms of silent PCM.
  unlockVoice() {
    if (!this.settings.voice) return;
    if (window.AudioContext) {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended") this.context.resume().catch(()=>{});
    }
    if (this.current || this.voiceUnlocked) return;
    const element = this.voiceElement ??= new Audio();
    this.voiceUnlocked = true;
    element.src = "data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA";
    if(this.settings.hq)primeTracks(element.src);
    element.play().catch(() => { if (!this.current) this.voiceUnlocked = false; });
  }

  get lang() { return this.settings.lang==="auto" ? getLang() : this.settings.lang; }
  save() { try { localStorage.setItem(prefsKey,JSON.stringify(this.settings)); } catch {} }
  setVoiceLanguage(lang) {
    if (lang!=="auto" && !languages.includes(lang)) return;
    if (this.settings.lang===lang) return;
    this.stopVoice();
    this.settings.lang=lang;
    this.settings.explicitLang=lang!=="auto";
    this.save();
    emit("change",{language:true});
  }
  on(type, fn) {
    const cb = event => fn(event.detail);
    target.addEventListener(type, cb);
    return () => target.removeEventListener(type, cb);
  }
  typeName(type) {
    if (type==="shop") return tr("商店","Shop");
    if (type==="activity") return tr("活动录音","Event");
    if (type==="story") return tr("角色剧情","Character story");
    if (type==="level") return tr("关卡录音","Stage");
    return names[getLang()][type] || String(type);
  }
  loadResAudio() {
    // A mounted core ZIP carries all IDs. Prefer the server's coverage list
    // when present so a partial set of local packs doesn't enable dead links.
    const hostedURL = new URL("../reslib/events.json",import.meta.url);
    const tracks=soundIndex();
    return this.resLoading ??= fetch(hostedURL)
      .then(r => r.ok ? r.json() : null)
      .catch(()=>null)
      .then(async data => {
        if (!data && hasLocalResource("events.json")) {
          data = await fetch(resUrl("events.json")).then(r => r.json());
          data.hosted = [];
        }
        await tracks;
        this.events = data?.events || {};
        this.hosted = data?.hosted ? new Set(data.hosted) : null;
        return !!data;
      }).catch(() => false);
  }
  available(file) {
    return file && (!this.hosted || this.hosted.has(file) || hasTrack(file) || hasLocalResource("audio/"+file));
  }
  high(key) {
    return this.hosted && key && hasTrack(key) && (this.settings.hq || !this.hosted.has(key))
      && !hasLocalResource("audio/"+key);
  }
  warm(id,channel="voice",battleEvent){
    if (!(channel==="voice" ? this.settings.voice : channel==="sfx" ? this.settings.effects : this.settings.music)) return;
    for(const [idx,group] of this.eventFiles(id,channel).entries()) {
      const key=channel==="voice"?"voice:"+this.lang+":"+id+":" : channel+":"+id+":"+idx;
      const path=battleEvent?this.pickPath(group,key,battleEvent):group[0];
      if(this.high(path))prepare(path);
      if(battleEvent && this.hosted?.has(path) && !hasLocalResource("audio/"+path)) {
        // Warm the short same-origin fallback as well as the range request.
        fetch(resUrl("audio/"+path), {cache:"force-cache"}).catch(()=>{});
      }
    }
  }
  track(path, battleEvent) {
    const url=resUrl("audio/"+path);
    return this.high(path)?new SoundClip(path,this.hosted.has(path)?url:null,!!battleEvent):new Audio(url);
  }
  eventFiles(id, channel="voice", voiceLang=this.lang) {
    const row = this.events[id];
    if (!row) return [];
    // Two character lines are instrumental flute recordings shared across languages.
    const flute = Number(id)===1308427 || Number(id)===1308428;
    const lang = channel==="voice" ? (flute || sharedBattleVoice(id) ? "common" : voiceLang) : row.common ? "common" :
      (channel==="sfx" && !String(id).startsWith("4") ? voiceLang : "common");
    const entries = [row[lang], ...row.layers?.[lang] || []];
    return entries.map(v=>(Array.isArray(v) ? v : [v]).filter(path=>this.available(path))).filter(a=>a.length);
  }
  hasEvent(id, channel="voice", lang=this.lang) { return !!this.eventFiles(id,channel,lang).length; }
  pickPath(options, id, event, lang=this.lang) {
    if (!options?.length) return null;
    if (event && String(id).startsWith("voice:")) {
      options=spellTakes(options,event,this.roleLines,this.events,lang);
    }
    let chosen = event && this.eventPaths.get(event);
    if (event && !chosen) this.eventPaths.set(event,chosen=new Map());
    if (chosen?.has(id) && options.includes(chosen.get(id))) return chosen.get(id);
    const path = options[Math.floor(Math.random()*options.length)];
    chosen?.set(id,path);
    return path;
  }
  async playEvent(id, {channel="voice", onended, battleEvent, loop, speed=1, gain=1, fade=0}={}) {
    if (channel==="voice") return this.cue({audio:id,inline:true,onended,battleEvent,speed,
      heroId:battleEvent?.actorId,skinId:battleEvent?.skinId,type:battleEvent?18:undefined});
    const music = channel==="music";
    const version = music ? ++this.musicVersion : this.effectVersion;
    await this.loadResAudio();
    if (version !== (music ? this.musicVersion : this.effectVersion)) return false;
    const groups=this.eventFiles(id,channel);
    if (!groups.length || !(music ? this.settings.music : this.settings.effects)) return false;
    if (music) {this.bgm?.pause();this.bgm?.dispose?.()}
    const results=await Promise.all(groups.map(async (options,idx)=>{
      const path=this.pickPath(options,channel+":"+id+":"+idx,battleEvent);
      const el = this.track(path, battleEvent);
      el.eventId=id;
      el.gain=fade?0:gain;
      el.playbackRate=speed;
      el.loop=loop??music;
      if (music) this.bgm=el;
      else this.effects.add(el);
      const done=()=>{
        clearInterval(el.ramp);
        el.dispose?.();
        if(this.bgm===el) this.bgm=null;
        this.effects.delete(el);
        if (!idx) onended?.();
      };
      el.onended=el.onerror=done;
      this.mix();
      try { await el.play(); if(fade)this.ramp(el,gain,fade); return true; }
      catch { el.dispose?.();this.effects.delete(el); if(this.bgm===el) this.bgm=null; return false; }
    }));
    return results.some(Boolean);
  }
  ramp(el,gain,seconds,stop=false){
    if(!el)return;
    clearInterval(el.ramp);
    const from=el.gain??1,start=performance.now();
    const tick=()=>{
      const t=seconds?Math.min(1,(performance.now()-start)/(seconds*1000)):1;
      el.gain=from+t*(gain-from);
      this.mix();
      if(t>=1){
        clearInterval(el.ramp);
        if(stop&&this.bgm===el)this.stopEvent("music");
      }
    };
    if(seconds)el.ramp=setInterval(tick,40);
    tick();
  }
  stopEvent(channel) {
    if(channel==="voice") return this.stopVoice();
    const music=channel==="music";
    for(const el of music ? [this.bgm] : this.effects) {
      if (!el) continue;
      el.onended=el.onerror=null;
      clearInterval(el.ramp);
      el.pause();el.dispose?.();
      this.paused.delete(el);
    }
    if(music){this.musicVersion++;this.bgm=null;}
    else {this.effectVersion++;this.effects.clear();}
  }
  pauseAction(paused) {
    if(paused) {
      for(const el of [this.current?.element,...this.effects]) {
        if(el && !el.paused){ this.paused.add(el); el.pause(); }
      }
    } else {
      for(const el of this.paused) el.play().catch(()=>{});
      this.paused.clear();
    }
  }
  loadRoleLines() {
    return this.index ??= fetch(new URL("../registry/v1/media/voices.json",import.meta.url))
      .then(r=>{ if(!r.ok) throw Error(r.status); return r.json(); })
      .then(data=>this.roleLines=data.characters)
      .catch(()=>{ this.index = null; return {}; });
  }
  async list(heroId, skinId) {
    this.bonusIndex ??= fetch(resUrl("bonus/index.json"))
      .then(r=>r.ok?r.json():null).then(data=>data?.characters || {}).catch(()=>({}));
    const [,,extra,roles]=await Promise.all([this.ready,this.loadResAudio(),this.bonusIndex,this.loadRoleLines()]);
    const entries = roles[heroId] || [];
    const found = new Map();
    // 37's past portrait has a rig but shares the default interaction lines.
    const voiceSkin = Number(heroId)===3066 && Number(skinId)===30660001 ? 306601 : Number(skinId);
    for (const [audio,type,skins,different,mouth] of entries) {
      if (!skinId || !skins.length || skins.includes(voiceSkin)) {
        found.set(audio,{audio,type,skins,different:!!different,auto:mouth===1});
      }
    }
    for (const entry of extra[heroId] || []) {
      this.bonus.set(entry.event,entry);
      found.set(entry.event,{audio:entry.event,type:entry.type,bonus:true});
    }
    for (const item of this.items.values()) {
      if (!item.type || item.heroId!==Number(heroId) || item.lang!==this.lang) continue;
      if (item.skinId && Number(skinId)!==item.skinId) continue;
      found.set(item.audio,{audio:item.audio,type:item.type,skins:item.skinId?[item.skinId]:[],different:false,auto:!item.mouth.length});
    }
    return [...found.values()];
  }

  url(row) {
    if (!this.urls.has(row.key)) this.urls.set(row.key,URL.createObjectURL(row.file));
    return this.urls.get(row.key);
  }
  sharedStorySound(id) {
    const row=this.events[id];
    return !!row?.common && Object.keys(row).length===1;
  }
  getClip({heroId,skinId,audio,battleEvent,script}, captionLang=getLang(), lang=this.lang) {
    if (!audio) return null;
    const prefix = "voice:"+lang+":"+audio+":";
    const row = this.items.get(prefix+(skinId||0)) || this.items.get(prefix+"0");
    if (row && (!row.heroId || !heroId || row.heroId===Number(heroId))) {
      return { ...row, url:this.url(row), subtitle:localText(row.subtitle, captionLang) };
    }
    const bonus=this.bonus.get(audio)?.[lang];
    if (bonus) return {audio, heroId, skinId, lang, path:hasTrack(bonus)?bonus:"bonus/"+bonus, url:resUrl("bonus/audio/"+bonus), subtitle:""};
    const eventId = bonusStoryIds.get(audio) ?? audio;
    // Non-verbal story cues (e.g. animal calls) use the shared sound bank.
    const shared=!!script && this.sharedStorySound(eventId);
    const path=this.pickPath(this.eventFiles(eventId,shared?"sfx":"voice",lang)[0],prefix,battleEvent,lang);
    return path ? {audio, heroId, skinId, lang, shared, path, url:resUrl("audio/"+path),subtitle:""} : null;
  }
  getStory(entry) { return this.items.get("story:"+entry)?.lines || []; }
  storySource(entry) { return this.items.get("story:"+entry)?.source || ""; }
  getScript(id) { return this.items.get("script:"+id)?.lines || []; }

  async cue(request) {
    this.pendingEntrance = null;
    const ticket = ++this.version;
    await Promise.all([this.ready, this.loadResAudio()]);
    let {heroId,skinId,type,audio} = request;
    if (!this.settings.voice || ticket !== this.version) return false;
    const eventCue = !audio && !!type;
    if (eventCue && type===2 && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      this.pendingEntrance=request;
      return false;
    }
    if (eventCue) {
      const lines = await this.list(heroId,skinId);
      const available = kind => lines.filter(c => c.type===kind && this.getClip({...request,audio:c.audio}));
      let options = available(type);
      // The supplied 4.2 role table has hit lines but no separate knockout
      // category. Prefer a custom retreat clip, then use the final hit.
      if (type===8 && request.battleEvent && !options.length) {
        type=6;
        options=available(type);
      }
      const event = request.battleEvent;
      const previous = event && this.eventVoices.get(event);
      if (options.some(c => c.audio === previous)) {
        audio = previous;
      } else {
        const pool = options.length>1 ? options.filter(c=>c.audio!==this.lastAudio) : options;
        audio = pool[Math.floor(Math.random()*pool.length)]?.audio;
        if (event && audio && ticket === this.version) this.eventVoices.set(event,audio);
      }
    }
    const clip = this.getClip({...request,audio});
    if (!clip || ticket!==this.version) return false;
    this.releaseVoice();
    const hq=this.high(clip.path)&&!clip.url.startsWith("blob:");
    const element = hq ? new SoundClip(clip.path,clip.url,!!request.battleEvent) : (this.voiceElement ??= new Audio());
    if(!hq)element.src = clip.url;
    if (request.dialogue) clip.subtitle ||= request.dialogue;
    const active = {clip,element,heroId,skinId,type,audio,analyser:null,dialogue:!!request.dialogue};
    this.current = active;
    this.lastAudio = audio;
    element.volume = this.settings.voice;
    element.playbackRate = request.speed || 1;
    const finish = () => {
      if (this.current!==active) return;
      this.releaseVoice();
      if (active.started) request.onended?.();
    };
    element.onended = finish;
    element.onerror = finish;
    if(hq)active.analyser=element.meter(this.context);
    else try {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended") {
        this.context.resume().catch(()=>{});
        // A new page can require a gesture. Never leave the reader waiting on resume().
        if (!navigator.userActivation?.hasBeenActive) throw new Error("Audio locked");
      }
      if (this.current!==active) return false;
      active.analyser = this.context.createAnalyser();
      active.analyser.fftSize = 512;
      active.source = this.voiceSource ??= this.context.createMediaElementSource(element);
      active.source.connect(active.analyser);
      active.analyser.connect(this.context.destination);
    } catch { active.analyser = null; }
    if (this.current!==active) return false;
    try {
      await element.play();
      if (this.current!==active) return false;
      active.started=true;
      this.voiceUnlocked=true;
      if (this.caption && this.settings.captions && clip.subtitle && !request.inline) {
        this.caption.textContent = clip.subtitle;
        this.caption.hidden = false;
      }
      this.mix();
      emit("voice",active);
      return true;
    } catch {
      if (this.current===active) {
        finish();
        if(!request.inline && !request.battleEvent) showToast(tr("无法播放，请检查音频格式或点击后重试","Cannot play this clip. Check its format or tap to retry."));
      }
      return false;
    }
  }
  releaseVoice() {
    const active=this.current;
    if(!active) return;
    this.current=null;
    active.element.onended=active.element.onerror=null;
    active.element.pause();
    active.element.dispose?.();
    this.paused.delete(active.element);
    active.source?.disconnect();
    active.analyser?.disconnect?.();
    if(this.caption) this.caption.hidden=true;
    this.mix();
    emit("stop",active);
  }
  stopVoice() { this.version++; this.pendingEntrance=null; this.releaseVoice(); }
  stopAll() {
    this.stopVoice();
    this.stopEvent("music");
    this.stopEvent("sfx");
    for(const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
  mix() {
    if(this.bgm) this.bgm.volume=Math.min(1,this.settings.music*(this.bgm.gain??1)*(this.current?0.32:1));
    if(this.current) this.current.element.volume=this.settings.voice;
    for(const effect of this.effects) effect.volume=Math.min(1,this.settings.effects*(effect.gain??1));
  }
  async music(scene) {
    this.scene=scene;
    this.stopEvent("music");
    const version=this.musicVersion;
    await this.ready;
    if(this.scene!==scene || version!==this.musicVersion) return;
    const track=this.items.get("music:"+scene);
    if(!this.settings.music) return;
    let url,stream;
    if(track) url=this.url(track);
    else if(scene==="battle"){
      await this.loadResAudio();
      if(this.scene!==scene || version!==this.musicVersion) return;
      // Wwise's transition cues in this playlist are short one-shots.
      const loop=this.events[3410001]?.common?.find?.(p=>p.endsWith("/23622818.ogg"));
      if(!this.available(loop)) return;
      stream=this.track(loop);
    } else return;
    const bgm=this.bgm=stream||new Audio(url);
    bgm.loop=true;
    this.mix();
    bgm.play().catch(()=>{ /* retry on a user gesture */ });
  }
  playEffect(name) {
    const item=this.items.get("effects:"+name);
    if(!item) {
      const id=({card:2000035,merge:2000036})[name];
      if(!id || !this.hasEvent(id,"sfx")) return false;
      this.playEvent(id,{channel:"sfx"});
      return true;
    }
    if(!this.settings.effects) return true;
    const effect=new Audio(this.url(item));
    this.effects.add(effect);
    effect.volume=Math.min(1,this.settings.effects*(effect.gain??1));
    effect.onended=effect.onerror=()=>this.effects.delete(effect);
    effect.play().catch(()=>this.effects.delete(effect));
    return true;
  }
  async attach({heroId,skinId,audio,type,lang}, file) {
    const entry={heroId,skinId,audio,type,lang,file:file.name};
    const manifest=new File([JSON.stringify({clips:[entry]})],"recording.json");
    return this.updateLibrary([manifest,file]);
  }
  async saveStory(entry,lines,source) {
    const pack=new File([JSON.stringify({stories:[{entry,lines}]})],"dialogue.json");
    return this.updateLibrary([pack],source);
  }
  async updateLibrary(files,source) {
    await this.ready;
    const rows=files ? await readPack(files,this.lang) : [];
    // Allow the reader to reopen its own input without flattening rich media packs.
    if(source && rows.length===1 && rows[0].key.startsWith("story:")) rows[0].source=source;
    if(!this.unavailable) await library(files?"put":"clear",rows);
    this.stopAll();
    if(!files) this.items.clear();
    for(const row of rows) this.items.set(row.key,row);
    this.music(this.scene);
    emit("change");
    return rows.length;
  }

  mount(root) {
    if(!root) return;
    if(!this.caption) {
      const link=document.createElement("link");
      link.rel="stylesheet";
      link.href=new URL("../css/audio.css",import.meta.url).href;
      document.head.append(link);
      this.caption=document.createElement("div");
      this.caption.className="audio-caption";
      this.caption.hidden=true;
      this.caption.setAttribute("aria-live","polite");
      document.body.append(this.caption);
    }
    const button=document.createElement("button");
    button.className="btn audio-open";
    button.type="button";
    button.dataset.i18n="mediaSettings";
    button.textContent=tr("音频设置","Audio");
    button.onclick=()=>this.openSettings();
    root.replaceChildren(button);
  }

  async openSettings() {
    await this.ready;
    if(this.dialog?.open) return;
    const d=this.dialog=document.createElement("dialog");
    d.className="audio-dialog";
    d.setAttribute("aria-labelledby","audio-title");
    d.innerHTML='<form method="dialog"><h2 id="audio-title"></h2><button class="btn" value="close">×</button></form>';
    d.querySelector("button").ariaLabel=tr("关闭","Close");
    d.querySelector("h2").textContent=tr("音频与字幕","Audio & subtitles");
    const make=(tag,text,parent=d)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      parent.append(el);
      return el;
    };
    const locale=make("select","",make("label",tr("配音语言","Voice language")));
    locale.add(new Option(tr("跟随页面（中文）","Follow page (English)"),"auto"));
    languages.forEach((code,i)=>locale.add(new Option(["中文","English","日本語","한국어"][i],code)));
    locale.value=this.settings.lang;
    const save=()=>this.save();
    locale.onchange=()=>this.setVoiceLanguage(locale.value);
    const hq=make("input","",make("label",tr("高清音质（消耗更多流量）","High quality (uses more data)")));
    hq.type="checkbox";hq.checked=this.settings.hq;
    hq.onchange=()=>{this.settings.hq=hq.checked;save()};
    const coverage=make("p","");
    const updateCoverage=()=>coverage.textContent=["ja","ko"].includes(this.lang)
      ? tr("日语与韩语录音仅覆盖部分联动角色。其他角色可切换中文或英文。","Japanese and Korean recordings cover select crossover characters. Choose Chinese or English for other characters.")
      : "";
    updateCoverage();
    locale.addEventListener("change",updateCoverage);
    const packs=make("button",tr("高清与离线下载","High-quality & offline downloads"));
    packs.className="btn";packs.onclick=openMediaPacks;
    for(const [key,title] of [["voice",tr("角色语音","Voice")],["music",tr("背景音乐","Music")],["effects",tr("技能与界面音效","Skill and interface effects")]]) {
      const label=make("label",title);
      const slider=make("input","",label);
      slider.type="range";slider.min=0;slider.max=100;slider.value=Math.round(this.settings[key]*100);
      const output=make("output",slider.value+"%",label);
      slider.oninput=()=>{
        this.settings[key]=Number(slider.value)/100;
        output.textContent=slider.value+"%";
        if(key==="music"&&(!this.bgm||!this.settings.music))this.music(this.scene);
        this.mix();save();
      };
    }
    const captions=make("input","",make("label",tr("语音字幕","Voice captions")));
    captions.type="checkbox";captions.checked=this.settings.captions;
    captions.onchange=()=>{this.settings.captions=captions.checked;if(!captions.checked)this.caption.hidden=true;save();emit("change");};
    make("h3",tr("本地媒体库","Local library"));
    const status=make("p","");
    status.setAttribute("role","status");
    const summary=()=>status.textContent=(this.unavailable?tr("仅本页有效","This page only"):tr("保存在此浏览器","Saved in this browser"))+" · "+this.items.size+tr(" 条记录"," entries");
    summary();
    make("p",tr("选择音频目录可批量识别编号录音，如 1306601.zh.ogg。单条录音也可在角色页按「添加」。导入清单时，请一并选择引用的文件。同一语言、编号与衣着会覆盖旧记录。","Import a folder of numbered clips like 1306601.en.ogg, or add any recording from a character page. Select manifests with all referenced files. Matching IDs, languages and skins are replaced."));
    const example=make("a",tr("下载清单示例","Download example manifest"));
    example.href=new URL("../media-example.json",import.meta.url).href;example.download="media-example.json";
    const file=make("input","");
    file.type="file";file.multiple=true;file.accept=".json,audio/*,.ogg,.opus,.wav,.mp3,.m4a,.jpg,.jpeg,.png,.webp";file.hidden=true;
    const actions=make("div","");
    const choose=make("button",tr("导入文件","Import files"),actions);
    const folder=make("button",tr("音频目录","Audio folder"),actions);
    const clear=make("button",tr("清空浏览器导入","Clear browser imports"),actions);
    choose.className=folder.className=clear.className="btn";
    choose.onclick=()=>file.click();
    const operate=async (files,skipped=0)=>{
      choose.disabled=folder.disabled=clear.disabled=true;
      status.textContent=tr("正在保存…","Saving…");
      try {
        const count=await this.updateLibrary(files);
        summary();
        if (count) status.textContent+=" · "+tr("已导入 ","Imported ")+count;
        if (skipped) status.textContent+=" · "+tr("跳过 ","Skipped ")+skipped;
      }
      catch(err){status.textContent=tr("导入或存储失败 · ","Import or storage failed · ")+err.message;}
      finally {choose.disabled=folder.disabled=clear.disabled=false;file.value="";}
    };
    folder.hidden=!("webkitdirectory" in file);
    folder.onclick=()=>{
      const input=document.createElement("input");
      input.type="file";input.webkitdirectory=true;input.multiple=true;
      input.onchange=()=>{
        const all=[...input.files], found=[];
        for(const item of all) {
          const match=/^(\d+)(?:\.(zh|en|ja|ko))?\.(wav|mp3|ogg|opus|m4a|aac|flac|webm)$/i.exec(item.name);
          if(!match||!item.size)continue;
          const dir=item.webkitRelativePath.split("/").slice(0,-1).reverse().find(v=>/^(zh|en|ja|ko)$/i.test(v));
          const lang=(match[2]||dir||this.lang).toLowerCase();
          found.push(new File([item],match[1]+"."+lang+"."+match[3],{type:item.type}));
        }
        if(found.length)operate(found,all.length-found.length);
        else status.textContent=tr("未找到编号音频。可以在角色页逐条添加。","No numbered audio. Add individual recordings from a character page.");
      };
      input.click();
    };
    file.onchange=()=>{if(file.files.length)operate([...file.files]);};
    clear.onclick=()=>{if(confirm(tr("清空此浏览器中的所有 9Pets 录音和本地剧情？原文件会保留。","Remove imported 9Pets media and stories from this browser? Source files will be kept.")))operate(null);};
    d.onclose=()=>d.remove();
    document.body.append(d);
    d.showModal();
  }
}
export const audioHub=new AudioHub();
