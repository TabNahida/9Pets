// Character Workbench page logic (Pure Vanilla ES Module)
import { applyStaticI18n, bindLangToggle, formatBytes, getLang, showToast, t } from "./i18n.js";
import { ModelStage } from "./viewer.js";
import { audioHub } from "./audio-hub.js";
import { readingReady, translation } from "./reading.js";
import { birthdayCatalog } from "./birthdays.js";
import { renderProfile, mountProfileDialogue } from "./character-profile.js";
import { profileImage } from "./profile-image.js";
import { fightSkin, isCombatRole } from "./combat-roster.js";
import { renderDialogue, nextDialogue } from "./character-dialogue.js";

const params = new URLSearchParams(window.location.search);
const isPet = params.get("companion")==="1";
const isEmbed = isPet || params.get("embed") === "1";

const state = {
  indexData: null,
  char: null,
  skinIndex: 0,
  mode: null, // "live2d" | "standing" | "room" | "fight"
  stage: null,
  currentControls: null,
};

const AFF_LABEL_KEY = {
  Mineral: "affMineral",
  Star: "affStar",
  Plant: "affPlant",
  Beast: "affBeast",
  Spirit: "affSpirit",
  Intellect: "affIntellect",
};

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
};

const els = {
  avatar: document.getElementById("charAvatar"),
  title: document.getElementById("charTitle"),
  meta: document.getElementById("charMeta"),
  dossierTags: document.getElementById("dossierTags"),
  signatureWrap: document.getElementById("signatureWrap"),
  signatureImg: document.getElementById("signatureImg"),
  huijiLink: document.getElementById("huijiLink"),
  skinList: document.getElementById("skinList"),
  selectedGarment: document.getElementById("selectedGarment"),
  garmentCount: document.getElementById("garmentCount"),
  skinLore: document.getElementById("skinLore"),
  modeTabs: document.getElementById("modeTabs"),
  viewport: document.getElementById("stageViewport"),
  overlay: document.getElementById("stageOverlay"),
  motionChips: document.getElementById("motionChips"),
  exprWrap: document.getElementById("exprWrap"),
  exprChips: document.getElementById("exprChips"),
  downloadList: document.getElementById("downloadList"),
  techGrid: document.getElementById("techGrid"),
  bgButtons: [...document.querySelectorAll("[data-bg]")],
  resetBtn: document.getElementById("resetViewBtn"),
  snapBtn: document.getElementById("snapBtn"),
  obsBtn: document.getElementById("copyObsBtn"),
};

function availableModes(skin) {
  const m = skin.models || {};
  const list = [];
  if (m.live2d) list.push({ id: "live2d", labelKey: "modeLive2d", info: m.live2d });
  if (m.standingSpine) list.push({ id: "standing", labelKey: "modeStanding", info: m.standingSpine });
  if (m.chibiSpine?.variants) {
    const room = m.chibiSpine.variants.find((v) => v.name === "room");
    const fight = m.chibiSpine.variants.find((v) => v.name === "fight");
    if (room) {
      list.push({
        id: "room",
        labelKey: "modeRoom",
        info: { ...room, upstreamDir: m.chibiSpine.upstreamDir },
      });
    }
    if (fight) {
      list.push({
        id: "fight",
        labelKey: "modeFight",
        info: { ...fight, upstreamDir: m.chibiSpine.upstreamDir },
      });
    }
  }
  return list;
}

function currentSkin() {
  return state.char?.skins?.[state.skinIndex] || null;
}

const voice = {
  rows: [], playing: null, revision: 0, idleTimer: null,
  heading: document.getElementById("voiceHeading"),
  settings: document.getElementById("voiceSettings"),
  count: document.getElementById("voiceCount"),
  type: document.getElementById("voiceType"),
  search: document.getElementById("voiceSearch"),
  touch: document.getElementById("voiceTouch"),
  idle: document.getElementById("voiceIdle"),
  next: document.getElementById("voiceNext"),
  filters: document.getElementById("voiceFilters"),
  pause: document.getElementById("voicePause"),
  seek: document.getElementById("voiceSeek"),
  file: document.getElementById("voiceFile"),
  notice: document.getElementById("voiceNotice"),
  player: document.getElementById("voicePlayer"),
  title: document.getElementById("voiceTitle"),
  stop: document.getElementById("voiceStop"),
  subtitle: document.getElementById("voiceSubtitle"),
  list: document.getElementById("voiceList"),
};
const touchTypes = [13, 12];
const idleTypes = [16, 20, 21];
const localize = (zh, en) => getLang() === "zh" ? zh : en;

function voiceKey({ audio, type }) {
  return { heroId: state.char.charId, skinId: currentSkin().skinId, audio, type };
}

function showVoiceList(open) {
  voice.count.setAttribute("aria-expanded",String(open));
  voice.filters.hidden = voice.list.hidden = !open;
}

