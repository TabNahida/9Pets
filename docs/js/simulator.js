import {mountResonance} from "./resonance-editor.js";
import {boardFor} from "./resonance.js";
import { combatRoster, distinctSlots } from "./combat-roster.js";
import { mountAccountRoster } from "./account-roster.js";
import { scenarioRules } from "./challenge.js";
import {stageFor, stageEnemies, stages42} from "./challenge-stages.js";
import { compareTraining } from "./training.js";
import { skillIconUrl } from "./reslib.js";
// Reverse: 1999 Pre-Battle Formation Deck & Monte Carlo Theorycraft Workbench (Pure Vanilla ES Module)
// - Authentic tall Reverse: 1999 Character Cards (official 2*-6* rarity frames & Afflatus ribbons)
//   for both the 4-Unit Formation Deck and the 140-Character Selection Gallery Modal.
// - Zero native <select> dropdowns; seamless config sync to the dedicated full-screen `battle.html`.

import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import { audioHub } from "./audio-hub.js";
import {
  buildMemberCombatant,
  levelCap,
  getAfflatusRelation,
  optimizeBestSquadAsync,
  runMonteCarloAsync,
} from "./sim-engine.js";

export const BATTLE_CONFIG_KEY = "ninepets-battle-config-v1";
const UPSTREAM_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master";

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
};

const AFF_RIBBON_SRC = {
  Mineral: "assets/fight/ribbon-mineral.webp",
  Star: "assets/fight/ribbon-star.webp",
  Plant: "assets/fight/ribbon-plant.webp",
  Beast: "assets/fight/ribbon-beast.webp",
  Spirit: "assets/fight/ribbon-spirit.webp",
  Intellect: "assets/fight/ribbon-intellect.webp",
};

const DMG_ICON_SRC = {
  reality: "assets/icons/dmg-reality.webp",
  mental: "assets/icons/dmg-mental.webp",
};

const AFF_LABEL_KEY = {
  Mineral: "affMineral",
  Star: "affStar",
  Plant: "affPlant",
  Beast: "affBeast",
  Spirit: "affSpirit",
  Intellect: "affIntellect",
};

const state = {
  characters: [],
  imported: new Map(),
  scenario: {mode: "standard"},
  encounters: new Map(),
  revision: 0,
  charById: new Map(),
  psychubes: [],
  psychById: new Map(),
  enemies: [],
  enemyById: new Map(),
  presets: [],
  activePresetId: null,

  squadSize: 4,
  focusedSlotIdx: 0,
  slots: [],
  enemySlots: [],
  enemyOverrides: {},

  activeTab: "squad",
  sceneKey: "nightwoods",
  cardSkin: "classic",

  iterations: 1000,
  turns: 12,
  policy: "smart",
  seed: 1999,
  stopOnKill: false,
  enemyAttacks: true,

  lastResult: null,
  baseline: null,
  isRunning: false,

  lockedOptIds: new Set(),
  optGoal: "balanced",
  optAff: "all",
  optTier: 0,
  isOptimizing: false,

  pickerKind: null,
  pickerTargetSlot: 0,
  pickerPreviewCharId: null,
  pickerSearch: "",
  pickerAff: "all",
  pickerTier: "all",
  pickerRarity: "all",
};

const els = {
  launchBattleBtn: document.getElementById("launchBattleBtn"),
  launchReplayBtn: document.getElementById("launchReplayBtn"),
  replayFromLogBtn: document.getElementById("replayFromLogBtn"),
  presetStrip: document.getElementById("presetStrip"),
  sceneSegGroup: document.getElementById("sceneSegGroup"),

  wsTabs: [...document.querySelectorAll("[data-wstab]")],
  tabSquadBadge: document.getElementById("tabSquadBadge"),
  tabMeanBadge: document.getElementById("tabMeanBadge"),
  quickRunSimBtn: document.getElementById("quickRunSimBtn"),

  squadSize3Btn: document.getElementById("squadSize3Btn"),
  squadSize4Btn: document.getElementById("squadSize4Btn"),
  formationBench: document.getElementById("formationBench"),
  focusedInspector: document.getElementById("focusedInspector"),
  enemyBench: document.getElementById("enemyBench"),
  enemyAffSegGroup: document.getElementById("enemyAffSegGroup"),
  enemyAttacksCheck: document.getElementById("enemyAttacksCheck"),
  enemyHpInput: document.getElementById("enemyHpInput"),
  enemyAtkInput: document.getElementById("enemyAtkInput"),
  enemyDefInput: document.getElementById("enemyDefInput"),
  enemyMdefInput: document.getElementById("enemyMdefInput"),
  enemyCritDefInput: document.getElementById("enemyCritDefInput"),
  enemyDmgRedInput: document.getElementById("enemyDmgRedInput"),

  iterSegGroup: document.getElementById("iterSegGroup"),
  policySegGroup: document.getElementById("policySegGroup"),
  turnsInput: document.getElementById("turnsInput"),
  seedInput: document.getElementById("seedInput"),
  stopOnKillCheck: document.getElementById("stopOnKillCheck"),
  runSimBtn: document.getElementById("runSimBtn"),
  pinBaselineBtn: document.getElementById("pinBaselineBtn"),
  simProgressTrack: document.getElementById("simProgressTrack"),
  simProgressFill: document.getElementById("simProgressFill"),

  kpiMean: document.getElementById("kpiMean"),
  kpiMeanSub: document.getElementById("kpiMeanSub"),
  kpiDpt: document.getElementById("kpiDpt"),
  kpiDptSub: document.getElementById("kpiDptSub"),
  kpiRange: document.getElementById("kpiRange"),
  kpiRangeSub: document.getElementById("kpiRangeSub"),
  kpiClear: document.getElementById("kpiClear"),
  kpiClearSub: document.getElementById("kpiClearSub"),

  histCanvas: document.getElementById("histCanvas"),
  turnCanvas: document.getElementById("turnCanvas"),
  breakdownList: document.getElementById("breakdownList"),
  battleLog: document.getElementById("battleLog"),

  optLockStrip: document.getElementById("optLockStrip"),
  optGoalSeg: document.getElementById("optGoalSeg"),
  optAffSeg: document.getElementById("optAffSeg"),
  optTierSeg: document.getElementById("optTierSeg"),
  optRequireSustain: document.getElementById("optRequireSustain"),
  runOptBtn: document.getElementById("runOptBtn"),
  optProgressTrack: document.getElementById("optProgressTrack"),
  optProgressFill: document.getElementById("optProgressFill"),
  optResults: document.getElementById("optResults"),

  pickerModal: document.getElementById("pickerModal"),
  pickerDialog: document.getElementById("pickerDialog"),
  pickerTitle: document.getElementById("pickerTitle"),
  pickerCloseBtn: document.getElementById("pickerCloseBtn"),
  pickerCharPreview: document.getElementById("pickerCharPreview"),
  pickerFilters: document.getElementById("pickerFilters"),
  pickerGrid: document.getElementById("pickerGrid"),
  pickerFooterActions: document.getElementById("pickerFooterActions"),
  pickerCancelBtn: document.getElementById("pickerCancelBtn"),
  pickerConfirmBtn: document.getElementById("pickerConfirmBtn"),
};

function affIconHtml(afflatus, size = 14) {
  if (!afflatus || afflatus === "Neutral") return "";
  if (AFF_ICON_SRC[afflatus]) {
    return `<img class="aff-icon" src="${AFF_ICON_SRC[afflatus]}" alt="" width="${size}" height="${size}">`;
  }
  if (afflatus.includes("&")) {
    return afflatus
      .split("&")
      .map((s) => {
        const k = s.trim();
        const norm = k.charAt(0).toUpperCase() + k.slice(1).toLowerCase();
        return AFF_ICON_SRC[norm]
          ? `<img class="aff-icon" src="${AFF_ICON_SRC[norm]}" alt="" width="${size}" height="${size}">`
          : "";
      })
      .join("");
  }
  return "";
}

function primaryAffRibbon(afflatus) {
  if (!afflatus) return "";
  if (AFF_RIBBON_SRC[afflatus]) return AFF_RIBBON_SRC[afflatus];
  if (afflatus.includes("&")) {
    const first = afflatus.split("&")[0].trim();
    const norm = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
    return AFF_RIBBON_SRC[norm] || "";
  }
  return "";
}

function rarityNum(r) {
  return Math.max(2, Math.min(6, Number(r) || 5));
}

function fmtNum(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString() : "-";
}
function fmtCompact(n) {
  if (!Number.isFinite(n)) return "-";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString();
}
function charCardArtUrl(ch, skinId = "") {
  // Official Reverse: 1999 dedicated vertical selection card cutout (`singlebg/headicon_middle/`)
  const defaultSkin = ch.skins?.[0]?.skinId || "";
  if (!skinId || skinId === defaultSkin) {
    return `assets/cards/char-${ch.id}.webp`;
  }
  return `${UPSTREAM_CDN_BASE}/singlebg/headicon_middle/${skinId}.png`;
}
function equipIconUrl(iconFile) {
  if (!iconFile) return "assets/fight/card-empty.webp";
  const stem = iconFile.replace(/\.[^.]+$/, "");
  return `assets/psychubes/${stem}.webp`;
}
function monsterIconUrl(iconFile) {
  return iconFile ? `${UPSTREAM_CDN_BASE}/singlebg/headicon_monster/${iconFile}` : "";
}
function charDisplayName(ch) {
  return getLang() === "zh" ? ch.nameZh || ch.nameEn : ch.nameEn || ch.nameZh;
}
function enemyDisplayName(en) {
  return getLang() === "zh" ? en.nameZh || en.nameEn : en.nameEn || en.nameZh;
}
function psychDisplayName(p) {
  return getLang() === "zh" ? p.nameZh || p.nameEn : p.nameEn || p.nameZh;
}

function pickDefaultPsychubeId(ch) {
  for (const rid of ch.recPsychubes || []) {
    if (state.psychById.has(rid)) return rid;
  }
  const sig = state.psychubes.find((p) => (p.sigChars || []).includes(ch.id));
  return sig ? sig.id : state.psychubes[0]?.id || null;
}

function makeDefaultSlot(charId, extra = {}) {
  const ch = state.charById.get(charId) || state.characters[0];
  extra = {...extra, ...state.imported.get(ch.id)};
  const insight = extra.insight ?? ch.stats?.insight ?? 3;
  return {
    charId: ch.id,
    skinId: ch.skins?.[0]?.skinId || "",
    insight,
    level: extra.level ?? levelCap(insight),
    psychubeId: extra.psychubeId ?? pickDefaultPsychubeId(ch),
    psychubeAmp: extra.psychubeAmp ?? 1,
    resonance: boardFor(ch.id,extra.resonance ?? (state.imported.size ? Math.min(insight * 5, 10) : 10)).level,
    portray: extra.portray ?? 0,
    euphoriaLevel: extra.euphoriaLevel ?? 0,
    overrides: { flatAtk: 0, critRate: 0, multScale: 1.0 },
  };
}

function fillBench() {
  const taken = new Set(state.slots.map(s => s.charId));
  for (const ch of state.characters) {
    if (state.slots.length >= 4) break;
    if (!taken.has(ch.id)) state.slots.push(makeDefaultSlot(ch.id));
  }
}

const byId = id => document.getElementById(id);
const local = (zh,en) => getLang() === "zh" ? zh : en;

function onRosterChange(slots) {
  state.imported = new Map(slots.map(s => [s.charId, s]));
  state.characters = slots.length ? slots.map(s => state.charById.get(s.charId)) : [...state.charById.values()];
  state.revision++;
  state.lockedOptIds.clear();
  state.lastResult = null;
  byId("optResults").replaceChildren();
  closePicker();
  const blocked = state.characters.length < 3;
  for (const btn of byId("scenarioModes").querySelectorAll("button")) btn.disabled = blocked;
  for (const el of document.querySelectorAll(".workspace-tabs,.ws-pane,.prep-presets-bar")) el.hidden = blocked;
  els.launchBattleBtn.disabled = els.launchReplayBtn.disabled = blocked;
  els.squadSize4Btn.disabled = state.characters.length < 4;
  renderScope();
  byId("scenarioRules").hidden = blocked;
  if (blocked) return;
  renderScenario();
  if (slots.length) {
    state.slots = state.slots.filter(s => state.imported.has(s.charId)).map(s => makeDefaultSlot(s.charId));
    state.squadSize = Math.min(state.squadSize, slots.length);
  }
  fillBench();
  state.focusedSlotIdx = 0;
  saveBattleConfig();
  renderPresets();
  renderFormationBench();
  renderFocusedInspector();
  renderOptimizerLocks();
  runSimulation();
}

function renderScope() {
  const count = state.characters.length;
  byId("rosterWarning").textContent = count < 3
    ? local("模拟至少需要 3 名角色。请补充导入名单或取消仅用已导入角色。",
      "At least 3 characters required. Import more or turn off Imported only.") : "";
  byId("optPoolCount").textContent = local(count + " 角色", count + " units");
  byId("optTierControl").hidden = !!state.imported.size;
  byId("insightFilter").hidden = !state.imported.size;
  byId("optScope").textContent = state.imported.size
    ? local("按导入练度选人。缺项默认满洞悉满级、P0、推荐心相增幅 1、狂想关闭。共鸣按洞悉 0 至 3 分别预设 R0、R5、R10、R10。手动试调只用于本队试算。",
      "Use imported builds. Missing fields default to max Insight and level, P0, recommended A1 Psychube and no Euphoria. Resonance defaults to 0/5/10/10 for I0–I3. Manual changes apply to the current trial squad only.")
    : local("按统一练度筛选候选队伍，再用 150 次模拟复试前七队。", "Screen uniform builds, then retest seven finalists over 150 trials.");
}