function renderVoiceList() {
  const query = voice.search.value.toLowerCase().trim();
  const result = voice.rows.filter(({ type, audio, clip }) =>
    (!voice.type.value || voice.type.value === String(type)) &&
    (!query || [audio, audioHub.typeName(type), clip?.subtitle].some(
      (text) => String(text || "").toLowerCase().includes(query)
    ))
  );
  voice.notice.textContent = !voice.rows.length
    ? localize("暂无此衣着的语音记录。", "No voice entries for this garment.")
    : !voice.rows.some(row=>row.clip)
      ? audioHub.lang==="en" ? localize("此衣着暂无英文角色录音。","No English voice lines for this garment.")
        : localize("当前语言暂无录音，可在音频设置里切换配音。","Try another voice language in Audio settings.")
      : !result.length
      ? localize("没有匹配的语音。", "No matching voice lines.")
      : !result.some((r) => r.clip)
        ? localize("此筛选下暂无可播放的配音。", "No playable clips for this selection.")
        : "";
  const missing=result.filter(r=>!r.clip);
  const chineseOnly = new Set(audioHub.lang!=="zh" ? missing.filter(row=>audioHub.getClip(voiceKey(row),getLang(),"zh")) : []);
  if (chineseOnly.size) {
    const locale = {en:["英文","English"],ja:["日文","Japanese"],ko:["韩文","Korean"]}[audioHub.lang];
    voice.notice.textContent=localize(
      missing.length+" 条暂无"+locale[0]+"录音。",missing.length+" "+(missing.length===1?"line has":"lines have")+" no "+locale[1]+" recording.");
    const change=document.createElement("button");
    change.type="button";
    change.className="voice-switch";
    change.textContent=localize("切换中文配音","Use Chinese voices");
    change.onclick=()=>audioHub.setVoiceLanguage("zh");
    voice.notice.append(change);
  }
  voice.list.replaceChildren();
  const sequence = new Map();
  for (const row of voice.rows) {
    const group = sequence.get(row.type) || [];
    group.push(row.audio);
    sequence.set(row.type, group);
  }
  for (const row of result) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "voice-row";
    btn.dataset.audio = row.audio;
    btn.disabled = !row.clip;
    btn.title = row.clip?.subtitle || (row.clip ? "" : audioHub.lang==="en" ? localize("暂无英文录音","No English recording") : localize("当前语言未收录", "Unavailable in this language"));
    const label = document.createElement("span");
    const id = document.createElement("small");
    const group = sequence.get(row.type);
    label.textContent = audioHub.typeName(row.type) + (group.length > 1 ? " " + (1 + group.indexOf(row.audio)) : "");
    id.textContent = row.bonus ? (row.clip ? "" : localize("未收录","Unavailable")) : row.audio;
    if (row.bonus) btn.title=row.audio;
    btn.append(label, id);
    btn.addEventListener("click", () => {
      if (btn.getAttribute("aria-pressed") === "true") audioHub.stopVoice();
      else playVoice(row);
    });
    if (chineseOnly.has(row)) {
      const line=document.createElement("div");
      line.className="missing-voice";
      const change=document.createElement("button");
      change.className="attach-voice";
      change.type="button";
      change.textContent=localize("中文播放","Play in Chinese");
      change.onclick=()=>{audioHub.setVoiceLanguage("zh");playVoice(row);};
      line.append(btn,change);
      voice.list.append(line);
    }
    else if (row.clip || row.bonus) voice.list.append(btn);
    else {
      const line = document.createElement("div");
      line.className = "missing-voice";
      const attach = document.createElement("button");
      attach.className = "attach-voice";
      attach.textContent = localize("添加", "Add");
      attach.setAttribute("aria-label", attach.textContent + " " + label.textContent + " " + row.audio);
      attach.onclick = () => {
        voice.pending = { ...voiceKey(row), lang: audioHub.lang };
        voice.file.click();
      };
      line.append(btn, attach);
      voice.list.append(line);
    }
  }
  markVoiceRow();
}

function markVoiceRow() {
  voice.subtitle.hidden = !voice.subtitle.textContent || !audioHub.settings.captions;
  for (const btn of document.querySelectorAll("#voiceArchive .voice-row:enabled")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.audio === String(voice.playing?.audio)));
  }
}

function renderVoiceLanguages(rows) {
  const bar = document.getElementById("voiceLanguages");
  bar.replaceChildren();
  bar.setAttribute("aria-label", localize("配音语言", "Voice language"));
  const options = [["auto",localize("跟随页面","Auto")],["zh","中文"],["en","English"],["ja","日本語"],["ko","한국어"]];
  for (const [lang,label] of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.lang = lang;
    button.textContent = label;
    button.setAttribute("aria-pressed", String(audioHub.settings.lang === lang));
    const code = lang==="auto" ? getLang() : lang;
    // Shared instrumental clips do not imply a localized voice pack.
    const count = rows.filter(row => {
      const clip = audioHub.getClip(voiceKey(row),getLang(),code);
      return clip && !clip.url.includes("/hero3084_mainsfx/");
    }).length;
    button.title = label+" · "+count+localize(" 条可播放"," playable");
    button.disabled = !count && lang !== "auto";
    button.onclick = () => audioHub.setVoiceLanguage(lang);
    bar.append(button);
  }
  bar.hidden = !rows.length;
}

async function refreshVoices() {
  if (isEmbed || !currentSkin()) return;
  const rev = ++voice.revision;
  const selected = voice.type.value;
  voice.rows = [];
  document.getElementById("voiceLanguages").hidden = true;
  document.getElementById("roleDialogue").hidden=true;
  voice.list.replaceChildren();
  voice.touch.disabled = voice.idle.disabled = true;
  voice.count.textContent = "";
  voice.notice.textContent = localize("正在读取语音档案…", "Loading voice entries…");
  try {
    const hero = state.char.charId;
    const [rows, bios] = await Promise.all([audioHub.list(hero, currentSkin().skinId),birthdayCatalog()]);
    if (rev !== voice.revision) return;
    const count = bios[hero]?.lines.length || 0;
    const skillLink = document.getElementById("skillLink");
    // 3161 has a dedicated preview for the imported 4.2 fight rigs.
    const fight = currentSkin().models?.chibiSpine?.variants?.find(v=>v.name==="fight");
    skillLink.hidden = !fight || (!!fight.resourceDir && hero!=="3161") || !isCombatRole(hero);
    const skinId=fightSkin(currentSkin().skinId);
    skillLink.textContent = hero==="3161" ? localize("观看技能动作预览","Skill motion preview")
      : skinId===String(currentSkin().skinId) ? localize("观看技能演出","Skill preview") : localize("观看初始衣着演出","Base outfit preview");
    skillLink.href = "battle.html?mode=skills&hero="+hero+"&skin="+skinId;
    const birthdayLink = document.getElementById("birthdayLink");
    birthdayLink.hidden = !count;
    birthdayLink.href = "stories.html?birthday=" + hero;
    birthdayLink.textContent = localize("阅读生日故事","Birthday stories") + " (" + count + ")";
    const wiki = document.getElementById("wikiVoices");
    wiki.hidden = !state.char.huijiUrl;
    if (state.char.huijiUrl) wiki.href = state.char.huijiUrl + "#:~:text=" + encodeURIComponent("语音 Voice");
    wiki.textContent = localize("灰机 Wiki · 语音 ↗","Wiki · Voices ↗");
    voice.rows = rows.map((row) => ({ ...row, clip: audioHub.getClip(voiceKey(row)) }))
      .sort((a, b) => Number(!!b.clip) - Number(!!a.clip) || Number(!!a.bonus)-Number(!!b.bonus) || a.type - b.type || a.audio - b.audio);
    const ready = voice.rows.filter((row) => row.clip);
    renderVoiceLanguages(rows);
    voice.touch.disabled = !ready.some((r) => touchTypes.includes(r.type));
    voice.idle.disabled = !ready.some((r) => idleTypes.includes(r.type));
    voice.next.hidden = !ready.length;
    voice.count.textContent = ready.length + " / " + rows.length + localize(" 条可播放", " playable");
    voice.count.disabled = !rows.length;
    showVoiceList(ready.length>0);
    voice.type.replaceChildren(new Option(localize("全部类型", "All types"), ""));
    for (const type of [...new Set(rows.map((row) => row.type))].sort((a, b) => typeof a==="number" && typeof b==="number" ? a-b : String(a).localeCompare(String(b)))) {
      voice.type.add(new Option(audioHub.typeName(type), type));
    }
    voice.type.value = selected;
    if (voice.type.selectedIndex === -1) voice.type.selectedIndex = 0;
    renderVoiceList();
    renderDialogue(hero, currentSkin().skinId, () => rev===voice.revision);
    scheduleIdleVoice();
  } catch {
    if (rev === voice.revision) voice.notice.textContent = localize("语音档案暂时不可用。", "Voice archive unavailable.");
  }
}

async function playVoice(row, manual = true) {
  const rev = voice.revision;
  const played = await audioHub.cue(voiceKey(row)).catch(() => false);
  if (!played && manual && rev === voice.revision && !voice.playing) {
    showToast(localize("无法播放，请检查音频设置和文件。", "Check your audio settings and file."));
  }
}

function triggerVoice(types) {
  if (voice.playing || document.hidden || !state.currentControls) return;
  const pool = voice.rows.filter((row) => row.clip && types.includes(row.type));
  if (pool.length) playVoice(pool[Math.floor(Math.random() * pool.length)], false);
}