function saveBattleConfig() {
  try {
    const payload = {
      squadSize: state.squadSize,
      slots: state.slots.slice(0, 4),
      enemySlots: state.enemySlots.slice(0, 4),
      enemyOverrides: state.enemyOverrides,
      turns: state.turns,
      scenario: state.scenario,
      encounters: Object.fromEntries(state.encounters),
      policy: state.policy,
      seed: state.seed,
      stopOnKill: state.stopOnKill,
      enemyAttacks: state.enemyAttacks,
      sceneKey: state.sceneKey,
      cardSkin: state.cardSkin,
    };
    localStorage.setItem(BATTLE_CONFIG_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota
  }
}

function tryLoadSavedConfig() {
  try {
    const raw = localStorage.getItem(BATTLE_CONFIG_KEY);
    if (!raw) return false;
    const cfg = JSON.parse(raw);
    if (!Array.isArray(cfg.slots) || cfg.slots.length < 3 || !Array.isArray(cfg.enemySlots) || !cfg.enemySlots.length) {
      return false;
    }
    const validSlots = distinctSlots(cfg.slots,state.charById);
    const validEnemies = cfg.enemySlots.filter((eid) => state.enemyById.has(eid));
    if (validSlots.length < 3 || !validEnemies.length) return false;
    state.squadSize = Math.min(4, Math.max(3, Number(cfg.squadSize) || validSlots.length));
    state.slots = validSlots;
    state.activePresetId = state.presets.find(p=>p.memberIds.length===state.squadSize &&
      p.memberIds.every((id,i)=>id===validSlots[i]?.charId))?.id ?? null;
    fillBench();
    state.enemySlots = validEnemies.slice(0, 4);
    state.enemyOverrides = cfg.enemyOverrides || {};
    state.turns = Math.trunc(Math.max(3, Math.min(30, Number(cfg.turns) || 12)));
    state.scenario = normalizeScenario(cfg.scenario);
    for (const mode of ["standard","bulletin","flashback"]) {
      const encounter = cfg.encounters?.[mode];
      if (!Array.isArray(encounter?.enemySlots) || !encounter.enemySlots.length ||
          !encounter.enemySlots.every(id => state.enemyById.has(id))) continue;
      state.encounters.set(mode, {
        enemySlots: encounter.enemySlots.slice(0,4),
        enemyOverrides: encounter.enemyOverrides || {},
        scenario: normalizeScenario({...encounter.scenario, mode}),
        turns: Math.trunc(Math.max(3, Math.min(30, Number(encounter.turns) || 12))),
      });
    }
    state.policy = cfg.policy || "smart";
    state.seed = Number(cfg.seed) || 1999;
    state.stopOnKill = Boolean(cfg.stopOnKill);
    state.enemyAttacks = cfg.enemyAttacks !== false;
    state.sceneKey = cfg.sceneKey || "nightwoods";
    state.cardSkin = cfg.cardSkin || "classic";
    return true;
  } catch {
    return false;
  }
}

function launchDedicatedBattle(mode = "play") {
  saveBattleConfig();
  const suffix = mode === "replay" ? "?mode=replay" : "";
  window.location.href = `battle.html${suffix}`;
}

function getEffectiveEnemies() {
  const wave = state.enemySlots.map((eid, idx) => {
    const base = state.enemyById.get(eid) || state.enemies[0];
    if (idx !== 0) return { ...base, count: 1, stats: { ...base.stats } };
    const ov = state.enemyOverrides;
    const critDef = Math.max(0, Number(ov.critDef ?? base.stats.critDef));
    return {
      ...base,
      count: 1,
      afflatus: ov.afflatus ?? base.afflatus,
      stats: {
        ...base.stats,
        hp: Math.max(10000, Number(ov.hp ?? base.stats.hp) || base.stats.hp),
        atk: Math.max(100, Number(ov.atk ?? base.stats.atk) || base.stats.atk),
        def: Math.max(0, Number(ov.def ?? base.stats.def)),
        mdef: Math.max(0, Number(ov.mdef ?? base.stats.mdef)),
        critDef,
        critDmgDef: critDef * 0.5,
        dmgRed: Number(ov.dmgRed ?? base.stats.dmgRed),
      },
    };
  });
  return stageEnemies(wave, stageFor(state.scenario));
}

function getActiveCombatants() {
  return state.slots.slice(0, state.squadSize).map((slot) => {
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    return buildMemberCombatant(slot, ch, psy);
  });
}

function setActiveTab(tab) {
  state.activeTab = tab;
  for (const btn of els.wsTabs) {
    btn.classList.toggle("active", btn.dataset.wstab === tab);
  }
  for (const key of ["squad", "analytics", "optimizer", "training"]) {
    const pane = document.getElementById(`pane-${key}`);
    if (pane) pane.classList.toggle("active", key === tab);
  }
  if (tab === "training") runTraining();
  if (tab === "analytics" && state.lastResult) {
    requestAnimationFrame(() => {
      if (!state.lastResult) return;
      drawHistogram(state.lastResult);
      drawTurnCurve(state.lastResult);
    });
  }
}

/* =====================================================================
   Presets, Official Tall 4-Card Formation Bench & Zero-Select Inspector
   ===================================================================== */

function renderPresets() {
  const lang = getLang();
  const selected=state.presets.find(p=>p.id===state.activePresetId);
  document.getElementById("presetNote").textContent = selected
    ? (lang==="zh" ? selected.descZh : selected.descEn)
    : (lang==="zh" ? "自定义阵容" : "Custom squad");
  const label = els.presetStrip.querySelector(".preset-label");
  els.presetStrip.textContent = "";
  if (label) els.presetStrip.appendChild(label);

  for (const preset of state.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.disabled = !!state.imported.size && preset.memberIds.some(id => !state.imported.has(id));
    btn.className = `preset-btn${state.activePresetId === preset.id ? " active" : ""}`;
    btn.textContent = lang === "zh" ? preset.nameZh : preset.nameEn;
    btn.title = lang === "zh" ? preset.descZh : preset.descEn;
    btn.addEventListener("click", () => applyPreset(preset.id));
    els.presetStrip.appendChild(btn);
  }
}

function applyPreset(presetId) {
  const preset = state.presets.find((p) => p.id === presetId);
  if (!preset) return;
  state.activePresetId = preset.id;
  state.squadSize = Math.min(4, Math.max(3, preset.memberIds.length));
  state.focusedSlotIdx = 0;
  state.slots = preset.memberIds.map(cid => makeDefaultSlot(cid,{euphoriaLevel:preset.euphoria?.[cid]}));
  fillBench();

  const firstE = state.enemyById.get(preset.enemyIds?.[0]) || state.enemies[0];
  const cnt = Math.min(4, Math.max(1, firstE?.count || 1));
  if (state.scenario.mode === "standard") {
    state.enemySlots = Array.from({ length: cnt }, () => firstE.id);
    state.enemyOverrides = {};
  }
  state.lockedOptIds.clear();

  saveBattleConfig();
  renderPresets();
  renderFormationBench();
  renderFocusedInspector();
  renderEnemyBench();
  renderOptimizerLocks();
  runSimulation();
}

function renderFormationBench() {
  const selected = state.presets.find(p=>p.id===state.activePresetId);
  if (selected && (selected.memberIds.length!==state.squadSize ||
      selected.memberIds.some((id,i)=>id!==state.slots[i]?.charId))) {
    state.activePresetId=null;
    renderPresets();
  }
  const primaryEnemy = getEffectiveEnemies()[0];
  els.squadSize3Btn.classList.toggle("active", state.squadSize === 3);
  els.squadSize4Btn.classList.toggle("active", state.squadSize === 4);
  els.tabSquadBadge.textContent = `${state.squadSize} VS ${state.enemySlots.length}`;
  if (state.focusedSlotIdx >= state.squadSize) state.focusedSlotIdx = 0;

  els.formationBench.textContent = "";
  els.formationBench.style.gridTemplateColumns =
    state.squadSize === 3 ? "repeat(3, minmax(0, 1fr))" : "";

  for (let i = 0; i < state.squadSize; i++) {
    const slot = state.slots[i];
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    slot.resonance=boardFor(ch.id,slot.resonance).level;
    const affRel = getAfflatusRelation(ch.afflatus, primaryEnemy.afflatus, primaryEnemy.weaknesses);
    const ribbon = primaryAffRibbon(ch.afflatus);
    const rar = rarityNum(ch.rarity);
    const cardArt = charCardArtUrl(ch, slot.skinId);
    const lvNum = slot.level ?? levelCap(slot.insight);
    const insIcon = slot.insight > 0 ? `<img class="r1999-card-ins" src="assets/fight/insight-${slot.insight}.webp" alt="I${slot.insight}">` : "";

    const card = document.createElement("div");
    card.className = `r1999-official-card form-wave-card wave-${i % 2} rar-${rar}${i === state.focusedSlotIdx ? " selected" : ""}`;
    const advLabel =
      affRel.state === "strong"
        ? `<div class="r1999-adv-strip strong">${getLang() === "zh" ? "克制 +30%" : "Stronger +30%"}</div>`
        : affRel.state === "weak"
          ? `<div class="r1999-adv-strip weak">${getLang() === "zh" ? "弱势 -30%" : "Weaker -30%"}</div>`
          : "";

    card.innerHTML = `
      <div class="r1999-card-art-stage">
        <img class="r1999-card-cutout" src="${cardArt}" alt="${charDisplayName(ch)}" onerror="this.src='assets/cards/char-${ch.id}.webp'">
      </div>
      <div class="r1999-card-fade"></div>
      ${ribbon ? `<img class="r1999-card-ribbon" src="${ribbon}" alt="">` : ""}
      <div class="r1999-card-top-right">
        <button class="form-swap-btn js-swap-char" type="button">${t("simPickChar")}</button>
      </div>
      <div class="r1999-card-meta-stack">
        ${insIcon}
        <div class="r1999-card-lv"><small>LV.</small><span>${lvNum}</span></div>
        <div class="r1999-card-stars">${"✦".repeat(ch.rarity)}</div>
        <div class="r1999-card-name">${charDisplayName(ch)}</div>
        <div class="r1999-card-en">${ch.nameEn || ""}</div>
        <div class="r1999-card-psy-slot">
          <img src="${equipIconUrl(psy?.icon)}" alt="" title="${psy ? psychDisplayName(psy) : ""}" onerror="this.src='assets/fight/card-empty.webp'">
          <span>P${slot.portray} · R${slot.resonance}${slot.euphoriaLevel > 0 ? ` · ${getLang()==='zh'?'狂':'E'}${slot.euphoriaLevel}` : ""}</span>
        </div>
        ${advLabel}
      </div>
      <div class="r1999-rar-bar rar-bar-${rar}"></div>
    `;

    card.tabIndex=0;
    card.addEventListener("keydown", e=>{
      if (e.target===card && ["Enter"," "].includes(e.key)) { e.preventDefault();card.click(); }
    });
    card.addEventListener("click", (e) => {
      if (e.target.closest(".js-swap-char")) {
        openPicker("char", i);
        return;
      }
      state.focusedSlotIdx = i;
      renderFormationBench();
      renderFocusedInspector();
    });
    els.formationBench.appendChild(card);
  }
}

function renderFocusedInspector() {
  const i = state.focusedSlotIdx;
  const slot = state.slots[i];
  if (!slot) return;
  const lang = getLang();
  const ch = state.charById.get(slot.charId) || state.characters[0];
  const psy = state.psychById.get(Number(slot.psychubeId)) || null;
  slot.resonance=boardFor(ch.id,slot.resonance).level;
  const combatant = buildMemberCombatant(slot, ch, psy);
  const maxIns = ch.stats?.insight ?? 3;
  const effAtk = Math.round(combatant.baseAtk * (1 + combatant.staticAtkPct));

  const skinsHtml = (ch.skins || [])
    .map((sk) => {
      const sname = lang === "zh" ? sk.nameZh || sk.skinId : sk.nameEn || sk.nameZh || sk.skinId;
      return `
        <button type="button" class="skin-thumb-btn${slot.skinId === sk.skinId ? " active" : ""}" data-skin="${sk.skinId}">
          <img src="${sk.thumb || ch.thumb}" alt="" loading="lazy">
          <span>${sname}</span>
        </button>`;
    })
    .join("");

  const insightHtml = Array.from({ length: maxIns + 1 }, (_, lv) => {
    const ic = lv > 0 ? `<img class="insight-icon-sm" src="assets/fight/insight-${lv}.webp" alt="">` : "";
    return `<button type="button" class="seg-btn${slot.insight === lv ? " active" : ""}" data-ins="${lv}">${ic}<span>I${lv}</span></button>`;
  }).join("");

  const portrayNodesHtml = [0, 1, 2, 3, 4, 5]
    .map((lv) => {
      const cls =
        lv === slot.portray
          ? "portray-node current"
          : lv > 0 && lv <= slot.portray
            ? "portray-node lit"
            : "portray-node";
      return `<button type="button" class="${cls}" data-port="${lv}">${lv > 0 ? "◆" : ""}P${lv}</button>`;
    })
    .join("");
  const activePortrayObj = (ch.portrays || []).find((p) => p.level === slot.portray);

  const euphHtml = ch.euphoria
    ? `<div>
         <div class="inspector-label"><span>${t("simEuphoria")}</span></div>
         <div class="seg-group">
           ${[0, 1, 2, 3, 4].map((lv) => `<button type="button" class="seg-btn${slot.euphoriaLevel === lv ? " active" : ""}" data-euph="${lv}">${lv === 0 ? t("simEuphOff") : `Lv.${lv}`}</button>`).join("")}
         </div>
       </div>`
    : "";

  const skillsHtml = [combatant.skills.s1, combatant.skills.s2, combatant.skills.ult]
    .filter(Boolean)
    .map((sk) => {
      const iconSrc = skillIconUrl(sk.icon);
      const multStr = sk.ranks
        .map((r) => {
          const bits = [];
          if (r.mult > 0) bits.push(`${Math.round(r.mult * 100)}%`);
          if (r.genesisAtk > 0) bits.push(`+${Math.round(r.genesisAtk * 100)}%本源`);
          return bits.join("") || (sk.kind === "heal" ? "治疗" : "增益");
        })
        .join(" / ");
      return `
        <div class="inspector-skill-tile">
          <div class="inspector-skill-head">
            ${iconSrc ? `<img src="${iconSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:700;color:var(--text);">${sk.nameZh}</div>
              <div style="font-family:var(--font-mono);font-size:10px;color:var(--accent);">${sk.slot === "ult" ? "ULT" : sk.slot.toUpperCase()} · ${multStr}</div>
            </div>
          </div>
          ${sk.descArt ? `<div class="skill-art-quote">“${sk.descArt}”</div>` : ""}
          <div class="skill-mini-desc">${sk.ranks[0]?.descZh || ""}</div>
        </div>`;
    })
    .join("");

  els.focusedInspector.innerHTML = `
    <div class="inspector-block">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;">
          ${affIconHtml(ch.afflatus, 18)}
          <img class="dmg-icon" src="${DMG_ICON_SRC[ch.dmgType]}" alt="" width="16" height="16">
          <strong style="font-family:var(--font-serif);font-size:18px;color:var(--text);">${charDisplayName(ch)}</strong>
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent);">SLOT ${i + 1}</span>
        </div>
        <button class="btn active js-insp-swap" type="button">${t("simPickChar")} (${state.characters.length})</button>
      </div>

      <div>
        <div class="inspector-label"><span>${t("simSkin")} (${(ch.skins || []).length})</span></div>
        <div class="skin-carousel">${skinsHtml}</div>
      </div>

      <div>
        <div class="inspector-label">
          <span>${t("simPsychube")} (${state.psychubes.length})</span>
          <div class="seg-group">
            ${[1, 2, 3, 4, 5].map((lv) => `<button type="button" class="seg-btn${slot.psychubeAmp === lv ? " active" : ""}" data-amp="${lv}">${t("simAmp")}${lv}</button>`).join("")}
          </div>
        </div>
        <div class="psychube-showcase">
          <img src="${equipIconUrl(psy?.icon)}" alt="" onerror="this.src='assets/fight/card-empty.webp'">
          <div style="min-width:0;">
            <div class="psychube-showcase-name">${psy ? `${psy.rarity}★ ${psychDisplayName(psy)}` : "-"}</div>
            <div class="psychube-showcase-sub">${psy ? `ATK +${psy.stats.atk} · HP +${psy.stats.hp} · ${(psy.descZh || "").slice(0, 62)}` : ""}</div>
          </div>
          <button class="btn active js-pick-psy" type="button">${t("simPickPsychube")}</button>
        </div>
      </div>

      <div class="slot-stats-bar" style="border-top:1px solid var(--border);padding-top:9px;">
        <span>HP <strong style="color:var(--text);">${combatant.baseHp}</strong></span>
        <span>ATK <strong style="color:var(--accent);">${effAtk}</strong></span>
        <span>CR <strong style="color:var(--text);">${(combatant.staticCritRate * 100).toFixed(1)}%</strong></span>
        <span>CD <strong style="color:var(--text);">${(combatant.staticCritDmg * 100).toFixed(1)}%</strong></span>
        <span>DMG+ <strong style="color:var(--text);">${(combatant.staticDmgBonus * 100).toFixed(0)}%</strong></span>
      </div>
    </div>

    <div class="inspector-block">
      <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;">
        <div>
          <div class="inspector-label"><span>${t("simInsight")}</span></div>
          <div class="seg-group">${insightHtml}</div>
        </div>
        <div>
          <label class="inspector-label" for="levelInput">${local("等级（插值估算）","Level (estimated)")}</label>
          <input id="levelInput" class="sim-input" type="number" min="1" max="${levelCap(slot.insight)}" value="${combatant.level}">
        </div>
        ${euphHtml}
      </div>

      <div>
        <div class="inspector-label"><span>${t("simPortray")} (${t("simPortrayNote")})</span></div>
        <div class="portray-track">${portrayNodesHtml}</div>
        ${activePortrayObj ? `<div class="portray-desc-box"><strong>P${slot.portray}：</strong>${activePortrayObj.descZh}</div>` : ""}
      </div>

    </div>
    <section class="resonance-panel"></section>
    <details class="skill-notes">
      <summary>${t("simSkillsHeading")}</summary>
      <div class="inspector-skills-grid">${skillsHtml}</div>
    </details>
  `;

  els.focusedInspector.querySelector(".js-insp-swap").addEventListener("click", () => openPicker("char", i));
  els.focusedInspector.querySelector(".js-pick-psy").addEventListener("click", () => openPicker("psychube", i));

  const onMutate = () => {
    saveBattleConfig();
    renderFormationBench();
    renderFocusedInspector();
    runSimulation();
  };

  for (const btn of els.focusedInspector.querySelectorAll("[data-skin]")) {
    btn.addEventListener("click", () => {
      slot.skinId = btn.dataset.skin;
      saveBattleConfig();
      renderFormationBench();
      renderFocusedInspector();
    });
  }
  byId("levelInput").onchange = e => {
    slot.level = Math.max(1, Math.min(levelCap(slot.insight), Math.trunc(Number(e.target.value)) || 1));
    onMutate();
  };
  for (const btn of els.focusedInspector.querySelectorAll("[data-ins]")) {
    btn.addEventListener("click", () => {
      slot.insight = Number(btn.dataset.ins);
      slot.level = levelCap(slot.insight);
      onMutate();
    });
  }
  for (const btn of els.focusedInspector.querySelectorAll("[data-port]")) {
    btn.addEventListener("click", () => {
      slot.portray = Number(btn.dataset.port);
      onMutate();
    });
  }
  for (const btn of els.focusedInspector.querySelectorAll("[data-amp]")) {
    btn.addEventListener("click", () => {
      slot.psychubeAmp = Number(btn.dataset.amp);
      onMutate();
    });
  }
  for (const btn of els.focusedInspector.querySelectorAll("[data-euph]")) {
    btn.addEventListener("click", () => {
      slot.euphoriaLevel = Number(btn.dataset.euph);
      onMutate();
    });
  }
  mountResonance(els.focusedInspector.querySelector(".resonance-panel"),slot,onMutate);
}

/* =====================================================================
   Enemy Formation Bench (523 Monsters)
   ===================================================================== */

function renderEnemyBench() {
  const enemies = getEffectiveEnemies();
  const fixed = Boolean(stageFor(state.scenario));
  els.enemyAffSegGroup.hidden = fixed;
  els.tabSquadBadge.textContent = `${state.squadSize} VS ${state.enemySlots.length}`;
  els.enemyBench.textContent = "";

  enemies.forEach((en, idx) => {
    const card = document.createElement("div");
    card.className = "enemy-bench-card";
    const icon = monsterIconUrl(en.headIcon);
    const skillNames = (en.skills || []).slice(0, 3).map((sk) => sk.nameZh).join(" · ");
    card.innerHTML = `
      <div class="enemy-bench-top">
        ${icon ? `<img class="enemy-bench-avatar" src="${icon}" alt="" onerror="this.style.display='none'">` : ""}
        <div style="min-width:0;flex:1;">
          <div class="enemy-bench-name">${affIconHtml(en.afflatus, 13)}<span>${enemyDisplayName(en)}</span></div>
          <div class="enemy-bench-meta">HP ${fmtCompact(en.stats.hp)} · DEF ${en.stats.def}/${en.stats.mdef}</div>
        </div>
        ${state.enemySlots.length > 1 ? `<button class="btn js-del-enemy" type="button" style="height:24px;padding:0 7px;">✕</button>` : ""}
      </div>
      ${skillNames ? `<div style="font-size:10.5px;color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${skillNames}</div>` : ""}
      <button class="btn active js-pick-enemy" type="button" style="height:26px;font-size:11.5px;">${getLang() === "zh" ? "更换怪物" : "Swap Monster"}</button>
    `;
    card.querySelector(".js-pick-enemy").hidden = fixed;
    card.querySelector(".js-pick-enemy").addEventListener("click", () => openPicker("enemy", idx));
    const delBtn = card.querySelector(".js-del-enemy");
    if (delBtn) {
      delBtn.hidden = fixed;
      delBtn.addEventListener("click", () => {
        state.enemySlots.splice(idx, 1);
        saveBattleConfig();
        renderEnemyBench();
        renderFormationBench();
        runSimulation();
      });
    }
    els.enemyBench.appendChild(card);
  });

  if (!fixed && state.enemySlots.length < 4) {
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "enemy-add-card";
    addBtn.innerHTML = `<span style="font-size:20px;color:var(--accent);">+</span><span>${t("simAddEnemy")}</span>`;
    addBtn.addEventListener("click", () => {
      state.enemySlots.push(state.enemySlots[0] || state.enemies[0].id);
      saveBattleConfig();
      renderEnemyBench();
      renderFormationBench();
      runSimulation();
    });
    els.enemyBench.appendChild(addBtn);
  }

  const p0 = enemies[0];
  if (p0) {
    for (const btn of els.enemyAffSegGroup.querySelectorAll("[data-eaff]")) {
      btn.classList.toggle("active", btn.dataset.eaff === p0.afflatus);
    }
    els.enemyHpInput.value = p0.stats.hp;
    els.enemyAtkInput.value = p0.stats.atk;
    els.enemyDefInput.value = p0.stats.def;
    els.enemyMdefInput.value = p0.stats.mdef;
    els.enemyCritDefInput.value = Math.round(p0.stats.critDef * 100);
    els.enemyDmgRedInput.value = Math.round(p0.stats.dmgRed * 100);
  }
}

/* =====================================================================
   Official Tall Character Card Picker / 523-Monster / 123-Psychube Modal
   ===================================================================== */

function openPicker(kind, slotIdx) {
  state.pickerKind = kind;
  state.pickerTargetSlot = slotIdx;
  state.pickerPreviewCharId = kind === "char" ? state.slots[slotIdx]?.charId || state.characters[0]?.id : null;
  state.pickerSearch = "";
  state.pickerAff = "all";
  state.pickerTier = "all";
  state.pickerRarity = "all";

  const lang = getLang();
  const isChar = kind === "char";
  els.pickerCharPreview.style.display = isChar ? "" : "none";
  els.pickerFooterActions.style.display = isChar ? "flex" : "none";
  els.pickerDialog.classList.toggle("picker-dialog-split", isChar);
  els.pickerCancelBtn.textContent = lang === "zh" ? "取消" : "Cancel";
  els.pickerConfirmBtn.textContent = lang === "zh" ? "确认上阵" : "Confirm";

  if (isChar) {
    els.pickerTitle.textContent =
      lang === "zh"
        ? `编队选人 · 槽位 ${slotIdx + 1}（全 ${state.characters.length} 位神秘学家）`
        : `Select Arcanist · Slot ${slotIdx + 1} (${state.characters.length} Arcanists)`;
    renderPickerCharPreview();
  } else if (kind === "enemy") {
    els.pickerTitle.textContent =
      lang === "zh"
        ? `选择敌方怪物 · 位置 ${slotIdx + 1}（全 ${state.enemies.length} 种）`
        : `Select Enemy Monster · Slot ${slotIdx + 1} (${state.enemies.length} Total)`;
  } else {
    els.pickerTitle.textContent =
      lang === "zh"
        ? `选择心相 · 槽位 ${slotIdx + 1}（全 ${state.psychubes.length} 个）`
        : `Select Psychube · Slot ${slotIdx + 1} (${state.psychubes.length} Total)`;
  }

  els.pickerGrid.classList.toggle("picker-grid-charcards", isChar);
  renderPickerFilters();
  renderPickerGrid();
  els.pickerModal.classList.add("open");
}

function confirmCharSelection(charId) {
  const cid = charId || state.pickerPreviewCharId;
  if (!cid || !state.charById.has(cid) || (state.imported.size && !state.imported.has(cid))) return;
  state.activePresetId = null;
  const previous = state.slots.findIndex(slot=>slot.charId===cid);
  if (previous>=0) {
    const dest=state.pickerTargetSlot;
    [state.slots[dest],state.slots[previous]]=[state.slots[previous],state.slots[dest]];
  } else state.slots[state.pickerTargetSlot] = makeDefaultSlot(cid);
  audioHub.cue({heroId:cid,skinId:state.slots[state.pickerTargetSlot].skinId,type:1});
  state.focusedSlotIdx = state.pickerTargetSlot;
  saveBattleConfig();
  closePicker();
  renderPresets();
  renderFormationBench();
  renderFocusedInspector();
  renderOptimizerLocks();
  runSimulation();
}

function renderPickerCharPreview() {
  const ch = state.charById.get(state.pickerPreviewCharId) || state.characters[0];
  if (!ch) return;
  const lang = getLang();
  const psy = state.psychById.get(pickDefaultPsychubeId(ch)) || null;
  const comb = buildMemberCombatant(makeDefaultSlot(ch.id), ch, psy);
  const sUlt = comb.skills.ult;
  const s1 = comb.skills.s1;
  const s2 = comb.skills.s2;

  const miniCard = (sk, isUlt) => {
    if (!sk) return "";
    const icon = skillIconUrl(sk.icon);
    const kindLbl = sk.kind === "heal" ? "治疗" : sk.kind === "buff" ? "增益" : sk.kind === "debuff" ? "减益" : "攻击";
    return `
      <div class="preview-skill-card${isUlt ? " is-ult" : ""}" title="${sk.ranks[0]?.descZh || ""}">
        ${icon ? `<img class="preview-skill-art" src="${icon}" alt="" onerror="this.style.display='none'">` : ""}
        ${isUlt ? `<img class="preview-skill-ultframe" src="assets/fight/card-ult.webp" alt="">` : ""}
        <div class="preview-skill-foot">${isUlt ? "至终仪式" : kindLbl}</div>
      </div>`;
  };

  els.pickerCharPreview.innerHTML = `
    <div class="preview-char-head">
      <div class="preview-aff-circle">${affIconHtml(ch.afflatus, 22)}</div>
      <div style="min-width:0;">
        <div class="preview-char-name">${charDisplayName(ch)}</div>
        <div class="preview-char-sub">${ch.nameEn || ""} · ${"✦".repeat(ch.rarity)} · ${ch.dmgType === "mental" ? (lang === "zh" ? "精神创伤" : "Mental") : (lang === "zh" ? "现实创伤" : "Reality")}</div>
      </div>
    </div>

    <div class="preview-stats-panel">
      <div class="preview-section-lbl">${lang === "zh" ? "基础属性 (洞悉三 · Lv.60)" : "PERSONAL STATS (I3 · LV.60)"}</div>
      <div class="preview-stat-row"><span>${lang === "zh" ? "攻击" : "ATK"}</span><strong>${ch.stats.atk}</strong></div>
      <div class="preview-stat-row"><span>${lang === "zh" ? "生命" : "HP"}</span><strong>${ch.stats.hp}</strong></div>
      <div class="preview-stat-row"><span>${lang === "zh" ? "现实防御" : "Reality DEF"}</span><strong>${ch.stats.def}</strong></div>
      <div class="preview-stat-row"><span>${lang === "zh" ? "精神防御" : "Mental DEF"}</span><strong>${ch.stats.mdef}</strong></div>
      <div class="preview-stat-row"><span>${lang === "zh" ? "暴击技巧" : "Crit Tech"}</span><strong>${ch.stats.technic || 0}</strong></div>
    </div>

    <div>
      <div class="preview-section-lbl">${lang === "zh" ? "神秘术预览" : "ARCANE SKILLS"}</div>
      <div class="preview-skills-row">
        ${miniCard(sUlt, true)}
        ${miniCard(s1, false)}
        ${miniCard(s2, false)}
      </div>
      ${sUlt?.descArt ? `<div class="skill-art-quote" style="margin-top:8px;">“${sUlt.descArt}”</div>` : ""}
    </div>

    <div class="preview-hint-tip">
      ${lang === "zh" ? "单击右侧角色卡预览，双击卡片或点击「确认上阵」编入队伍。" : "Click a card to inspect; double-click or press Confirm to deploy."}
    </div>
  `;
}

function closePicker() {
  els.pickerModal.classList.remove("open");
}

function renderPickerFilters() {
  const lang = getLang();
  const affs = ["Mineral", "Star", "Plant", "Beast", "Spirit", "Intellect"];
  const affBar =
    state.pickerKind !== "psychube"
      ? `<div style="display:flex;flex-wrap:wrap;gap:5px;">
           <button class="aff-chip${state.pickerAff === "all" ? " active" : ""}" data-paff="all" type="button">${t("affAll")}</button>
           ${affs
             .map(
               (a) =>
                 `<button class="aff-chip aff-${a}${state.pickerAff === a ? " active" : ""}" data-paff="${a}" type="button"><img class="aff-icon" src="${AFF_ICON_SRC[a]}" alt="" width="14" height="14"><span>${t(AFF_LABEL_KEY[a])}</span></button>`
             )
             .join("")}
         </div>`
      : "";

  const extraFilter =
    state.pickerKind === "enemy"
      ? `<div class="seg-group">
           ${[
             ["all", lang === "zh" ? "全部" : "All"],
             ["dummy", lang === "zh" ? "测伤木桩" : "Dummies"],
             ["raid", lang === "zh" ? "团本首领" : "Raid"],
             ["limbo", lang === "zh" ? "梦游精英" : "Limbo"],
             ["story", lang === "zh" ? "经典怪物" : "Story"],
           ]
             .map(([v, lbl]) => `<button type="button" class="seg-btn${state.pickerTier === v ? " active" : ""}" data-ptier="${v}">${lbl}</button>`)
             .join("")}
         </div>`
      : `<div class="seg-group">
           ${(state.pickerKind === "psychube" ? ["all", "6", "5"] : ["all", "6", "5", "4", "3", "2"])
             .map((r) => `<button type="button" class="seg-btn${state.pickerRarity === r ? " active" : ""}" data-prar="${r}">${r === "all" ? (lang === "zh" ? "全星级" : "All") : `${r}★`}</button>`)
             .join("")}
         </div>`;

  els.pickerFilters.innerHTML = `
    <input id="pickerSearchInput" class="sim-input" style="max-width:220px;" type="search" placeholder="${lang === "zh" ? "输入中/英文名检索..." : "Search..."}" value="${state.pickerSearch}">
    ${affBar}
    ${extraFilter}
  `;

  els.pickerFilters.querySelector("#pickerSearchInput").addEventListener("input", (e) => {
    state.pickerSearch = e.target.value.trim().toLowerCase();
    renderPickerGrid();
  });
  for (const btn of els.pickerFilters.querySelectorAll("[data-paff]")) {
    btn.addEventListener("click", () => {
      state.pickerAff = btn.dataset.paff;
      renderPickerFilters();
      renderPickerGrid();
    });
  }
  for (const btn of els.pickerFilters.querySelectorAll("[data-ptier]")) {
    btn.addEventListener("click", () => {
      state.pickerTier = btn.dataset.ptier;
      renderPickerFilters();
      renderPickerGrid();
    });
  }
  for (const btn of els.pickerFilters.querySelectorAll("[data-prar]")) {
    btn.addEventListener("click", () => {
      state.pickerRarity = btn.dataset.prar;
      renderPickerFilters();
      renderPickerGrid();
    });
  }
}

function renderPickerGrid() {
  const q = state.pickerSearch;
  els.pickerGrid.textContent = "";

  if (state.pickerKind === "char") {
    const lang = getLang();
    const activeIds = new Set(state.slots.slice(0, state.squadSize).map((s) => s.charId));
    const currentSlotCharId = state.slots[state.pickerTargetSlot]?.charId || "";
    const list = state.characters.filter((c) => {
      if (state.pickerAff !== "all" && !c.afflatus.toLowerCase().includes(state.pickerAff.toLowerCase())) return false;
      if (state.pickerRarity !== "all" && String(c.rarity) !== state.pickerRarity) return false;
      if (q && !`${c.nameZh} ${c.nameEn} ${c.id}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const frag = document.createDocumentFragment();
    for (const ch of list) {
      const rar = rarityNum(ch.rarity);
      const ribbon = primaryAffRibbon(ch.afflatus);
      const inSquad = activeIds.has(ch.id);
      const isSlotCurrent = ch.id === currentSlotCharId;
      const isPicked = ch.id === state.pickerPreviewCharId;
      const maxIns = ch.stats?.insight ?? 3;
      const lvNum = state.imported.get(ch.id)?.level ?? levelCap(state.imported.get(ch.id)?.insight ?? maxIns);
      const insIcon = maxIns > 0 ? `<img class="r1999-card-ins" src="assets/fight/insight-${maxIns}.webp" alt="">` : "";
      const torsoBanner = isSlotCurrent
        ? `<div class="r1999-torso-ribbon is-current">${lang === "zh" ? "当前角色" : "Current"}</div>`
        : inSquad
          ? `<div class="r1999-torso-ribbon">${lang === "zh" ? "点击换位" : "Swap"}</div>`
          : "";

      const card = document.createElement("button");
      card.type = "button";
      card.className = `r1999-official-card roster-card rar-${rar}${isPicked ? " is-picked" : ""}${isSlotCurrent ? " is-current" : ""}`;
      card.innerHTML = `
        <div class="r1999-card-art-stage">
          <img class="r1999-card-cutout" src="assets/cards/char-${ch.id}.webp" alt="${charDisplayName(ch)}" loading="lazy" onerror="this.src='${ch.thumb}'">
        </div>
        <div class="r1999-card-fade"></div>
        ${ribbon ? `<img class="r1999-card-ribbon" src="${ribbon}" alt="">` : ""}
        ${torsoBanner}
        <div class="r1999-card-meta-stack roster-meta">
          ${insIcon}
          <div class="r1999-card-lv"><small>LV.</small><span>${lvNum}</span></div>
          <div class="r1999-card-name">${charDisplayName(ch)}</div>
        </div>
        <div class="r1999-rar-bar rar-bar-${rar}"></div>
      `;
      card.addEventListener("click", () => {
        state.pickerPreviewCharId = ch.id;
        renderPickerCharPreview();
        for (const el of els.pickerGrid.querySelectorAll(".r1999-official-card.is-picked")) {
          el.classList.remove("is-picked");
        }
        card.classList.add("is-picked");
      });
      card.addEventListener("dblclick", () => confirmCharSelection(ch.id));
      frag.appendChild(card);
    }
    els.pickerGrid.appendChild(frag);
  } else if (state.pickerKind === "psychube") {
    const curCharId = state.slots[state.pickerTargetSlot]?.charId || "";
    const curChar = state.charById.get(curCharId);
    const recSet = new Set(curChar?.recPsychubes || []);

    const list = state.psychubes
      .filter((p) => {
        if (state.pickerRarity !== "all" && String(p.rarity) !== state.pickerRarity) return false;
        if (q && !`${p.nameZh} ${p.nameEn} ${p.descZh}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (recSet.has(b.id) ? 1 : 0) - (recSet.has(a.id) ? 1 : 0) || b.rarity - a.rarity);

    const frag = document.createDocumentFragment();
    for (const p of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "picker-item";
      const isRec = recSet.has(p.id) || (p.sigChars || []).includes(curCharId);
      btn.innerHTML = `
        <div class="picker-item-media" style="aspect-ratio:1/1;">
          <img src="${equipIconUrl(p.icon)}" alt="" loading="lazy" style="${p.icon ? "" : "opacity:0.45;object-fit:contain;padding:12px;"}" onerror="this.src='assets/fight/card-empty.webp'">
        </div>
        <div class="picker-item-title">${isRec ? "★ " : ""}${psychDisplayName(p)}</div>
        <div class="picker-item-sub">
          <span>ATK +${p.stats.atk}</span>
          <span style="color:var(--accent);">${p.rarity}★</span>
        </div>
      `;
      btn.title = p.descZh || "";
      btn.addEventListener("click", () => {
        state.slots[state.pickerTargetSlot].psychubeId = p.id;
        saveBattleConfig();
        closePicker();
        renderFormationBench();
        renderFocusedInspector();
        runSimulation();
      });
      frag.appendChild(btn);
    }
    els.pickerGrid.appendChild(frag);
  } else {
    const list = state.enemies.filter((e) => {
      if (state.pickerAff !== "all" && e.afflatus !== state.pickerAff) return false;
      if (state.pickerTier !== "all" && e.tier !== state.pickerTier) return false;
      if (q && !`${e.nameZh} ${e.nameEn} ${e.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const frag = document.createDocumentFragment();
    for (const en of list.slice(0, 120)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "picker-item";
      const icon = monsterIconUrl(en.headIcon);
      btn.innerHTML = `
        <div class="picker-item-media">
          ${icon ? `<img src="${icon}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}
        </div>
        <div class="picker-item-title">${enemyDisplayName(en)}</div>
        <div class="picker-item-sub">
          <span style="display:inline-flex;align-items:center;gap:3px;">${affIconHtml(en.afflatus, 13)}${en.tier.toUpperCase()}</span>
          <span>HP ${fmtCompact(en.stats.hp)}</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        state.enemySlots[state.pickerTargetSlot] = en.id;
        if (state.pickerTargetSlot === 0) state.enemyOverrides = {};
        saveBattleConfig();
        closePicker();
        renderEnemyBench();
        renderFormationBench();
        runSimulation();
      });
      frag.appendChild(btn);
    }
    els.pickerGrid.appendChild(frag);
  }
}

/* =====================================================================
   Best-Squad Monte Carlo Optimizer
   ===================================================================== */

function renderOptimizerLocks() {
  els.optLockStrip.textContent = "";
  const active = new Set(state.slots.slice(0, state.squadSize).map(slot => slot.charId));
  for (const id of state.lockedOptIds) if (!active.has(id)) state.lockedOptIds.delete(id);
  for (const slot of state.slots.slice(0, state.squadSize)) {
    const ch = state.charById.get(slot.charId);
    if (!ch) continue;
    const locked = state.lockedOptIds.has(ch.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn${locked ? " active" : ""}`;
    btn.style.cssText = "display:inline-flex;align-items:center;gap:5px;";
    btn.innerHTML = `${locked ? "🔒" : "🔓"} ${affIconHtml(ch.afflatus, 13)} ${charDisplayName(ch)}`;
    btn.addEventListener("click", () => {
      if (state.lockedOptIds.has(ch.id)) state.lockedOptIds.delete(ch.id);
      else if (state.lockedOptIds.size < state.squadSize - 1) state.lockedOptIds.add(ch.id);
      renderOptimizerLocks();
    });
    els.optLockStrip.appendChild(btn);
  }
}

async function runOptimizer(three = false) {
  if (state.isOptimizing) return;
  const revision = state.revision;
  state.isOptimizing = true;
  els.runOptBtn.disabled = byId("runThreeBtn").disabled = true;
  els.runOptBtn.textContent = t("simOptRunningBtn");
  els.optProgressTrack.classList.add("active");
  els.optProgressFill.style.width = "8%";

  const portrayVal = state.optTier;
  const resVal = portrayVal >= 5 ? 15 : 10;

  try {
    const options = {
      allPsychubes: state.psychubes,
      builds: new Map([...state.imported.keys()].map(id => [id, makeDefaultSlot(id)])),
      enemies: getEffectiveEnemies(),
      scenario: state.scenario,
      policy: state.policy,
      enemyAttacks: state.enemyAttacks,
      afflatusFilter: state.optAff,
      squadSize: state.squadSize,
      turns: state.turns,
      portray: portrayVal,
      resonance: resVal,
      requireSustain: els.optRequireSustain.checked,
      goal: state.optGoal,
      seed: state.seed,
    };
    const teams = [];
    const stages = three && stageFor(state.scenario)
      ? stages42.filter(stage=>stage.mode==="flashback") : [];
    const onlyI3 = state.imported.size && byId("optOnlyI3").checked;
    let pool = onlyI3 ? state.characters.filter(ch => state.imported.get(ch.id).insight === 3) : state.characters;
    if (onlyI3 && [...state.lockedOptIds].some(id => state.imported.get(id)?.insight !== 3)) {
      els.optResults.textContent = local("锁定角色未记录洞悉 III，请调整锁定或筛选。","A locked character lacks a recorded Insight III. Adjust locks or filters.");
      return;
    }
    const count = three ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const stage = stages[i];
      const encounter = stage && stage.id !== state.scenario.stage
        ? {scenario: {...state.scenario, stage:stage.id}, enemies:stage.enemies.map(row => ({
          ...state.enemyById.get(row.id), count:1, stats:row.stats,
        }))} : {};
      const out = await optimizeBestSquadAsync({...options,
        ...encounter,
        allCharacters: pool, lockedCharIds: i === 0 ? [...state.lockedOptIds] : [],
        onProgress: p => { els.optProgressFill.style.width = `${Math.round((i+p)*100/count)}%`; },
      });
      if (revision !== state.revision) return;
      if (!three) return renderOptimizerResults(out.topSquads, portrayVal, resVal);
      const best = out.topSquads[0];
      if (!best) break;
      teams.push(best);
      pool = pool.filter(c => !best.memberIds.includes(c.id));
    }
    renderOptimizerResults(teams.length === 3 ? teams : [], portrayVal, resVal, three);
  } finally {
    state.isOptimizing = false;
    els.runOptBtn.disabled = byId("runThreeBtn").disabled = false;
    els.runOptBtn.textContent = t("simOptRunBtn");
    setTimeout(() => {
      els.optProgressTrack.classList.remove("active");
      els.optProgressFill.style.width = "0%";
    }, 260);
  }
}

function renderOptimizerResults(topSquads, portrayVal, resVal, three = false) {
  const lang = getLang();
  els.optResults.textContent = "";
  if (!topSquads.length) {
    els.optResults.textContent = local("候选角色或续航位不足，请调整筛选、队伍人数或导入名单。", "Insufficient eligible characters or sustain units. Adjust filters, team size or roster.");
    return;
  }

  const applyOptSquad = (sq) => {
    const stage = stageFor(sq.challenge);
    if (three && stage && stage.id !== state.scenario.stage) {
      selectEncounter(stage);
      renderScenario();
      renderEnemyBench();
    }
    state.activePresetId = null;
    state.squadSize = sq.memberIds.length;
    state.focusedSlotIdx = 0;
    state.slots = sq.memberIds.map((cid, mi) =>
      makeDefaultSlot(cid, { psychubeId: sq.psychubeIds[mi], portray: portrayVal, resonance: resVal })
    );
    fillBench();
    saveBattleConfig();
    renderPresets();
    renderFormationBench();
    renderFocusedInspector();
    renderOptimizerLocks();
    runSimulation();
  };

  topSquads.forEach((sq, idx) => {
    const card = document.createElement("div");
    card.className = "opt-card";
    const membersHtml = sq.members
      .map(
        (m) => `
          <span class="opt-member-chip">
            <img class="opt-thumb" src="${m.thumb}" alt="">
            ${affIconHtml(m.afflatus, 13)}
            <span>${lang === "zh" ? m.nameZh : m.nameEn}</span>
          </span>`
      )
      .join("");
    const tagsHtml = sq.tags
      .map((tg) => `<span class="mini-pill">${tg === "含续航" ? t("simSustainBadge") : tg}</span>`)
      .join("");

    card.innerHTML = `
      <div class="opt-card-top">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="opt-rank-badge">${three && stageFor(sq.challenge) ? local(...stageFor(sq.challenge).name) : (three ? "TEAM " : "TOP ") + (idx + 1)}</span>
          ${tagsHtml}
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn js-apply-opt" type="button">${t("simOptApplyBtn")}</button>
          <button class="btn active js-battle-opt" type="button">⚔️ ${t("simLaunchOptBattle")}</button>
        </div>
      </div>
      <div class="opt-members-row">${membersHtml}</div>
      <div class="opt-metrics">
        <span>Mean <strong style="color:var(--accent);">${fmtCompact(sq.mean)}</strong></span>
        <span>DPT ${fmtCompact(sq.meanDpt)}</span>
        <span>P10–P90 ${fmtCompact(sq.p10)}–${fmtCompact(sq.p90)}</span>
        <span>${sq.challenge.mode === "bulletin" ? (sq.challenge.stage ? local("首领伤害 ","Boss damage ") : local("评分 ","Score ")) + fmtNum(sq.challenge.score)
          : sq.challenge.mode === "flashback" ? sq.challenge.stars.toFixed(2) + " ★"
          : local("斩杀 ","Clear ") + (sq.clearRate * 100).toFixed(0) + "%"}</span>
        <span>${lang === "zh" ? "存活" : "Survive"} ${(sq.survivalRate * 100).toFixed(0)}%</span>
      </div>
    `;
    card.querySelector(".js-apply-opt").addEventListener("click", () => {
      applyOptSquad(sq);
      showToast(lang === "zh" ? `已套用推荐阵容 #${idx + 1}` : `Applied Optimal Squad #${idx + 1}`);
    });
    card.querySelector(".js-battle-opt").addEventListener("click", () => {
      applyOptSquad(sq);
      launchDedicatedBattle("play");
    });
    els.optResults.appendChild(card);
  });
}

/* =====================================================================
   Monte Carlo Runner & Charts
   ===================================================================== */

function simulationConfig() {
  return {
    enemies: getEffectiveEnemies(),
    turns: state.turns,
    policy: state.policy,
    scenario: state.scenario,
    stopOnKill: state.stopOnKill,
    enemyAttacks: state.enemyAttacks,
  };
}

async function runSimulation() {
  state.revision++;
  if (state.activeTab === "training") runTraining();
  if (state.isRunning) return;
  const revision = state.revision;
  state.isRunning = true;
  els.runSimBtn.disabled = true;
  els.runSimBtn.textContent = t("simRunningBtn");
  els.simProgressTrack.classList.add("active");
  els.simProgressFill.style.width = "8%";

  const cfg = {
    ...simulationConfig(),
    members: getActiveCombatants(),
  };

  try {
    const res = await runMonteCarloAsync(cfg, {
      iterations: state.iterations,
      seed: state.seed,
      onProgress: (p) => { els.simProgressFill.style.width = `${Math.round(p * 100)}%`; },
    });
    if (revision !== state.revision) return;
    state.lastResult = res;
    renderResults(res);
  } finally {
    state.isRunning = false;
    if (revision !== state.revision && state.characters.length >= 3) return runSimulation();
    els.runSimBtn.disabled = false;
    els.runSimBtn.textContent = t("simRunBtn");
    setTimeout(() => {
      els.simProgressTrack.classList.remove("active");
      els.simProgressFill.style.width = "0%";
    }, 220);
  }
}

function formatDeltaHtml(cur, base) {
  if (!Number.isFinite(base) || base <= 0) return "";
  const pct = ((cur - base) / base) * 100;
  const cls = pct >= 0 ? "delta-pos" : "delta-neg";
  return `<span class="${cls}">${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%</span>`;
}

function renderResults(res) {
  const base = state.baseline;
  els.tabMeanBadge.textContent = `MEAN ${fmtCompact(res.mean)}`;
  els.kpiMean.innerHTML = `${fmtCompact(res.mean)}${base ? formatDeltaHtml(res.mean, base.mean) : ""}`;
  els.kpiMeanSub.textContent = `P50: ${fmtCompact(res.median)} · N=${res.iterations}`;
  els.kpiDpt.innerHTML = `${fmtCompact(res.meanDpt)}${base ? formatDeltaHtml(res.meanDpt, base.meanDpt) : ""}`;
  els.kpiDptSub.textContent = `σ: ±${fmtNum(res.stdDev)}`;
  els.kpiRange.textContent = `${fmtCompact(res.p10)} – ${fmtCompact(res.p90)}`;
  els.kpiRangeSub.textContent = `CV: ${(res.cv * 100).toFixed(1)}% · Max ${fmtCompact(res.max)}`;
  els.kpiClear.textContent = `${(res.clearRate * 100).toFixed(1)}%`;
  const c = res.challenge;
  const raid = c.mode === "bulletin";
  const collector = raid && c.stage;
  const label = els.kpiClear.previousElementSibling;
  label.textContent = collector ? local("首领均伤 / 存活率","Boss damage / Survival")
    : raid ? local("平均评分 / 存活率", "Score / Survival") : t("simKpiClear");
  if (raid) els.kpiClear.textContent = fmtNum(c.score);
  byId("challengeResult").textContent = collector
    ? local(`鉴藏者特版 · 首领均伤 ${fmtNum(c.bossDamage)} · 仅比较模拟伤害，未计游戏调查积分与阶段强化`,
      `Collector’s Edition · Boss damage ${fmtNum(c.bossDamage)} · In-game points and phase upgrades excluded`)
    : raid
    ? local(`鬃毛邮报 · 首领均伤 ${fmtNum(c.bossDamage)} ＋ 隐匿奖励 ${fmtNum(c.bonus)} · 平均 ${c.witnesses.toFixed(2)} 个目击回合`,
      `Mane’s Bulletin · Boss damage ${fmtNum(c.bossDamage)} + bonus ${fmtNum(c.bonus)} · ${c.witnesses.toFixed(2)} witness rounds on average`)
    : c.mode === "flashback"
      ? local(`焦点闪回 · 平均 ${c.stars.toFixed(2)} 星 · 满星率 ${(c.fullStars*100).toFixed(1)}% · 平均击破耐受 ${c.breaks.toFixed(2)} 次`,
        `Focused Flashback · ${c.stars.toFixed(2)} stars · ${(c.fullStars*100).toFixed(1)}% full clears · ${c.breaks.toFixed(2)} breaks on average`) : "";
  els.kpiClearSub.textContent = `${t("simKpiSurvive")}: ${(res.survivalRate * 100).toFixed(0)}%${res.avgClearTurn ? ` · T${res.avgClearTurn.toFixed(1)}` : ""}`;

  drawHistogram(res);
  drawTurnCurve(res);
  renderBreakdown(res);
  renderBattleLog(res.sampleRun);
}

function prepareCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(280, Math.round(rect.width || 460));
  const h = Math.max(180, Math.round(rect.height || 220));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawHistogram(res) {
  const { ctx, w, h } = prepareCanvas(els.histCanvas);
  const pad = { l: 14, r: 14, t: 20, b: 28 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(219, 180, 104, 0.08)";
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (plotH * i) / 4;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
  }
  const bins = res.bins || [];
  if (!bins.length) return;
  const maxC = Math.max(1, ...bins.map((b) => b.count));
  const barW = plotW / bins.length;
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i];
    const bh = (b.count / maxC) * plotH;
    const x = pad.l + i * barW;
    const mid = (b.start + b.end) * 0.5;
    ctx.fillStyle = mid >= res.p10 && mid <= res.p90 ? "rgba(219, 180, 104, 0.72)" : "rgba(181, 152, 92, 0.28)";
    ctx.fillRect(x + 1, pad.t + plotH - bh, Math.max(2, barW - 2), bh);
  }
  const span = Math.max(1, res.max - res.min);
  const xOf = (v) => pad.l + ((v - res.min) / span) * plotW;
  const drawMark = (val, col, lbl, dashed = false) => {
    const x = Math.max(pad.l, Math.min(w - pad.r, xOf(val)));
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.4;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke();
    ctx.fillStyle = col; ctx.font = "600 10px Consolas, monospace";
    ctx.fillText(lbl, Math.min(x + 3, w - 58), pad.t + 11);
    ctx.restore();
  };
  drawMark(res.p10, "#7ab4e8", "P10", true);
  drawMark(res.mean, "#fff1d0", `MEAN ${fmtCompact(res.mean)}`, false);
  drawMark(res.p90, "#e38457", "P90", true);
  ctx.fillStyle = "#9d9282"; ctx.font = "10px Consolas, monospace";
  ctx.fillText(fmtCompact(res.min), pad.l, h - 8);
  const maxTxt = fmtCompact(res.max);
  ctx.fillText(maxTxt, w - pad.r - ctx.measureText(maxTxt).width, h - 8);
}