function scheduleIdleVoice() {
  clearTimeout(voice.idleTimer);
  if (voice.idle.disabled || !voice.idle.checked || voice.playing || document.hidden) return;
  voice.idleTimer = setTimeout(() => triggerVoice(idleTypes), 60_000);
}

function renderVoiceLabels() {
  voice.heading.textContent = localize("语音档案", "Voice archive");
  voice.next.textContent = localize("播放录音", "Play recording");
  voice.type.setAttribute("aria-label", localize("语音类型", "Voice type"));
  voice.search.placeholder = localize("编号或字幕", "ID or subtitle");
  voice.search.setAttribute("aria-label", voice.search.placeholder);
  voice.touch.nextElementSibling.textContent = localize("点击模型", "Tap the model");
  voice.idle.nextElementSibling.textContent = localize("闲置 60 秒后播放", "Play after 60 s idle");
  voice.stop.textContent = localize("停止", "Stop");
  voice.seek.ariaLabel = localize("播放进度", "Playback position");
  voice.pause.textContent = localize("暂停","Pause");
}

function bindVoiceArchive() {
  if (isEmbed) return;
  renderVoiceLabels();
  audioHub.mount(voice.settings);
  voice.type.addEventListener("change", renderVoiceList);
  voice.search.addEventListener("input", renderVoiceList);
  voice.stop.addEventListener("click", () => audioHub.stopVoice());
  voice.count.addEventListener("click", () => showVoiceList(voice.list.hidden));
  voice.next.addEventListener("click", () => {
    if (voice.playing?.dialogue && nextDialogue(voice.playing.audio)) return;
    const clips = voice.rows.filter(r=>r.clip);
    if (!clips.length) return;
    const index = clips.findIndex(r=>r.audio===voice.playing?.audio);
    playVoice(clips[(index+1)%clips.length]);
  });
  voice.pause.addEventListener("click", async () => {
    const el = voice.playing?.element;
    if (!el) return;
    if (el.paused) await el.play().catch(()=>{});
    else el.pause();
    voice.pause.textContent = el.paused ? localize("继续","Resume") : localize("暂停","Pause");
  });
  voice.seek.addEventListener("input", () => {
    const el = voice.playing?.element;
    if (Number.isFinite(el?.duration)) el.currentTime = el.duration * voice.seek.valueAsNumber / 1000;
  });
  voice.file.addEventListener("change", async () => {
    const file = voice.file.files[0], slot = voice.pending;
    voice.file.value = "";
    if (!file || !slot) return;
    try {
      await audioHub.attach(slot,file);
      if (String(slot.skinId) === currentSkin()?.skinId && slot.lang === audioHub.lang) await playVoice(slot);
    } catch (err) { showToast(localize("导入失败 · ", "Import failed · ")+err.message); }
  });
  voice.idle.addEventListener("change", scheduleIdleVoice);
  for (const name of ["pointerdown", "keydown", "visibilitychange", "wheel"]) {
    document.addEventListener(name, scheduleIdleVoice, { passive: true });
  }
  window.addEventListener("pagehide", () => {
    audioHub.stopVoice();
    clearTimeout(voice.idleTimer);
  });
  window.addEventListener("pageshow", scheduleIdleVoice);
  audioHub.on("change", refreshVoices);
  audioHub.on("voice", (event) => {
    if (String(event.heroId) !== state.char?.charId || String(event.skinId) !== currentSkin()?.skinId) return;
    voice.playing = event;
    clearTimeout(voice.idleTimer);
    voice.player.hidden = false;
    const displayId=audioHub.bonus.has(event.audio)
      ? voice.rows.filter(row=>row.type===event.type).findIndex(row=>row.audio===event.audio)+1
      : event.audio;
    voice.title.textContent = (event.dialogue ? localize("剧情语音","Story dialogue") : audioHub.typeName(event.type)) + " · " + displayId + (event.element.hq?" · HQ":"");
    voice.next.hidden=false;
    voice.next.textContent = localize("下一条","Next clip");
    voice.pause.textContent = localize("暂停","Pause");
    voice.seek.value = 0;
    event.element.ontimeupdate = () => {
      if (event.element.duration) voice.seek.value = 1000 * event.element.currentTime / event.element.duration;
    };
    voice.subtitle.textContent = event.clip.subtitle || "";
    markVoiceRow();
    state.stage.followVoice(event, state.currentControls);
  });
  audioHub.on("stop", () => {
    if (voice.playing) voice.playing.element.ontimeupdate = null;
    voice.playing = null;
    voice.next.hidden=!voice.rows.some(row=>row.clip);
    voice.next.textContent = localize("播放录音","Play recording");
    state.stage.stopVoice();
    voice.player.hidden = true;
    voice.subtitle.textContent = "";
    markVoiceRow();
    scheduleIdleVoice();
  });
}

function formatMetaFor(formatId) {
  switch (formatId) {
    case "live2d-std":
      return { title: t("fmtLive2dTitle"), targets: t("fmtLive2dTargets") };
    case "spine-standing":
      return { title: t("fmtStandingTitle"), targets: t("fmtStandingTargets") };
    case "spine-sd":
    case "spine-chibi":
      return { title: t("fmtChibiTitle"), targets: t("fmtChibiTargets") };
    case "codex-normal":
      return { title: t("fmtCodexNormalTitle"), targets: t("fmtCodexNormalTargets") };
    case "codex-cute":
      return { title: t("fmtCodexCuteTitle"), targets: t("fmtCodexCuteTargets") };
    default:
      return { title: formatId, targets: "" };
  }
}

function renderHeader() {
  const ch = state.char;
  document.querySelector('[data-i18n="navStories"]').href = "stories.html?hero=" + encodeURIComponent(ch.charId);
  const lang = getLang();
  const primary = lang === "zh" ? ch.nameZh || ch.nameEn : ch.nameEn || ch.nameZh;
  const secondary = lang === "zh" ? ch.nameEn : ch.nameZh;
  document.title = `${primary} - 9Pets`;
  els.avatar.src = ch.thumb || AFF_ICON_SRC[ch.afflatus];
  els.avatar.alt = ch.thumb ? primary : "";
  if (ch.profileOnly) profileImage(els.avatar, ch);
  els.title.textContent = primary;
  const bits = [];
  if (secondary && secondary !== primary) bits.push(secondary);
  bits.push(`NO.${ch.charId}`);
  if (ch.birthday) bits.push(ch.birthday);
  els.meta.textContent = bits.join(" · ");
  if (ch.charId === "3999") {
    const shared = document.createElement("a");
    shared.href = "character.html?id=3028";
    shared.className = "shared-model-note";
    shared.textContent = localize("立绘与战斗模型均复用 APPLe →", "Portrait and battle models shared with APPLe →");
    els.meta.append(document.createElement("br"), shared);
  }

  if (els.dossierTags) {
    els.dossierTags.textContent = "";
    if (ch.rarity) {
      const p = document.createElement("span");
      p.className = "dossier-pill";
      p.innerHTML = `<span class="rarity-stars r${ch.rarity}">${"★".repeat(ch.rarity)}</span>`;
      els.dossierTags.appendChild(p);
    }
    if (ch.afflatus && AFF_LABEL_KEY[ch.afflatus]) {
      const p = document.createElement("span");
      p.className = `dossier-pill aff aff-${ch.afflatus}`;
      const icon = AFF_ICON_SRC[ch.afflatus];
      p.innerHTML = icon
        ? `<img class="aff-icon" src="${icon}" alt="" width="15" height="15"><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`
        : `<span class="aff-dot"></span><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`;
      els.dossierTags.appendChild(p);
    }
    if (ch.releaseVersion) {
      const p = document.createElement("span");
      p.className = "dossier-pill";
      p.textContent = ch.releaseVersion.startsWith("S") ? ch.releaseVersion : `v${ch.releaseVersion}`;
      els.dossierTags.appendChild(p);
    }
  }

  if (els.signatureWrap) {
    const hasSig = Boolean(ch.signatureUrl);
    const hasWiki = Boolean(ch.huijiUrl);
    els.signatureWrap.style.display = hasSig || hasWiki ? "" : "none";
    if (els.signatureImg) {
      if (hasSig) {
        els.signatureImg.src = ch.signatureUrl;
        els.signatureImg.style.display = "";
        els.signatureImg.onerror = () => { els.signatureImg.style.display = "none"; };
      } else {
        els.signatureImg.style.display = "none";
      }
    }
    if (els.huijiLink) {
      if (hasWiki) {
        els.huijiLink.href = ch.huijiUrl;
        els.huijiLink.style.display = "";
      } else {
        els.huijiLink.style.display = "none";
      }
    }
  }
}