function drawTurnCurve(res) {
  const { ctx, w, h } = prepareCanvas(els.turnCanvas);
  const pad = { l: 42, r: 44, t: 18, b: 28 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  ctx.clearRect(0, 0, w, h);

  const n = res.turnAvgDmg.length;
  if (!n) return;
  const maxTurn = Math.max(1, ...res.turnAvgDmg);
  const maxCum = Math.max(1, ...res.turnAvgCum);
  ctx.strokeStyle = "rgba(219, 180, 104, 0.08)";
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (plotH * i) / 4;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
  }
  const step = plotW / n;
  for (let i = 0; i < n; i++) {
    const bh = (res.turnAvgDmg[i] / maxTurn) * plotH * 0.88;
    ctx.fillStyle = "rgba(201, 90, 43, 0.56)";
    ctx.fillRect(pad.l + i * step + step * 0.16, pad.t + plotH - bh, Math.max(4, step * 0.68), bh);
  }
  ctx.strokeStyle = "#dbb468"; ctx.lineWidth = 2; ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = pad.l + (i + 0.5) * step;
    const y = pad.t + plotH - (res.turnAvgCum[i] / maxCum) * plotH;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = "#9d9282"; ctx.font = "10px Consolas, monospace";
  ctx.textAlign = "right"; ctx.fillText(fmtCompact(maxTurn), pad.l - 6, pad.t + 10);
  ctx.textAlign = "left"; ctx.fillStyle = "#dbb468"; ctx.fillText(fmtCompact(maxCum), w - pad.r + 5, pad.t + 10);
  ctx.fillStyle = "#9d9282"; ctx.textAlign = "center";
  for (let i = 0; i < n; i++) {
    if (n <= 12 || i % 2 === 0 || i === n - 1) ctx.fillText(`T${i + 1}`, pad.l + (i + 0.5) * step, h - 8);
  }
}