function renderSkins() {
  const ch = state.char;
  const lang = getLang();
  els.skinList.textContent = "";
  els.garmentCount.textContent = (state.skinIndex + 1) + " / " + ch.skins.length;
  ch.skins.forEach((skin, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `skin-item${idx === state.skinIndex ? " active" : ""}`;

    const img = document.createElement("img");
    img.onerror = () => {
      img.onerror = null;
      img.src = skin.thumb || ch.thumb || "";
    };
    img.src = "reslib/wardrobe/" + skin.skinId + ".webp";
    img.alt = skin.skinNameEn;

    const info = document.createElement("div");
    info.className = "skin-item-info";

    const title = document.createElement("span");
    title.className = "skin-item-title";
    title.textContent = lang === "zh" ? skin.skinNameZh || skin.skinNameEn : skin.skinNameEn || skin.skinNameZh;

    const sub = document.createElement("span");
    sub.className = "skin-item-sub";
    const tags = [];
    if (skin.models?.live2d) tags.push(lang === "zh" ? "Live2D 立绘" : "Live2D Portrait");
    if (skin.models?.standingSpine) tags.push(lang === "zh" ? "Spine 立绘" : "Spine Portrait");
    if (skin.models?.chibiSpine) tags.push(lang === "zh" ? "局内小人" : "In-Game SD");
    sub.textContent = `${skin.skinId} · ${tags.join(" / ") || "Static"}`;
    btn.title = title.textContent + " · " + sub.textContent;
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", String(idx === state.skinIndex));
    if (idx === state.skinIndex) els.selectedGarment.textContent = title.textContent;

    info.append(title, sub);
    btn.append(img, info);
    btn.addEventListener("click", () => {
      if (state.skinIndex === idx) return;
      state.skinIndex = idx;
      const url = new URL(location.href);
      url.searchParams.set("skin",skin.skinId);
      history.replaceState(history.state,"",url);
      renderSkins();
      renderSkinDetails();
      loadSelectedMode();
    });
    els.skinList.appendChild(btn);
  });
  const active = els.skinList.querySelector(".active");
  if (active) els.skinList.scrollLeft = active.offsetLeft - (els.skinList.clientWidth - active.offsetWidth) / 2;
}