function renderBreakdown(res) {
  els.breakdownList.textContent = "";
  const sorted = [...res.perMember].sort((a, b) => b.meanDmg - a.meanDmg);
  const maxMember = Math.max(1, sorted[0]?.meanDmg || 1);
  for (const m of sorted) {
    const row = document.createElement("div");
    row.className = "bd-row";
    const total = Math.max(1, m.meanDmg);
    const scale = (m.meanDmg / maxMember) * 100;
    const ultPct = Math.min(1, m.meanUlt / total);
    const genPct = Math.min(1 - ultPct, m.meanGenesis / total);
    const extPct = Math.min(1 - ultPct - genPct, m.meanExtra / total);
    const dirPct = Math.max(0, 1 - ultPct - genPct - extPct);
    row.innerHTML = `
      <div class="bd-head">
        <span class="bd-name">${affIconHtml(m.afflatus, 14)}<span>${charDisplayName(m)}</span></span>
        <span class="bd-nums">${fmtCompact(m.meanDmg)} (${(m.share * 100).toFixed(1)}%) · ULT ${m.meanUlts.toFixed(1)} · CR ${(m.critRateObserved * 100).toFixed(0)}%</span>
      </div>
      <div class="bd-bar-track">
        <div class="bd-seg-direct" style="width:${(dirPct * scale).toFixed(2)}%"></div>
        <div class="bd-seg-ult" style="width:${(ultPct * scale).toFixed(2)}%"></div>
        <div class="bd-seg-genesis" style="width:${(genPct * scale).toFixed(2)}%"></div>
        <div class="bd-seg-extra" style="width:${(extPct * scale).toFixed(2)}%"></div>
      </div>
    `;
    els.breakdownList.appendChild(row);
  }
}