function renderModeTabs() {
  const skin = currentSkin();
  const modes = availableModes(skin);
  els.modeTabs.textContent = "";
  if (!modes.some((m) => m.id === state.mode)) {
    state.mode = modes[0]?.id || null;
  }
  for (const m of modes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn${m.id === state.mode ? " active" : ""}`;
    btn.title = t(m.labelKey);
    btn.textContent = { live2d: "Live2D", standing: t("modeStanding"), room: localize("荒原", "Room"), fight: localize("战斗", "Battle") }[m.id];
    btn.setAttribute("aria-pressed", String(m.id === state.mode));
    btn.addEventListener("click", () => {
      state.mode = m.id;
      renderModeTabs();
      loadSelectedMode();
    });
    els.modeTabs.appendChild(btn);
  }
}

function renderDownloads() {
  const skin = currentSkin();
  const arts = skin?.artifacts || [];
  els.downloadList.textContent = "";

  if (!arts.length) {
    const empty = document.createElement("div");
    empty.className = "empty-box";
    empty.style.padding = "20px";
    empty.textContent = t("noDownloads");
    els.downloadList.appendChild(empty);
    return;
  }

  for (const a of arts) {
    const meta = formatMetaFor(a.formatId);
    const card = document.createElement("div");
    card.className = "dl-card";

    const head = document.createElement("div");
    head.className = "dl-card-head";
    head.innerHTML = `<div><div class="dl-title">${meta.title}</div><div class="dl-targets">${meta.targets}</div></div>`;

    const metaRow = document.createElement("div");
    metaRow.className = "dl-meta";
    const file = document.createElement("span"), size = document.createElement("span");
    file.textContent = a.filename;
    file.title = a.releaseTag;
    size.textContent = formatBytes(a.bytes);
    metaRow.append(file,size);

    const actions = document.createElement("div");
    actions.className = "dl-actions";

    const dlLink = document.createElement("a");
    dlLink.className = "btn btn-primary";
    dlLink.href = a.downloadUrl;
    dlLink.target = "_blank";
    dlLink.rel = "noreferrer";
    dlLink.textContent = `${t("downloadBtn")} (${formatBytes(a.bytes)})`;

    const shaBtn = document.createElement("button");
    shaBtn.type = "button";
    shaBtn.className = "btn";
    shaBtn.style.flex = "0 0 auto";
    shaBtn.textContent = "SHA256";
    shaBtn.title = a.sha256;
    shaBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(a.sha256);
        showToast(t("copied"));
      } catch {
        showToast(a.sha256.slice(0, 16));
      }
    });

    actions.append(dlLink, shaBtn);
    card.append(head, metaRow, actions);
    els.downloadList.appendChild(card);
  }
}

function renderTechInfo() {
  const skin = currentSkin();
  const qa = skin?.qa || {};
  const cells = [
    ["Skin ID", skin.skinId],
    ["QA Grade", qa.grade || "—"],
    ["Standing Type", qa.standingType || "none"],
    ["Spine Version", (qa.spineVersions || []).join(", ") || "N/A"],
    ["Auto Fixes", (qa.fixesApplied || []).join(", ") || "Clean source"],
    ["API Endpoint", `registry/v1/characters/${state.char.charId}.json`],
  ];
  els.techGrid.textContent = "";
  for (const [k, v] of cells) {
    const div = document.createElement("div");
    div.className = "tech-cell";
    div.innerHTML = `<span>${k}</span><strong>${v}</strong>`;
    els.techGrid.appendChild(div);
  }
}

function renderSkinDetails() {
  const skin = currentSkin();
  if (els.skinLore) {
    const desc = (getLang()==="en" && translation(state.char.charId).garments?.[skin?.skinId] || skin?.skinDescription || "").trim();
    if (desc) {
      els.skinLore.textContent = `“${desc}”`;
      els.skinLore.style.display = "";
    } else {
      els.skinLore.style.display = "none";
    }
  }
  renderModeTabs();
  renderDownloads();
  renderTechInfo();
  refreshVoices();
}

function renderMotionControls(ctrl) {
  state.currentControls = ctrl;
  resetPortrait();
  if (voice.playing) state.stage.followVoice(voice.playing, ctrl);
  scheduleIdleVoice();
  els.motionChips.textContent = "";
  for (const m of ctrl.motions || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `motion-chip${m.label === ctrl.activeMotion ? " active" : ""}`;
    btn.textContent = m.label;
    btn.addEventListener("click", () => {
      for (const b of els.motionChips.querySelectorAll(".motion-chip")) {
        b.classList.remove("active");
      }
      btn.classList.add("active");
      ctrl.playMotion(m);
    });
    els.motionChips.appendChild(btn);
  }

  if (ctrl.expressions?.length) {
    els.exprWrap.style.display = "";
    els.exprChips.textContent = "";
    for (const exp of ctrl.expressions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "motion-chip";
      btn.textContent = exp.name;
      btn.addEventListener("click", () => {
        for (const b of els.exprChips.querySelectorAll(".motion-chip")) {
          b.classList.remove("active");
        }
        btn.classList.add("active");
        ctrl.playExpression(exp);
      });
      els.exprChips.appendChild(btn);
    }
  } else {
    els.exprWrap.style.display = "none";
  }
}

async function loadSelectedMode() {
  if (!isEmbed) audioHub.stopVoice();
  state.currentControls = null;
  const skin = currentSkin();
  const modes = availableModes(skin);
  const chosen = modes.find((m) => m.id === state.mode) || modes[0];
  els.motionChips.textContent = "";
  els.exprWrap.style.display = "none";

  if (!chosen) {
    state.stage.destroyCurrent();
    state.stage.setOverlay(t("noPreview"));
    return;
  }

  const rawBase = state.indexData?.upstreamRawBase || "";
  const cdnBase = state.indexData?.upstreamCdnBase || "";
  try {
    if (chosen.id === "live2d") {
      await state.stage.loadLive2D(chosen.info, rawBase, cdnBase);
    } else {
      await state.stage.loadSpine(chosen.info, rawBase, chosen.id === "standing", cdnBase);
    }
  } catch (err) {
    state.stage.setOverlay(`Preview failed: ${err.message}`);
  }
}

function setBg(bg) {
  els.viewport.classList.remove("bg-checker", "bg-dark", "bg-light", "bg-green");
  els.viewport.classList.add(`bg-${bg}`);
  for (const b of els.bgButtons) {
    b.classList.toggle("active", b.dataset.bg === bg);
    b.setAttribute("aria-pressed", String(b.dataset.bg === bg));
  }
}

function resetPortrait() {
  const stage = state.stage;
  if ((isEmbed && !isPet) || stage.mode !== "live2d") return stage.resetView();
  stage.fitPortrait(isPet);
}

function bindStageTools() {
  setBg("dark");
  if (!isEmbed || isPet) {
    let lastSize = "";
    new ResizeObserver(() => {
      const size = [els.viewport.clientWidth,els.viewport.clientHeight].join("x");
      if (state.stage.live2dModel && size !== lastSize) resetPortrait();
      lastSize = size;
    }).observe(els.viewport);
  }
  for (const b of els.bgButtons) {
    b.addEventListener("click", () => setBg(b.dataset.bg));
    b.title = b.textContent;
  }
  for (const [id, factor] of [["zoomOut",.8],["zoomIn",1.25]]) {
    const button = document.getElementById(id);
    button.title = factor>1 ? localize("放大","Zoom in") : localize("缩小","Zoom out");
    button.setAttribute("aria-label",button.title);
    button.addEventListener("click",()=>state.stage.zoomBy(factor));
  }
  document.getElementById("openPet").onclick=()=>{
    const url = new URL("character.html",location.href);
    url.search = new URLSearchParams({id:state.char.charId,skin:currentSkin().skinId,mode:state.mode,companion:"1"});
    window.open(url,"_blank","popup,noopener,width=450,height=610");
  };
  els.resetBtn.addEventListener("click", resetPortrait);
  els.snapBtn.addEventListener("click", () => {
    const skin = currentSkin();
    const ok = state.stage.snapshotPng(`9Pets-${state.char.slug}-${skin?.skinId || "snap"}.png`);
    if (!ok) showToast("Snapshot unavailable");
  });
  els.obsBtn.addEventListener("click", async () => {
    const skin = currentSkin();
    const url = new URL(window.location.href);
    url.searchParams.set("embed", "1");
    if (skin) url.searchParams.set("skin", skin.skinId);
    if (state.mode) url.searchParams.set("mode", state.mode);
    try {
      await navigator.clipboard.writeText(url.toString());
      showToast(t("copied"));
    } catch {
      showToast(url.toString());
    }
  });
}

async function resolveCharacterId(indexData) {
  const q = (params.get("id") || params.get("pet") || params.get("slug") || "").trim().toLowerCase();
  if (!q) return indexData.characters?.[0]?.charId || null;
  const list = indexData.characters || [];
  const hit = list.find(
    (c) =>
      c.charId.toLowerCase() === q ||
      c.slug.toLowerCase() === q ||
      c.nameEn.toLowerCase() === q ||
      c.nameZh.toLowerCase() === q
  ) || list.find(c => q.includes(c.slug.toLowerCase()));
  return hit ? hit.charId : null;
}

async function init() {
  if (isEmbed) {
    document.body.classList.add("embed-mode");
    if (isPet) document.body.classList.add("pet-mode");
  }
  applyStaticI18n();
  bindLangToggle(() => {
    if (!state.char) return;
    if (state.char.profileOnly) {
      renderHeader();
      renderProfile(state.char, state.bio);
      state.updateDialogue?.();
      return;
    }
    for (const b of els.bgButtons) b.title = b.textContent;
    renderVoiceLabels();
    renderHeader();
    if (state.char.intro && !isEmbed) renderProfile(state.char, state.bio);
    renderSkins();
    renderSkinDetails();
  });

  try {
    const idxRes = await fetch("registry/v1/index.json");
    if (!idxRes.ok) throw new Error(`HTTP ${idxRes.status}`);
    state.indexData = await idxRes.json();
    if (!isEmbed) await readingReady;

    const charId = await resolveCharacterId(state.indexData);
    if (!charId) throw new Error("Character not found in registry.");

    const charRes = await fetch(`registry/v1/characters/${encodeURIComponent(charId)}.json`);
    if (!charRes.ok) throw new Error(`HTTP ${charRes.status}`);
    const payload = await charRes.json();
    state.char = payload.character;

    if (state.char.profileOnly) {
      const container = document.querySelector(".portrait");
      const file = state.char.profileModel;
      if (!file) document.body.classList.remove("embed-mode");
      container.classList.add("profile-only");
      renderHeader();
      state.bio = (await birthdayCatalog())[charId];
      renderProfile(state.char, state.bio);
      if (file) {
        container.classList.add("has-story-model");
        els.modeTabs.textContent = "Live2D";
        state.stage = new ModelStage(els.viewport, els.overlay, {
          loadingText: t("loadingModel"), onReady: renderMotionControls,
        });
        bindStageTools();
        // Portrait and dialogue can load and play independently on a slow connection.
        await Promise.all([
          state.stage.loadProfileLive2D(file),
          !isEmbed && mountProfileDialogue(state).then(update => { state.updateDialogue = update; }),
        ]);
      }
      return;
    }

    state.stage = new ModelStage(els.viewport, els.overlay, {
      loadingText: t("loadingModel"),
      onReady: (ctrl) => renderMotionControls(ctrl),
      onTap: () => {
        if (isPet) state.petVoice?.("petTap");
        else if (!isEmbed && !voice.touch.disabled && voice.touch.checked) triggerVoice(touchTypes);
      },
      onDragEnd: () => state.petVoice?.("petDrag"),
    });
    bindStageTools();
    bindVoiceArchive();
    if (state.char.intro && !isEmbed) {
      state.bio = (await birthdayCatalog())[charId];
      document.querySelector(".side-stack").append(document.getElementById("profileStats"));
    }

    const reqSkin = params.get("skin");
    if (reqSkin) {
      const foundIdx = state.char.skins.findIndex((s) => s.skinId === reqSkin);
      if (foundIdx >= 0) state.skinIndex = foundIdx;
    }
    const reqMode = params.get("mode");
    if (reqMode) state.mode = reqMode;

    renderHeader();
    if (state.char.intro && !isEmbed) renderProfile(state.char, state.bio);
    renderSkins();
    renderSkinDetails();
    if (isPet) {
      const {bindPet} = await import("./pet-voices.js");
      state.petVoice = bindPet(state,currentSkin());
    }
    await loadSelectedMode();
  } catch (err) {
    if (state.stage) state.stage.setOverlay(err.message);
    else els.overlay.textContent = err.message;
  }
}

init();