function renderBattleLog(sampleRun) {
  els.battleLog.textContent = "";
  const events = sampleRun?.events || [];
  const lang = getLang();
  events.forEach((ev) => {
    const row = document.createElement("div");
    row.className = "log-row";
    const stars = ev.side === "enemy" ? "ENEMY" : ev.skillSlot === "ult" ? "ULT" : ev.isExtra ? "EXTRA" : "★".repeat(ev.rank || 1);
    const icon = ev.side === "enemy" ? "assets/fight/intent-common.webp" : skillIconUrl(ev.skillIcon);
    const actorName = lang === "zh" ? ev.actorNameZh : ev.actorNameEn;
    const dmgText =
      ev.side === "enemy"
        ? `-${fmtNum(ev.dmgTotal)}`
        : ev.dmgTotal > 0
          ? `${ev.isCrit ? "CRIT " : ""}${fmtNum(ev.dmgTotal)}`
          : ev.healTotal > 0
            ? `+${fmtNum(ev.healTotal)} HP`
            : ev.buffs?.length
              ? `✦ ${ev.buffs[0]}`
              : "BUFF";
    row.innerHTML = `
      <span class="log-turn" style="${ev.side === "enemy" ? "color:#e86b4a;" : ""}">T${String(ev.turn).padStart(2, "0")}</span>
      ${icon ? `<img class="log-icon" src="${icon}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span class="log-icon"></span>`}
      <div class="log-main">
        <div class="log-title">${actorName} · ${ev.skillNameZh} <span style="color:${ev.side === "enemy" ? "#e86b4a" : "var(--accent)"};font-size:10.5px;">[${stars}]</span></div>
        <div class="log-sub">${ev.genesisDmg > 0 ? `+${fmtNum(ev.genesisDmg)} 本源 · ` : ""}Moxie ${ev.moxieAfter}/5</div>
      </div>
      <span class="log-dmg${ev.isCrit ? " crit" : ""}" style="${ev.side === "enemy" ? "color:#f07862;" : ""}">${dmgText}</span>
    `;
    els.battleLog.appendChild(row);
  });
}

function bindSegmented(container, attr, onSelect) {
  for (const btn of container.querySelectorAll(`[data-${attr}]`)) {
    btn.addEventListener("click", () => {
      for (const other of container.querySelectorAll(`[data-${attr}]`)) {
        other.classList.toggle("active", other === btn);
      }
      onSelect(btn.dataset[attr]);
    });
  }
}

function normalizeScenario(scenario) {
  const rules = scenarioRules(scenario);
  if (!rules.thresholds) return rules;
  const {thresholds, ...settings} = rules;
  return {...settings, star0: thresholds[0], star1: thresholds[1], star2: thresholds[2]};
}

function useStageTeam(stage) {
  state.activePresetId = null;
  state.slots = stage.team.map(id => makeDefaultSlot(id));
  state.squadSize = 4;
  state.focusedSlotIdx = 0;
  state.lockedOptIds.clear();
  renderPresets();
  renderFormationBench();
  renderFocusedInspector();
  renderOptimizerLocks();
  setActiveTab("squad");
  saveBattleConfig();
  runSimulation();
}

function renderStageSelector(host, stage) {
  const {mode} = state.scenario;
  const choices = stages42.filter(s => s.mode === mode);
  const strip = document.createElement("div");
  strip.className = "seg-group challenge-stages";
  const label = document.createElement("strong");
  label.textContent = mode === "bulletin" ? local("4.2 鉴藏者特版","4.2 Collector’s Edition") : "4.2";
  strip.append(label);
  for (const item of [...choices,null]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "seg-btn" + (item?.id === stage?.id ? " active" : "");
    button.dataset.stageId = item?.id || "custom";
    button.textContent = item ? local(...item.name) : mode === "bulletin" ? local("往期 · 隐匿度","Legacy") : local("自定义","Custom");
    button.onclick = () => switchScenario(mode,item || null);
    strip.append(button);
  }
  host.append(strip);
  if (!stage) return;
  const info = document.createElement("div");
  info.className = "challenge-fields";
  const names = stage.team.map(id=>charDisplayName(state.charById.get(id)));
  const missing = stage.team.filter(id => state.imported.size && !state.imported.has(id));
  const apply = document.createElement("button");
  apply.type = "button";
  apply.className = "btn";
  apply.disabled = !!missing.length;
  apply.textContent = missing.length ? local("缺少 ","Missing ") + missing.map(id=>charDisplayName(state.charById.get(id))).join(" · ")
    : local("试用推荐队","Try squad");
  apply.onclick = () => useStageTeam(stage);
  info.append(local("薄弱点 ","Weakness ") + stage.weak.map(aff => t(AFF_LABEL_KEY[aff])).join(" / ") +
    " · " + names.join(" → "),apply);
  host.append(info, local(...stage.tip));
  const warning = document.createElement("div");
  warning.textContent = mode === "flashback"
    ? local("全歼得 1 星，另按回合加 3 星。角色机制未完整模拟，试算星级不能预测实战。", "One star for clearing, up to three more for speed. Incomplete kits limit star predictions.")
    : local("仅比较模拟首领伤害，未计调查积分与阶段变化。", "Compare boss damage only. Score and phase changes omitted.");
  host.append(warning);
}

function renderScenario() {
  const mode = state.scenario.mode;
  const raid = mode === "bulletin";
  const flash = mode === "flashback";
  for (const btn of byId("scenarioModes").querySelectorAll("button")) {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  }
  byId("runThreeBtn").hidden = !flash;
  for (const btn of els.optGoalSeg.querySelectorAll("button")) {
    btn.hidden = (btn.dataset.goal === "scenario" && mode === "standard") || (btn.dataset.goal === "clear" && raid);
    btn.classList.toggle("active", btn.dataset.goal === state.optGoal);
  }
  const rules = byId("scenarioRules");
  const expanded = rules.querySelector("details")?.open;
  rules.replaceChildren();
  if (!raid && !flash) return;
  const stage = stageFor(state.scenario);
  renderStageSelector(rules, stage);
  const details = document.createElement("details");
  details.open = expanded ?? false;
  const summary = document.createElement("summary");
  const {star0,star1,star2,concealment} = state.scenario;
  summary.textContent = stage && raid
    ? local(`首领伤害试算 · ${state.turns} 回合 · 模拟范围`,`Boss model · ${state.turns} turns · Assumptions`)
    : raid
    ? local(`邮报试算 · ${state.turns} 回合 · 隐匿度 ${concealment} · 调整规则`,
      `Bulletin model · ${state.turns} turns · ${concealment} concealment · Edit rules`)
    : local(`闪回试算 · ${star0}/${star1}/${star2} 回合 · 调整规则`,
      `Flashback model · ${star0}/${star1}/${star2} turns · Edit rules`);
  const note = document.createElement("span");
  note.textContent = stage && raid
    ? local("模拟初始模板、双弱点、对应灵感属性强化与再造减伤。时代含攻击扣血、治疗强化，神话含尘烟周期，生命含友方存活时每回合叠云翳与双仪式削层。回合数可调。暂未模拟全部被动、反击、召唤、观测点或累计调查强化。",
      "Base profiles, dual weaknesses, stat boosts and Reconstruction are modeled, plus attack HP costs and healing, smoke cycles or cloud stacks. Some passives, counters, summons, observation and phase upgrades are omitted.")
    : stage
    ? local("按敌方初始模板和双弱点试算。前 4 回合减伤 30%，第 10、15 回合起增伤 15%、30%。I 模拟灵血交易，II 模拟微光同频，III 群攻减半。洞知点、部分专属被动与敌方治疗未模拟，击破次数和扣血比例为假设。分队按 I → III 依次选人，锁定仅用于 I。",
      "Base enemies and weaknesses. Damage −30% on turns 1–4, +15% from turn 10 and +30% from 15. I uses Bloodtithe, II the Plant/Star buff and III halves mass damage. Insight points, some passives and enemy healing omitted. Break thresholds are estimates. Teams are assigned in order with locks on I.")
    : raid
    ? local("参考「蜕化的残响」。以木灵感木桩代替首领，分段续血。每回合攻击、克制、额外行动分别削减 2、3、3 点隐匿（每回合上限 5、2、6 次）。清空后追加首领停动的目击回合，奖励最多 4 次。常规回合首领增减伤各累加 5%。未模拟控制、杂兵机制及分段抗性。",
      "Based on The Cocooned Lament. A Plant dummy refills HP. Hits, advantage and extra actions reduce concealment by 2/3/3 (5/2/6 triggers per turn). Each break adds a witness round without boss actions, with up to 4 bonuses. Normal rounds add 5% boss damage and reduction. Control, add mechanics and phase resistances omitted.")
    : local("全歼得 1 星，再按回合目标加星。每个目标受到克制攻击后累计耐受损耗，击破按最大生命比例追加本源伤害。次数、比例和木桩面板为假设，可按关卡调整。分队按同一关卡依次选人，锁定仅用于第一队。",
      "One star for clearing plus speed stars. Advantage hits break each target’s resistance for extra Genesis damage. Hit count, HP loss and dummy stats are adjustable assumptions. Three teams are chosen sequentially against the same setup. Locks apply to team one.");
  const link = document.createElement("a");
  link.href = stage ? (raid ? "https://www.sina.cn/news/detail/5372704351323922.html" : "https://www.taptap.cn/moment/880886211122562580")
    : raid ? "https://news.17173.com/content/03192026/152800500.shtml" : "https://res1999.huijiwiki.com/wiki/焦点闪回-1";
  link.textContent = local(" 规则参考 ↗", " Reference ↗");
  link.target = "_blank";
  link.rel = "noreferrer";
  const fields = document.createElement("div");
  fields.className = "challenge-fields";
  const field = (key, name, min, max) => {
    const label = document.createElement("label");
    label.textContent = name;
    const input = document.createElement("input");
    Object.assign(input, {type: "number", min, max, value: state.scenario[key], className:"sim-input", name:key});
    input.onchange = () => {
      state.scenario = normalizeScenario({...state.scenario, [key]: input.valueAsNumber});
      renderScenario();
      els.optResults.replaceChildren();
      saveBattleConfig();
      runSimulation();
    };
    label.append(input);
    fields.append(label);
  };
  if (raid && !stage) {
    field("concealment", local("初始隐匿度","Concealment"), 1, 999);
    field("bonus", local("每次奖励","Break bonus"), 0, 5000000);
  } else if (flash) {
    for (let i=0; i<3; i++) field("star"+i, (4-i) + local(" 星回合","★ turns"), 1, 30);
    field("breakHits", local("击破所需克制次数","Advantage hits"), 1, 100);
    field("breakPercent", local("击破扣血 %","Break HP %"), 0, 100);
  }
  details.append(summary,note,link,fields);
  rules.append(details);
}

function selectEncounter(stage) {
  state.scenario = normalizeScenario({...state.scenario,mode:stage.mode,stage:stage.id});
  state.enemySlots = stage.enemies.map(e=>e.id);
  state.enemyOverrides = {...stage.enemies[0].stats, afflatus:"Neutral"};
}

function switchScenario(mode, selected) {
  const {enemySlots, enemyOverrides, scenario, turns} = state;
  state.encounters.set(scenario.mode, {enemySlots, enemyOverrides, scenario, turns});
  state.scenario = normalizeScenario({mode});
  state.optGoal = mode === "standard" ? "balanced" : "scenario";
  const stage = selected === undefined ? stages42.find(s=>s.mode===mode) : selected;
  if (selected === undefined && state.encounters.has(mode)) {
    Object.assign(state, state.encounters.get(mode));
  } else if (stage) {
    selectEncounter(stage);
    state.turns = mode === "bulletin" ? 15 : 20;
  } else if (mode === "bulletin") {
    state.enemySlots = ["enemy_dummy_raid"];
    state.enemyOverrides = {hp: 100000, afflatus:"Plant", def:700, mdef:700, dmgRed:0};
    state.turns = 15;
  } else if (mode === "flashback") {
    state.enemySlots = ["enemy_dummy_aoe","enemy_dummy_aoe","enemy_dummy_aoe"];
    state.enemyOverrides = {afflatus:"Mineral"};
    state.turns = 20;
  } else {
    state.enemySlots = ["enemy_dummy_single"];
    state.enemyOverrides = {};
    state.turns = 12;
  }
  els.turnsInput.value = state.turns;
  els.optResults.replaceChildren();
  if (state.baseline) els.pinBaselineBtn.click();
  renderScenario();
  renderEnemyBench();
  renderFormationBench();
  saveBattleConfig();
  runSimulation();
}

let trainingRun = 0;
async function runTraining() {
  const host = byId("trainingResult");
  const revision = state.revision;
  const id = ++trainingRun;
  const cancelled = () => id !== trainingRun || revision !== state.revision || state.activeTab !== "training";
  host.textContent = local("正在比较升级前后…", "Comparing builds…");
  const slots = state.slots.slice(0,state.squadSize).map(s => ({...s, level: s.level ?? levelCap(s.insight)}));
  const result = await compareTraining({slots, characters:state.charById, psychubes:state.psychById,
    config: simulationConfig(), seed:state.seed, cancelled});
  if (!result || cancelled()) return;
  const {base, rows} = result;
  const raid = base.challenge.mode === "bulletin";
  const flash = base.challenge.mode === "flashback";
  const delta = (n,digits=0) => (n > 0 ? "+" : "") + n.toFixed(digits);
  const note = document.createElement("p");
  const lead = [...base.perMember].sort((a,b) => b.meanDmg - a.meanDmg)[0];
  const hint = base.survivalRate < 0.8
    ? local("优先检查续航和防御，倒下的队员会减少可用行动点。", "Check healing and defense first. Fallen allies reduce AP.")
    : raid && base.challenge.stage ? local("优先对比首领伤害与续航。","Compare boss damage and sustain first.")
    : raid ? local("优先比较能提高首领评分的方案，额外行动有助于削减隐匿度。", "Prioritize score. Extra actions help break concealment.")
    : flash ? local("优先比较星级和通关回合，尝试克制主目标的角色。", "Compare stars and speed first. Try an advantage attacker.")
    : local("优先比较通关率与通关速度。", "Compare clear rate and speed first.");
  note.textContent = local(`基准均伤 ${fmtNum(base.mean)}，存活率 ${(base.survivalRate*100).toFixed(0)}%。${charDisplayName(lead)} 输出占比 ${(lead.share*100).toFixed(0)}%。`,
    `Baseline damage ${fmtNum(base.mean)} · ${(base.survivalRate*100).toFixed(0)}% survival · ${charDisplayName(lead)} deals ${(lead.share*100).toFixed(0)}%. `) + hint;
  host.replaceChildren(note);
  if (!rows.length) host.append(local("可试算的项目均已满级。", "All modeled upgrades are at cap."));
  for (const row of rows) {
    const el = document.createElement("div");
    el.className = "training-row";
    const title = document.createElement("strong");
    title.textContent = charDisplayName(base.perMember[row.index]) + " · " + row.label;
    const change = document.createElement("span");
    const stats = [local("伤害 ","Damage ") + delta(row.gain), local("存活 ","Survival ") + delta(row.survival*100) + local(" 个百分点"," pp")];
    if (raid) stats.unshift((base.challenge.stage ? local("首领 ","Boss ") : local("评分 ","Score ")) + delta(row.score));
    else {
      stats.push(local("通关 ","Clear ") + delta(row.clear*100) + local(" 个百分点"," pp"));
      if (row.faster) stats.push(local("通关回合 ","Turns ") + delta(-row.faster,2));
      if (flash) stats.unshift(delta(row.stars,2) + " ★");
    }
    change.textContent = stats.join(" · ");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.textContent = local("试用", "Try");
    button.onclick = () => {
      if (cancelled()) return;
      state.focusedSlotIdx = row.index;
      Object.assign(state.slots[row.index], row.patch);
      saveBattleConfig();
      renderFormationBench();
      renderFocusedInspector();
      setActiveTab("squad");
      runSimulation();
    };
    el.append(title, change, button);
    host.append(el);
  }
}

function bindEvents() {
  bindSegmented(byId("scenarioModes"), "mode", mode => {
    if (state.characters.length >= 3 && mode !== state.scenario.mode) switchScenario(mode);
  });
  byId("runTraining").onclick = runTraining;
  els.launchBattleBtn.addEventListener("click", () => launchDedicatedBattle("play"));
  els.launchReplayBtn.addEventListener("click", () => launchDedicatedBattle("replay"));
  els.replayFromLogBtn.addEventListener("click", () => launchDedicatedBattle("replay"));

  for (const tabBtn of els.wsTabs) {
    tabBtn.addEventListener("click", () => setActiveTab(tabBtn.dataset.wstab));
  }
  els.quickRunSimBtn.addEventListener("click", () => {
    setActiveTab("analytics");
    runSimulation();
  });

  bindSegmented(els.sceneSegGroup, "scene", (val) => {
    state.sceneKey = val;
    saveBattleConfig();
  });

  els.squadSize3Btn.addEventListener("click", () => {
    if (state.squadSize === 3) return;
    state.squadSize = 3;
    saveBattleConfig();
    renderFormationBench();
    renderFocusedInspector();
    renderOptimizerLocks();
    runSimulation();
  });
  els.squadSize4Btn.addEventListener("click", () => {
    if (state.squadSize === 4) return;
    state.squadSize = 4;
    saveBattleConfig();
    renderFormationBench();
    renderFocusedInspector();
    renderOptimizerLocks();
    runSimulation();
  });

  bindSegmented(els.enemyAffSegGroup, "eaff", (val) => {
    state.enemyOverrides.afflatus = val;
    saveBattleConfig();
    renderEnemyBench();
    renderFormationBench();
    runSimulation();
  });

  const onEnemyNumChange = () => {
    state.enemyOverrides = {
      ...state.enemyOverrides,
      hp: Math.max(10000, Number(els.enemyHpInput.value) || 150000),
      atk: Math.max(100, Number(els.enemyAtkInput.value) || 1150),
      def: Math.max(0, Number(els.enemyDefInput.value) || 0),
      mdef: Math.max(0, Number(els.enemyMdefInput.value) || 0),
      critDef: Math.max(0, Number(els.enemyCritDefInput.value) || 0) / 100,
      dmgRed: (Number(els.enemyDmgRedInput.value) || 0) / 100,
    };
    saveBattleConfig();
    renderEnemyBench();
    runSimulation();
  };
  for (const inp of [els.enemyHpInput, els.enemyAtkInput, els.enemyDefInput, els.enemyMdefInput, els.enemyCritDefInput, els.enemyDmgRedInput]) {
    inp.addEventListener("change", onEnemyNumChange);
  }
  els.enemyAttacksCheck.addEventListener("change", () => {
    state.enemyAttacks = els.enemyAttacksCheck.checked;
    saveBattleConfig();
    runSimulation();
  });

  bindSegmented(els.iterSegGroup, "iter", (val) => {
    state.iterations = Number(val) || 1000;
    runSimulation();
  });
  bindSegmented(els.policySegGroup, "policy", (val) => {
    state.policy = val;
    saveBattleConfig();
    runSimulation();
  });
  els.turnsInput.addEventListener("change", () => {
    state.turns = Math.trunc(Math.max(3, Math.min(30, Number(els.turnsInput.value) || 12)));
    els.turnsInput.value = state.turns;
    renderScenario();
    saveBattleConfig();
    runSimulation();
  });
  els.seedInput.addEventListener("change", () => {
    state.seed = Number(els.seedInput.value) || 1999;
    saveBattleConfig();
    runSimulation();
  });
  els.stopOnKillCheck.addEventListener("change", () => {
    state.stopOnKill = els.stopOnKillCheck.checked;
    saveBattleConfig();
    runSimulation();
  });
  els.runSimBtn.addEventListener("click", runSimulation);
  els.pinBaselineBtn.addEventListener("click", () => {
    if (state.baseline) {
      state.baseline = null;
      els.pinBaselineBtn.textContent = t("simPinBtn");
      els.pinBaselineBtn.classList.remove("active");
    } else if (state.lastResult) {
      state.baseline = { ...state.lastResult };
      els.pinBaselineBtn.textContent = t("simUnpinBtn");
      els.pinBaselineBtn.classList.add("active");
      showToast(getLang() === "zh" ? "已锁定当前数值为 A/B 对比基准" : "Pinned A/B baseline");
    }
    if (state.lastResult) renderResults(state.lastResult);
  });

  bindSegmented(els.optGoalSeg, "goal", (val) => { state.optGoal = val; });
  bindSegmented(els.optAffSeg, "oaff", (val) => { state.optAff = val; });
  bindSegmented(els.optTierSeg, "tier", (val) => { state.optTier = Number(val) || 0; });
  els.runOptBtn.addEventListener("click", () => runOptimizer());
  byId("runThreeBtn").addEventListener("click", () => runOptimizer(true));

  els.pickerCloseBtn.addEventListener("click", closePicker);
  els.pickerCancelBtn.addEventListener("click", closePicker);
  els.pickerConfirmBtn.addEventListener("click", () => confirmCharSelection(state.pickerPreviewCharId));
  els.pickerModal.addEventListener("click", (e) => {
    if (e.target === els.pickerModal) closePicker();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.pickerModal.classList.contains("open")) closePicker();
  });
  window.addEventListener("resize", () => {
    if (state.lastResult && state.activeTab === "analytics") {
      drawHistogram(state.lastResult);
      drawTurnCurve(state.lastResult);
    }
  });
}

async function boot() {
  applyStaticI18n();
  audioHub.mount(document.getElementById("prepAudio"));
  audioHub.music("preparation");
  bindLangToggle(() => {
    applyStaticI18n();
    renderScenario();
    renderScope();
    if (state.characters.length < 3) return;
    renderPresets();
    renderFormationBench();
    renderFocusedInspector();
    renderEnemyBench();
    renderOptimizerLocks();
    if (state.lastResult) renderResults(state.lastResult);
    if (state.activeTab === "training") runTraining();
  });

  const [charsPayload, psychsPayload, enemiesPayload, presetsPayload] = await Promise.all([
    fetch("registry/v1/combat/characters.json").then((r) => r.json()),
    fetch("registry/v1/combat/psychubes.json").then((r) => r.json()),
    fetch("registry/v1/combat/enemies.json").then((r) => r.json()),
    fetch("registry/v1/combat/presets.json?v=formation42").then((r) => r.json()),
  ]);

  state.characters = combatRoster(charsPayload.characters || []);
  state.charById = new Map(state.characters.map((c) => [c.id, c]));
  state.psychubes = psychsPayload.psychubes || [];
  state.psychById = new Map(state.psychubes.map((p) => [p.id, p]));
  state.enemies = enemiesPayload.enemies || [];
  state.enemyById = new Map(state.enemies.map((e) => [e.id, e]));
  state.presets = presetsPayload.presets || [];

  bindEvents();

  if (tryLoadSavedConfig()) {
    if (state.scenario.mode !== "standard") state.optGoal = "scenario";
    for (const btn of els.policySegGroup.querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.policy === state.policy);
    }
    for (const btn of els.sceneSegGroup.querySelectorAll("[data-scene]")) {
      btn.classList.toggle("active", btn.dataset.scene === state.sceneKey);
    }
    els.turnsInput.value = state.turns;
    els.seedInput.value = state.seed;
    els.stopOnKillCheck.checked = state.stopOnKill;
    els.enemyAttacksCheck.checked = state.enemyAttacks;
    renderPresets();
    renderFormationBench();
    renderFocusedInspector();
    renderEnemyBench();
    renderOptimizerLocks();
    runSimulation();
  } else if (state.presets.length) {
    applyPreset(state.presets[0].id);
  }
  renderScenario();
  renderScope();
  mountAccountRoster(byId("accountRoster"), {characters:state.characters, psychubes:state.psychubes, onChange:onRosterChange});
}

boot().catch((err) => {
  console.error(err);
  showToast(`Simulator load failed: ${err.message}`);
});
