// Reverse: 1999 Core Combat Recreation, Interactive Card Battle, Monte Carlo & Best-Squad Optimizer Controller
// Pure Vanilla ES Module — zero TypeScript, zero bundler.

import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import {
  buildMemberCombatant,
  getAfflatusRelation,
  InteractiveBattleSession,
  optimizeBestSquadAsync,
  runMonteCarloAsync,
} from "./sim-engine.js";
import { BattleStage } from "./sim-stage.js";

const UPSTREAM_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master";

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
};

const DMG_ICON_SRC = {
  reality: "assets/icons/dmg-reality.webp",
  mental: "assets/icons/dmg-mental.webp",
};

const TYPE_ICON_SRC = {
  attack: "assets/fight/type-attack.webp",
  debuff: "assets/fight/type-debuff.webp",
  buff: "assets/fight/type-buff.webp",
  counter: "assets/fight/type-counter.webp",
  heal: "assets/fight/type-heal.webp",
  channel: "assets/fight/type-channel.webp",
};

const CARD_ULT_FRAME = {
  classic: "assets/fight/card-ult.webp",
  emerald: "assets/fight/card-ult-alt.webp",
  tarot: "assets/fight/card-ult-tarot.webp",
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
  charById: new Map(),
  psychubes: [],
  psychById: new Map(),
  enemies: [],
  enemyById: new Map(),
  presets: [],
  activePresetId: null,

  // Squad (right side, 3-4 units)
  squadSize: 4,
  slots: [], // [{ charId, skinId, insight, psychubeId, psychubeAmp, resonance, resProfile, portray, euphoriaLevel, overrides }]

  // Enemy formation (left side, 1-4 independent custom monsters from all 523!)
  enemySlots: [], // [enemyId, ...]
  enemyOverrides: {}, // overrides applied to primary enemy slot 0

  // Arena mode & Interactive Playable Session
  arenaMode: "play", // "play" | "replay"
  cardSkin: "classic",
  battleSession: null,
  isAnimatingTurn: false,
  moveMode: false,
  moveSourceIdx: -1,

  // Monte Carlo settings
  iterations: 1000,
  turns: 12,
  policy: "smart",
  seed: 1999,
  stopOnKill: false,
  enemyAttacks: true,

  lastResult: null,
  baseline: null,
  isRunning: false,

  // Optimizer state
  lockedOptIds: new Set(),
  isOptimizing: false,

  // Stage & replay controls
  stage: null,
  demoIdx: -1,
  demoPlaying: false,
  demoSpeed: 1,
  demoTimer: null,
  stageReloadTimer: null,

  // Picker modal state
  pickerKind: null, // "char" | "enemy"
  pickerTargetSlot: 0,
  pickerSearch: "",
  pickerAff: "all",
  pickerTier: "all",
  pickerRarity: "all",
};

const els = {
  presetStrip: document.getElementById("presetStrip"),
  modePlayBtn: document.getElementById("modePlayBtn"),
  modeReplayBtn: document.getElementById("modeReplayBtn"),
  arenaTurnBadge: document.getElementById("arenaTurnBadge"),
  arenaStageStatus: document.getElementById("arenaStageStatus"),
  cardSkinSelect: document.getElementById("cardSkinSelect"),
  totalEnemyHpBadge: document.getElementById("totalEnemyHpBadge"),

  battleViewport: document.getElementById("battleViewport"),
  battleVfxCanvas: document.getElementById("battleVfxCanvas"),
  battleFxLayer: document.getElementById("battleFxLayer"),
  skillCallout: document.getElementById("skillCallout"),
  calloutImg: document.getElementById("calloutImg"),
  calloutHead: document.getElementById("calloutHead"),
  calloutName: document.getElementById("calloutName"),
  calloutSub: document.getElementById("calloutSub"),

  playHandDock: document.getElementById("playHandDock"),
  apLabel: document.getElementById("apLabel"),
  apSlotsRow: document.getElementById("apSlotsRow"),
  moveModeBtn: document.getElementById("moveModeBtn"),
  undoQueueBtn: document.getElementById("undoQueueBtn"),
  autoQueueBtn: document.getElementById("autoQueueBtn"),
  actTurnBtn: document.getElementById("actTurnBtn"),
  restartBattleBtn: document.getElementById("restartBattleBtn"),
  handCardsRow: document.getElementById("handCardsRow"),

  replayControlsBar: document.getElementById("replayControlsBar"),
  playDemoBtn: document.getElementById("playDemoBtn"),
  stepDemoBtn: document.getElementById("stepDemoBtn"),
  resetDemoBtn: document.getElementById("resetDemoBtn"),
  speedDemoBtn: document.getElementById("speedDemoBtn"),
  moxieStrip: document.getElementById("moxieStrip"),

  squadSlots: document.getElementById("squadSlots"),
  toggleSlot4Btn: document.getElementById("toggleSlot4Btn"),
  enemyFormationList: document.getElementById("enemyFormationList"),
  addEnemySlotBtn: document.getElementById("addEnemySlotBtn"),
  enemyAffSelect: document.getElementById("enemyAffSelect"),
  enemyHpInput: document.getElementById("enemyHpInput"),
  enemyAtkInput: document.getElementById("enemyAtkInput"),
  enemyDefInput: document.getElementById("enemyDefInput"),
  enemyMdefInput: document.getElementById("enemyMdefInput"),
  enemyCritDefInput: document.getElementById("enemyCritDefInput"),
  enemyDmgRedInput: document.getElementById("enemyDmgRedInput"),

  optLockStrip: document.getElementById("optLockStrip"),
  optGoalSelect: document.getElementById("optGoalSelect"),
  optAffSelect: document.getElementById("optAffSelect"),
  optPortraySelect: document.getElementById("optPortraySelect"),
  optRequireSustain: document.getElementById("optRequireSustain"),
  runOptBtn: document.getElementById("runOptBtn"),
  optProgressTrack: document.getElementById("optProgressTrack"),
  optProgressFill: document.getElementById("optProgressFill"),
  optResults: document.getElementById("optResults"),

  iterSelect: document.getElementById("iterSelect"),
  turnsInput: document.getElementById("turnsInput"),
  policySelect: document.getElementById("policySelect"),
  seedInput: document.getElementById("seedInput"),
  enemyAttacksCheck: document.getElementById("enemyAttacksCheck"),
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

  pickerModal: document.getElementById("pickerModal"),
  pickerTitle: document.getElementById("pickerTitle"),
  pickerCloseBtn: document.getElementById("pickerCloseBtn"),
  pickerFilters: document.getElementById("pickerFilters"),
  pickerGrid: document.getElementById("pickerGrid"),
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

function fmtNum(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString() : "-";
}

function fmtCompact(n) {
  if (!Number.isFinite(n)) return "-";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString();
}

function skillIconUrl(iconFile) {
  return iconFile ? `${UPSTREAM_CDN_BASE}/singlebg/fight/skill/${iconFile}` : "";
}
function equipIconUrl(iconFile) {
  return iconFile ? `${UPSTREAM_CDN_BASE}/singlebg/equip_defaulticon/${iconFile}` : "";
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

function pickDefaultPsychubeId(ch) {
  for (const rid of ch.recPsychubes || []) {
    if (state.psychById.has(rid)) return rid;
  }
  const sig = state.psychubes.find((p) => (p.sigChars || []).includes(ch.id));
  return sig ? sig.id : state.psychubes[0]?.id || null;
}

function makeDefaultSlot(charId, extra = {}) {
  const ch = state.charById.get(charId) || state.characters[0];
  return {
    charId: ch.id,
    skinId: ch.skins?.[0]?.skinId || "",
    insight: ch.stats?.insight ?? 3,
    psychubeId: extra.psychubeId ?? pickDefaultPsychubeId(ch),
    psychubeAmp: extra.psychubeAmp ?? 1,
    resonance: extra.resonance ?? 10,
    resProfile: "crit",
    portray: extra.portray ?? 0,
    euphoriaLevel: 0,
    overrides: { flatAtk: 0, critRate: 0, multScale: 1.0 },
  };
}

function getEffectiveEnemies() {
  return state.enemySlots.map((eid, idx) => {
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
}

function getActiveCombatants() {
  return state.slots.slice(0, state.squadSize).map((slot) => {
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    return buildMemberCombatant(slot, ch, psy);
  });
}

/* =====================================================================
   Arena Mode Switching & Interactive Reverse: 1999 Card Battle
   ===================================================================== */

function setArenaMode(mode) {
  state.arenaMode = mode;
  els.modePlayBtn.classList.toggle("active", mode === "play");
  els.modeReplayBtn.classList.toggle("active", mode === "replay");
  els.playHandDock.style.display = mode === "play" ? "" : "none";
  els.replayControlsBar.style.display = mode === "replay" ? "" : "none";
  stopDemoPlayback();
  if (mode === "play") {
    syncStageFromInteractive();
    renderHandDock();
  } else {
    resetDemoToStart();
  }
}

function initInteractiveBattle() {
  const members = getActiveCombatants();
  const enemies = getEffectiveEnemies();
  state.moveMode = false;
  state.moveSourceIdx = -1;
  state.isAnimatingTurn = false;
  state.battleSession = new InteractiveBattleSession(
    {
      members,
      enemies,
      turns: state.turns,
      policy: state.policy,
      stopOnKill: false,
      enemyAttacks: state.enemyAttacks,
    },
    (Number(state.seed) || 1999) + Math.floor(Math.random() * 997)
  );
  els.skillCallout.classList.remove("visible");
  syncStageFromInteractive();
  renderHandDock();
}

function syncStageFromInteractive() {
  const s = state.battleSession;
  if (!s) return;
  els.arenaTurnBadge.textContent = `TURN ${String(s.turn).padStart(2, "0")} / ${String(s.maxTurns).padStart(2, "0")}`;
  const { cur, max } = s.getTotalEnemyHp();
  els.totalEnemyHpBadge.textContent =
    s.status === "victory"
      ? "VICTORY ✦"
      : s.status === "defeat"
        ? "DEFEAT"
        : `ENEMY HP ${fmtCompact(cur)} / ${fmtCompact(max)}`;
  state.stage?.setSelectedEnemy(s.selectedEnemyIdx);
  state.stage?.syncCombatBars(s.allyStates, s.enemyStates);
}

function renderHandDock() {
  const s = state.battleSession;
  if (!s) return;
  const lang = getLang();

  els.apLabel.textContent = `AP ${s.apLeft}/${s.apMax}`;
  els.moveModeBtn.classList.toggle("active", state.moveMode);
  els.undoQueueBtn.disabled = state.isAnimatingTurn || !s.queue.some((q) => q.type === "card");
  els.autoQueueBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;
  els.actTurnBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0;

  // Render AP Action Queue slots (using official card-empty.webp all-seeing triangle slots!)
  els.apSlotsRow.textContent = "";
  for (let i = 0; i < s.apMax; i++) {
    const q = s.queue[i];
    const div = document.createElement("div");
    div.className = `ap-slot${q ? " filled" : ""}`;
    if (!q) {
      div.innerHTML = `<img class="ap-slot-empty-icon" src="assets/fight/card-empty.webp" alt="">`;
    } else if (q.type === "move") {
      div.innerHTML = `<span style="font-size:11px;color:var(--accent);font-weight:700;">⇄ 移卡</span><span class="ap-slot-tag">+1 激情</span>`;
    } else {
      const m = s.members[q.card.memberIdx];
      const sk = m.skills[q.card.slot];
      const icon = skillIconUrl(sk?.icon);
      const rankTag = q.card.isUlt ? "ULT" : "★".repeat(q.card.rank);
      div.title = `${charDisplayName(m)} · ${sk?.nameZh || ""} (${lang === "zh" ? "点击撤回" : "Click to undo"})`;
      div.innerHTML = `
        ${icon ? `<img class="ap-slot-art" src="${icon}" alt="" onerror="this.style.display='none'">` : ""}
        <span class="ap-slot-tag">${rankTag}</span>
      `;
      div.addEventListener("click", () => {
        if (state.isAnimatingTurn) return;
        s.unqueueCard(i);
        syncStageFromInteractive();
        renderHandDock();
      });
    }
    els.apSlotsRow.appendChild(div);
  }

  // Render Official Reverse: 1999 Incantation Hand Cards!
  els.handCardsRow.textContent = "";
  if (s.status !== "playing") {
    const msg = document.createElement("div");
    msg.style.cssText = "color:var(--accent);font-family:var(--font-serif);font-size:16px;padding:30px;";
    msg.textContent =
      s.status === "victory"
        ? lang === "zh"
          ? `战斗胜利！总伤害 ${fmtNum(s.totalDamage)}（共 ${s.turn} 回合）`
          : `Victory! Total DMG ${fmtNum(s.totalDamage)} in ${s.turn} turns`
        : lang === "zh"
          ? `战斗结束（总伤害 ${fmtNum(s.totalDamage)}），点击「重开对局」再战一局。`
          : `Battle ended (Total DMG ${fmtNum(s.totalDamage)}). Click Restart to play again.`;
    els.handCardsRow.appendChild(msg);
    return;
  }

  const ultFrameSrc = CARD_ULT_FRAME[state.cardSkin] || CARD_ULT_FRAME.classic;
  s.hand.forEach((card, idx) => {
    const m = s.members[card.memberIdx];
    const sk = m.skills[card.slot];
    if (!sk) return;
    const rankInfo = sk.ranks[Math.min(card.rank - 1, sk.ranks.length - 1)] || sk.ranks[0];
    const icon = skillIconUrl(sk.icon);
    const frameSrc = card.isUlt
      ? ultFrameSrc
      : card.rank === 3
        ? "assets/fight/card-r3.webp"
        : card.rank === 2
          ? "assets/fight/card-r2.webp"
          : "assets/fight/card-r1.webp";
    const typeSrc = TYPE_ICON_SRC[sk.kind] || TYPE_ICON_SRC.attack;
    const starImg = card.isUlt
      ? `<img src="assets/fight/star-arcane.webp" alt="">`
      : Array.from({ length: card.rank }, () => `<img src="assets/fight/star-gold.webp" alt="">`).join("");

    const multBits = [];
    if (rankInfo.mult > 0) multBits.push(`${Math.round(rankInfo.mult * 100)}%`);
    if (rankInfo.genesisAtk > 0) multBits.push(`+${Math.round(rankInfo.genesisAtk * 100)}%本源`);
    const multLabel = multBits.join("") || (sk.kind === "heal" ? "HEAL" : "BUFF");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `r1999-card${card.isUlt ? " is-ult" : ""}${card.justMerged ? " just-merged" : ""}${state.moveMode && state.moveSourceIdx === idx ? " move-selected" : ""}`;
    btn.title = `${charDisplayName(m)} · ${sk.nameZh} [${card.isUlt ? "ULT" : `${card.rank}★`}]\n${rankInfo.descZh || ""}`;
    btn.innerHTML = `
      ${!card.isUlt ? `<img class="r1999-card-bg" src="${frameSrc}" alt="">` : ""}
      ${icon ? `<img class="r1999-card-art" src="${icon}" alt="" onerror="this.style.display='none'">` : `<div class="r1999-card-art"></div>`}
      ${card.isUlt ? `<img class="r1999-card-frame-overlay" src="${frameSrc}" alt="">` : ""}
      <div class="r1999-card-stars">${starImg}</div>
      <img class="r1999-card-owner" src="${m.thumb}" alt="">
      <img class="r1999-card-type" src="${typeSrc}" alt="">
      <div class="r1999-card-footer">
        <div class="r1999-card-title">${sk.nameZh}</div>
        <div class="r1999-card-mult">${multLabel}</div>
      </div>
    `;

    btn.addEventListener("click", () => {
      if (state.isAnimatingTurn || s.status !== "playing") return;
      if (state.moveMode) {
        if (state.moveSourceIdx < 0) {
          state.moveSourceIdx = idx;
          renderHandDock();
        } else if (state.moveSourceIdx === idx) {
          state.moveSourceIdx = -1;
          renderHandDock();
        } else {
          const ok = s.moveCard(state.moveSourceIdx, idx);
          state.moveSourceIdx = -1;
          state.moveMode = false;
          if (ok) showToast(lang === "zh" ? "移卡完成 (+1 激情)" : "Card moved (+1 Moxie)");
          syncStageFromInteractive();
          renderHandDock();
        }
      } else {
        if (s.apLeft <= 0) {
          showToast(lang === "zh" ? "行动点已满，请点击「开始行动」" : "AP full — click ACT to execute turn");
          return;
        }
        s.queueCard(idx);
        syncStageFromInteractive();
        renderHandDock();
      }
    });
    els.handCardsRow.appendChild(btn);
  });
}

async function executeInteractiveTurnAnimated() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0) return;

  state.isAnimatingTurn = true;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  renderHandDock();

  const turnEvents = s.executeTurn(true);
  const stepDelay = Math.round(760 / state.demoSpeed);

  for (const ev of turnEvents) {
    showEventCallout(ev);
    state.stage?.playAction(ev);
    if (ev.snapshotAllies && ev.snapshotEnemies) {
      state.stage?.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
    }
    els.totalEnemyHpBadge.textContent = `ENEMY HP ${fmtCompact(ev.enemyHpAfter)} / ${fmtCompact(ev.enemyMaxHp)}`;
    await new Promise((r) => setTimeout(r, ev.skillSlot === "ult" ? stepDelay + 340 : stepDelay));
  }

  if (s.status === "playing") {
    s.startNextTurn();
  }
  state.isAnimatingTurn = false;
  syncStageFromInteractive();
  renderHandDock();
}

function showEventCallout(ev) {
  const lang = getLang();
  const icon = skillIconUrl(ev.skillIcon);
  els.calloutImg.src = icon;
  els.calloutImg.style.display = icon ? "" : "none";
  els.calloutImg.onerror = () => { els.calloutImg.style.display = "none"; };

  const sideTag = ev.side === "enemy" ? (lang === "zh" ? "敌方行动" : "ENEMY") : "";
  const stars = ev.skillSlot === "ult" ? "ULTIMATE" : ev.isExtra ? "FOLLOW-UP" : "★".repeat(ev.rank || 1);
  els.calloutHead.textContent = `${sideTag ? sideTag + " · " : ""}T${ev.turn} · ${lang === "zh" ? ev.actorNameZh : ev.actorNameEn} · ${stars}`;
  els.calloutName.textContent = ev.skillNameZh;
  els.calloutSub.textContent =
    ev.dmgTotal > 0
      ? `${ev.side === "enemy" ? "-" : ""}${fmtNum(ev.dmgTotal)}${ev.isCrit ? " CRIT" : ""}${ev.genesisDmg > 0 ? ` (+${fmtNum(ev.genesisDmg)} Genesis)` : ""}`
      : ev.healTotal > 0
        ? `+${fmtNum(ev.healTotal)} HP`
        : ev.buffs?.join(" / ") || "Support";
  els.skillCallout.classList.add("visible");
}

/* =====================================================================
   Presets, Squad Builder (142 chars / 436 skins / P0-P5 / Euphoria)
   & Custom 1-4 Enemy Formation Builder (523 monsters)
   ===================================================================== */

function renderPresets() {
  const lang = getLang();
  const label = els.presetStrip.querySelector(".preset-label");
  els.presetStrip.textContent = "";
  if (label) els.presetStrip.appendChild(label);

  for (const preset of state.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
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
  state.slots = preset.memberIds.map((cid) => makeDefaultSlot(cid));
  while (state.slots.length < 4) {
    state.slots.push(makeDefaultSlot(state.characters[state.slots.length]?.id));
  }

  // Expand enemyIds (if dummy has default count=3 like Carbuncle Squad, create 3 enemy slots!)
  const firstE = state.enemyById.get(preset.enemyIds?.[0]) || state.enemies[0];
  const cnt = Math.min(4, Math.max(1, firstE?.count || 1));
  state.enemySlots = Array.from({ length: cnt }, () => firstE.id);
  state.enemyOverrides = {};
  state.lockedOptIds.clear();

  renderPresets();
  renderEnemyFormation();
  renderSquadSlots();
  renderOptimizerLocks();
  initInteractiveBattle();
  scheduleStageReload();
  runSimulation();
}

function renderEnemyFormation() {
  const lang = getLang();
  const enemies = getEffectiveEnemies();
  els.addEnemySlotBtn.disabled = state.enemySlots.length >= 4;
  els.enemyFormationList.textContent = "";

  enemies.forEach((en, idx) => {
    const row = document.createElement("div");
    row.className = "enemy-slot-card";
    const icon = monsterIconUrl(en.headIcon);
    const affIcon = affIconHtml(en.afflatus, 14);
    const skillNames = (en.skills || []).map((s) => s.nameZh).slice(0, 3).join(" / ");

    row.innerHTML = `
      ${icon ? `<img class="enemy-slot-thumb" src="${icon}" alt="" onerror="this.style.display='none'">` : `<div class="enemy-slot-thumb"></div>`}
      <div class="enemy-slot-info">
        <div class="enemy-slot-name">
          ${affIcon}
          <span>${enemyDisplayName(en)}</span>
          <span class="mini-pill" style="font-size:10px;">#${idx + 1}</span>
        </div>
        <div class="enemy-slot-meta">HP ${fmtCompact(en.stats.hp)} · ATK ${en.stats.atk} · DEF ${en.stats.def}/${en.stats.mdef} · ${skillNames}</div>
      </div>
      <div style="display:flex;gap:5px;">
        <button class="btn js-pick-enemy" type="button">${lang === "zh" ? "更换" : "Pick"}</button>
        ${state.enemySlots.length > 1 ? `<button class="btn js-del-enemy" type="button" title="Remove">✕</button>` : ""}
      </div>
    `;

    row.querySelector(".js-pick-enemy").addEventListener("click", () => openPicker("enemy", idx));
    const delBtn = row.querySelector(".js-del-enemy");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        state.enemySlots.splice(idx, 1);
        if (idx === 0) state.enemyOverrides = {};
        renderEnemyFormation();
        renderSquadSlots();
        initInteractiveBattle();
        scheduleStageReload();
        runSimulation();
      });
    }
    els.enemyFormationList.appendChild(row);
  });

  // Sync primary enemy stat inputs
  const p0 = enemies[0];
  if (p0) {
    els.enemyAffSelect.value = p0.afflatus;
    els.enemyHpInput.value = p0.stats.hp;
    els.enemyAtkInput.value = p0.stats.atk;
    els.enemyDefInput.value = p0.stats.def;
    els.enemyMdefInput.value = p0.stats.mdef;
    els.enemyCritDefInput.value = Math.round(p0.stats.critDef * 100);
    els.enemyDmgRedInput.value = Math.round(p0.stats.dmgRed * 100);
  }
}

function buildPsychubeOptionsHtml(selectedId) {
  const lang = getLang();
  return state.psychubes
    .map((p) => {
      const name = lang === "zh" ? p.nameZh : p.nameEn;
      const sel = p.id === Number(selectedId) ? " selected" : "";
      return `<option value="${p.id}"${sel}>${p.rarity}★ ${name}</option>`;
    })
    .join("");
}

function renderSquadSlots() {
  const lang = getLang();
  const primaryEnemy = getEffectiveEnemies()[0];
  els.toggleSlot4Btn.textContent = state.squadSize === 4 ? t("simUseSlot3") : t("simAddSlot4");
  els.squadSlots.textContent = "";

  const psyOptsTemplate = buildPsychubeOptionsHtml("");

  for (let i = 0; i < state.squadSize; i++) {
    const slot = state.slots[i];
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    const combatant = buildMemberCombatant(slot, ch, psy);
    const affRel = getAfflatusRelation(ch.afflatus, primaryEnemy.afflatus);

    const card = document.createElement("div");
    card.className = "slot-card";

    const advLabel =
      affRel.state === "strong"
        ? t("simAdvStrong")
        : affRel.state === "weak"
          ? t("simAdvWeak")
          : t("simAdvNeutral");
    const dmgLabel = ch.dmgType === "mental" ? t("simDmgMental") : t("simDmgReality");
    const effAtk = Math.round(combatant.baseAtk * (1 + combatant.staticAtkPct));
    const maxIns = ch.stats?.insight ?? 3;

    // Garment skin dropdown options (all official skins for this character!)
    const skinOpts = (ch.skins || [])
      .map((sk) => {
        const sname = lang === "zh" ? sk.nameZh || sk.skinId : sk.nameEn || sk.nameZh || sk.skinId;
        return `<option value="${sk.skinId}"${slot.skinId === sk.skinId ? " selected" : ""}>${sname}</option>`;
      })
      .join("");

    // Current portray real official description
    const activePortrayObj = (ch.portrays || []).find((p) => p.level === slot.portray);
    const portrayBoxHtml = activePortrayObj
      ? `<div class="portray-desc-box"><strong>P${slot.portray}：</strong>${activePortrayObj.descZh}</div>`
      : "";

    // Euphoria (狂想) selector if character supports it
    const euphHtml = ch.euphoria
      ? `<div class="mini-field">
           <label>${t("simEuphoria")}</label>
           <select class="sim-select js-euph-sel">
             ${[0, 1, 2, 3, 4].map((lv) => `<option value="${lv}"${slot.euphoriaLevel === lv ? " selected" : ""}>${lv === 0 ? "未开启" : `狂想 Lv.${lv}`}</option>`).join("")}
           </select>
         </div>`
      : "";

    // Skills inspector (reflects REAL active P0-P5 upgraded multipliers!)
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
        const slotTag = sk.slot === "ult" ? "ULT" : sk.slot.toUpperCase();
        const desc = sk.ranks[0]?.descZh || "";
        return `
          <div class="skill-mini-card">
            ${iconSrc ? `<img src="${iconSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<div style="width:38px;height:50px;background:#1a1612;"></div>`}
            <div>
              <div class="skill-mini-head">
                <span class="skill-mult-tag">${slotTag}</span>
                <span>${sk.nameZh}</span>
                <span class="skill-mult-tag">${multStr}</span>
              </div>
              <div class="skill-mini-desc">${desc}</div>
            </div>
          </div>`;
      })
      .join("");

    // Full P1-P5 official portray list inside details
    const portraysListHtml = (ch.portrays || [])
      .map((p) => `<div style="font-size:11px;color:${p.level <= slot.portray ? "var(--accent)" : "var(--text-dim)"};margin-top:3px;"><strong>P${p.level}</strong>: ${p.descZh}</div>`)
      .join("");

    card.innerHTML = `
      <div class="slot-top">
        <img class="slot-avatar js-open-char" src="${combatant.thumb}" alt="${charDisplayName(ch)}" style="cursor:pointer;" title="${t("simPickChar")}">
        <div class="slot-selects">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-family:var(--font-serif);font-size:15px;color:var(--text);">${charDisplayName(ch)} <span style="font-size:11px;color:var(--accent);">${"★".repeat(ch.rarity)}</span></strong>
            <button class="btn js-open-char" type="button" style="height:26px;padding:0 9px;font-size:11.5px;">${t("simPickChar")} (${state.characters.length})</button>
          </div>
          <div class="slot-badges">
            <span class="mini-pill aff-${ch.afflatus}">
              ${affIconHtml(ch.afflatus, 14)}
              <span>${AFF_LABEL_KEY[ch.afflatus] ? t(AFF_LABEL_KEY[ch.afflatus]) : ch.afflatus}</span>
            </span>
            <span class="mini-pill">
              <img class="dmg-icon" src="${DMG_ICON_SRC[ch.dmgType]}" alt="" width="14" height="14">
              <span>${dmgLabel}</span>
            </span>
            <span class="mini-pill adv-${affRel.state}">${advLabel}</span>
            <span class="mini-pill">SLOT ${i + 1}</span>
          </div>
        </div>
      </div>

      <div class="slot-subgrid" style="grid-template-columns:minmax(0,1.2fr) 68px 68px 68px;">
        <div class="mini-field">
          <label>${t("simSkin")}</label>
          <select class="sim-select js-skin-sel">${skinOpts}</select>
        </div>
        <div class="mini-field">
          <label>${t("simInsight")}</label>
          <select class="sim-select js-ins-sel">
            ${Array.from({ length: maxIns + 1 }, (_, lv) => `<option value="${lv}"${slot.insight === lv ? " selected" : ""}>I${lv}</option>`).join("")}
          </select>
        </div>
        <div class="mini-field">
          <label>${t("simPortray")}</label>
          <select class="sim-select js-port-sel">
            ${[0, 1, 2, 3, 4, 5].map((lv) => `<option value="${lv}"${slot.portray === lv ? " selected" : ""}>P${lv}</option>`).join("")}
          </select>
        </div>
        <div class="mini-field">
          <label>${t("simResonance")}</label>
          <select class="sim-select js-res-sel">
            ${[0, 5, 10, 12, 15].map((lv) => `<option value="${lv}"${slot.resonance === lv ? " selected" : ""}>R${lv}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="slot-subgrid" style="grid-template-columns:${ch.euphoria ? "minmax(0,1.4fr) 70px 104px" : "minmax(0,1.6fr) 78px"};">
        <div class="mini-field">
          <label>${t("simPsychube")}</label>
          <div class="psychube-row">
            ${psy?.icon ? `<img class="psychube-icon" src="${equipIconUrl(psy.icon)}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}
            <select class="sim-select js-psy-sel">${psyOptsTemplate}</select>
          </div>
        </div>
        <div class="mini-field">
          <label>${t("simAmp")}</label>
          <select class="sim-select js-amp-sel">
            ${[1, 2, 3, 4, 5].map((lv) => `<option value="${lv}"${slot.psychubeAmp === lv ? " selected" : ""}>Lv.${lv}</option>`).join("")}
          </select>
        </div>
        ${euphHtml}
      </div>

      ${portrayBoxHtml}

      <div class="slot-stats-bar">
        <span>HP ${combatant.baseHp}</span>
        <span>ATK ${effAtk}</span>
        <span>CR ${(combatant.staticCritRate * 100).toFixed(1)}%</span>
        <span>CD ${(combatant.staticCritDmg * 100).toFixed(1)}%</span>
        <span>DMG+ ${(combatant.staticDmgBonus * 100).toFixed(0)}%</span>
      </div>

      <details class="slot-details">
        <summary>${t("simSkillsInspect")}</summary>
        <div class="skill-cards-list">${skillsHtml}</div>
        ${portraysListHtml ? `<div style="margin-top:8px;padding-top:6px;border-top:1px dashed rgba(219,180,104,0.16);"><div style="font-size:11px;color:var(--accent);font-weight:700;">官方塑造 P1–P5 详情</div>${portraysListHtml}</div>` : ""}
        <div class="override-row">
          <div class="mini-field">
            <label>${lang === "zh" ? "额外攻击" : "+Flat ATK"}</label>
            <input class="sim-input js-ov-atk" type="number" step="50" value="${slot.overrides.flatAtk || 0}">
          </div>
          <div class="mini-field">
            <label>${lang === "zh" ? "额外暴击%" : "+Crit %"}</label>
            <input class="sim-input js-ov-cr" type="number" step="5" value="${Math.round((slot.overrides.critRate || 0) * 100)}">
          </div>
          <div class="mini-field">
            <label>${lang === "zh" ? "倍率缩放×" : "Mult Scale×"}</label>
            <input class="sim-input js-ov-mult" type="number" step="0.1" min="0.2" max="3" value="${slot.overrides.multScale || 1}">
          </div>
        </div>
      </details>
    `;

    for (const trigger of card.querySelectorAll(".js-open-char")) {
      trigger.addEventListener("click", () => openPicker("char", i));
    }

    card.querySelector(".js-skin-sel").addEventListener("change", (e) => {
      slot.skinId = e.target.value;
      renderSquadSlots();
      initInteractiveBattle();
      scheduleStageReload();
    });
    card.querySelector(".js-ins-sel").addEventListener("change", (e) => {
      slot.insight = Number(e.target.value);
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
    card.querySelector(".js-port-sel").addEventListener("change", (e) => {
      slot.portray = Number(e.target.value);
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
    card.querySelector(".js-res-sel").addEventListener("change", (e) => {
      slot.resonance = Number(e.target.value);
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });

    const psySel = card.querySelector(".js-psy-sel");
    psySel.value = String(slot.psychubeId || "");
    psySel.addEventListener("change", (e) => {
      slot.psychubeId = Number(e.target.value);
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
    card.querySelector(".js-amp-sel").addEventListener("change", (e) => {
      slot.psychubeAmp = Number(e.target.value);
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });

    const euphSel = card.querySelector(".js-euph-sel");
    if (euphSel) {
      euphSel.addEventListener("change", (e) => {
        slot.euphoriaLevel = Number(e.target.value);
        renderSquadSlots();
        initInteractiveBattle();
        runSimulation();
      });
    }

    card.querySelector(".js-ov-atk").addEventListener("change", (e) => {
      slot.overrides.flatAtk = Number(e.target.value) || 0;
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
    card.querySelector(".js-ov-cr").addEventListener("change", (e) => {
      slot.overrides.critRate = (Number(e.target.value) || 0) / 100;
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
    card.querySelector(".js-ov-mult").addEventListener("change", (e) => {
      slot.overrides.multScale = Math.max(0.2, Number(e.target.value) || 1);
      initInteractiveBattle();
      runSimulation();
    });

    els.squadSlots.appendChild(card);
  }
}

/* =====================================================================
   Visual Searchable Picker Modal (All 142 Characters & All 523 Monsters)
   ===================================================================== */

function openPicker(kind, slotIdx) {
  state.pickerKind = kind;
  state.pickerTargetSlot = slotIdx;
  state.pickerSearch = "";
  state.pickerAff = "all";
  state.pickerTier = "all";
  state.pickerRarity = "all";

  const lang = getLang();
  els.pickerTitle.textContent =
    kind === "char"
      ? lang === "zh"
        ? `选择出战神秘学家 · 槽位 ${slotIdx + 1}（全 ${state.characters.length} 位）`
        : `Select Arcanist · Slot ${slotIdx + 1} (${state.characters.length} Total)`
      : lang === "zh"
        ? `选择敌方怪物 · 位置 ${slotIdx + 1}（全 ${state.enemies.length} 种）`
        : `Select Enemy Monster · Slot ${slotIdx + 1} (${state.enemies.length} Total)`;

  renderPickerFilters();
  renderPickerGrid();
  els.pickerModal.classList.add("open");
}

function closePicker() {
  els.pickerModal.classList.remove("open");
}

function renderPickerFilters() {
  const lang = getLang();
  const affs = ["Mineral", "Star", "Plant", "Beast", "Spirit", "Intellect"];
  els.pickerFilters.innerHTML = `
    <input id="pickerSearchInput" class="sim-input" style="max-width:240px;" type="search" placeholder="${lang === "zh" ? "搜索中/英文名称..." : "Search name..."}" value="${state.pickerSearch}">
    <div style="display:flex;flex-wrap:wrap;gap:5px;">
      <button class="aff-chip${state.pickerAff === "all" ? " active" : ""}" data-paff="all" type="button">${t("affAll")}</button>
      ${affs
        .map(
          (a) =>
            `<button class="aff-chip aff-${a}${state.pickerAff === a ? " active" : ""}" data-paff="${a}" type="button"><img class="aff-icon" src="${AFF_ICON_SRC[a]}" alt="" width="14" height="14"><span>${t(AFF_LABEL_KEY[a])}</span></button>`
        )
        .join("")}
    </div>
    ${
      state.pickerKind === "enemy"
        ? `<select id="pickerTierSelect" class="sim-select" style="width:auto;">
             <option value="all">${lang === "zh" ? "全部级别" : "All Tiers"}</option>
             <option value="dummy">${lang === "zh" ? "标准测伤木桩" : "Dummies"}</option>
             <option value="raid">${lang === "zh" ? "团本首领 (Raid)" : "Raid Bosses"}</option>
             <option value="limbo">${lang === "zh" ? "人工梦游精英 (Limbo)" : "Limbo Elites"}</option>
             <option value="story">${lang === "zh" ? "经典怪物 (Story)" : "Story Monsters"}</option>
           </select>`
        : `<select id="pickerRaritySelect" class="sim-select" style="width:auto;">
             <option value="all">${t("rarityAll")}</option>
             <option value="6">6★</option><option value="5">5★</option><option value="4">4★</option><option value="3">3★</option><option value="2">2★</option>
           </select>`
    }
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
  const tierSel = els.pickerFilters.querySelector("#pickerTierSelect");
  if (tierSel) {
    tierSel.value = state.pickerTier;
    tierSel.addEventListener("change", (e) => {
      state.pickerTier = e.target.value;
      renderPickerGrid();
    });
  }
  const rarSel = els.pickerFilters.querySelector("#pickerRaritySelect");
  if (rarSel) {
    rarSel.value = state.pickerRarity;
    rarSel.addEventListener("change", (e) => {
      state.pickerRarity = e.target.value;
      renderPickerGrid();
    });
  }
}

function renderPickerGrid() {
  const q = state.pickerSearch;
  els.pickerGrid.textContent = "";

  if (state.pickerKind === "char") {
    const list = state.characters.filter((c) => {
      if (state.pickerAff !== "all" && c.afflatus !== state.pickerAff) return false;
      if (state.pickerRarity !== "all" && String(c.rarity) !== state.pickerRarity) return false;
      if (q && !`${c.nameZh} ${c.nameEn} ${c.id}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const frag = document.createDocumentFragment();
    for (const ch of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "picker-item";
      btn.innerHTML = `
        <div class="picker-item-media">
          <img src="${ch.thumb}" alt="" loading="lazy">
        </div>
        <div class="picker-item-title">${charDisplayName(ch)}</div>
        <div class="picker-item-sub">
          <span style="display:inline-flex;align-items:center;gap:3px;">
            ${affIconHtml(ch.afflatus, 13)}
            <img class="dmg-icon" src="${DMG_ICON_SRC[ch.dmgType]}" alt="" width="13" height="13">
          </span>
          <span style="color:var(--accent);">${ch.rarity}★</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        state.activePresetId = null;
        state.slots[state.pickerTargetSlot] = makeDefaultSlot(ch.id);
        closePicker();
        renderPresets();
        renderSquadSlots();
        renderOptimizerLocks();
        initInteractiveBattle();
        scheduleStageReload();
        runSimulation();
      });
      frag.appendChild(btn);
    }
    els.pickerGrid.appendChild(frag);
  } else {
    const list = state.enemies.filter((e) => {
      if (state.pickerAff !== "all" && e.afflatus !== state.pickerAff) return false;
      if (state.pickerTier !== "all" && e.tier !== state.pickerTier) return false;
      if (q && !`${e.nameZh} ${e.nameEn} ${e.skinId}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const frag = document.createDocumentFragment();
    // Cap initial DOM render at 120 items for instant open; search narrows all 523!
    const shown = list.slice(0, 120);
    for (const en of shown) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "picker-item";
      const icon = monsterIconUrl(en.headIcon);
      const affImg = AFF_ICON_SRC[en.afflatus]
        ? `<img class="aff-icon" src="${AFF_ICON_SRC[en.afflatus]}" alt="" width="13" height="13">`
        : "";
      btn.innerHTML = `
        <div class="picker-item-media">
          ${icon ? `<img src="${icon}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span style="color:var(--accent);font-family:var(--font-serif);">${en.nameZh.slice(0, 2)}</span>`}
        </div>
        <div class="picker-item-title">${enemyDisplayName(en)}</div>
        <div class="picker-item-sub">
          <span style="display:inline-flex;align-items:center;gap:3px;">${affImg}<span>${en.tier.toUpperCase()}</span></span>
          <span>HP ${fmtCompact(en.stats.hp)}</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        state.enemySlots[state.pickerTargetSlot] = en.id;
        if (state.pickerTargetSlot === 0) state.enemyOverrides = {};
        closePicker();
        renderEnemyFormation();
        renderSquadSlots();
        initInteractiveBattle();
        scheduleStageReload();
        runSimulation();
      });
      frag.appendChild(btn);
    }
    if (list.length > shown.length) {
      const note = document.createElement("div");
      note.style.cssText = "grid-column:1/-1;text-align:center;font-size:12px;color:var(--text-dim);padding:8px;";
      note.textContent =
        getLang() === "zh"
          ? `共匹配 ${list.length} 种怪物（当前显示前 ${shown.length} 种，输入关键词可精准搜索全部 523 种）`
          : `Showing ${shown.length} of ${list.length} matching monsters — type to narrow search.`;
      frag.appendChild(note);
    }
    els.pickerGrid.appendChild(frag);
  }
}

/* =====================================================================
   Best-Squad Monte Carlo Optimizer Panel
   ===================================================================== */

function renderOptimizerLocks() {
  els.optLockStrip.textContent = "";
  const activeSlots = state.slots.slice(0, state.squadSize);
  for (const sl of activeSlots) {
    const ch = state.charById.get(sl.charId);
    if (!ch) continue;
    const locked = state.lockedOptIds.has(ch.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `lock-pill${locked ? " locked" : ""}`;
    btn.innerHTML = `<span>${locked ? "🔒" : "🔓"}</span>${affIconHtml(ch.afflatus, 13)}<span>${charDisplayName(ch)}</span>`;
    btn.addEventListener("click", () => {
      if (state.lockedOptIds.has(ch.id)) state.lockedOptIds.delete(ch.id);
      else if (state.lockedOptIds.size < state.squadSize - 1) state.lockedOptIds.add(ch.id);
      else showToast(getLang() === "zh" ? "至少留 1 个自由槽位用于寻优" : "Leave at least 1 open slot to optimize");
      renderOptimizerLocks();
    });
    els.optLockStrip.appendChild(btn);
  }
}

async function runBestSquadOptimizer() {
  if (state.isOptimizing) return;
  state.isOptimizing = true;
  els.runOptBtn.disabled = true;
  els.runOptBtn.textContent = t("simOptRunningBtn");
  els.optProgressTrack.classList.add("active");
  els.optProgressFill.style.width = "6%";

  const enemies = getEffectiveEnemies();
  const pVal = Number(els.optPortraySelect.value) || 0;
  const rVal = pVal >= 5 ? 15 : 10;

  try {
    const res = await optimizeBestSquadAsync({
      allCharacters: state.characters,
      allPsychubes: state.psychubes,
      enemies,
      lockedCharIds: [...state.lockedOptIds],
      squadSize: state.squadSize,
      turns: state.turns,
      policy: state.policy,
      afflatusFilter: els.optAffSelect.value,
      requireSustain: els.optRequireSustain.checked,
      goal: els.optGoalSelect.value,
      resonance: rVal,
      portray: pVal,
      seed: state.seed,
      onProgress: (p) => {
        els.optProgressFill.style.width = `${Math.round(p * 100)}%`;
      },
    });
    renderOptimizerResults(res, pVal, rVal);
  } finally {
    state.isOptimizing = false;
    els.runOptBtn.disabled = false;
    els.runOptBtn.textContent = t("simOptRunBtn");
    setTimeout(() => {
      els.optProgressTrack.classList.remove("active");
      els.optProgressFill.style.width = "0%";
    }, 220);
  }
}

function renderOptimizerResults(res, portrayVal, resVal) {
  const lang = getLang();
  els.optResults.textContent = "";
  if (!res.topSquads.length) {
    els.optResults.textContent = lang === "zh" ? "当前筛选条件下未找到有效配队。" : "No matching squads found.";
    return;
  }

  res.topSquads.forEach((sq, idx) => {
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
    const tagsHtml = sq.tags.map((tg) => `<span class="mini-pill">${tg}</span>`).join("");

    card.innerHTML = `
      <div class="opt-card-top">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="opt-rank-badge">#${idx + 1} BEST</span>
          ${tagsHtml}
        </div>
        <button class="btn active js-apply-opt" type="button">${t("simOptApplyBtn")}</button>
      </div>
      <div class="opt-members-row">${membersHtml}</div>
      <div class="opt-metrics">
        <span>Mean <strong style="color:var(--accent);">${fmtCompact(sq.mean)}</strong></span>
        <span>DPT ${fmtCompact(sq.meanDpt)}</span>
        <span>P10–P90 ${fmtCompact(sq.p10)}–${fmtCompact(sq.p90)}</span>
        <span>${lang === "zh" ? "斩杀" : "Clear"} ${(sq.clearRate * 100).toFixed(0)}%</span>
        <span>${lang === "zh" ? "存活" : "Survive"} ${(sq.survivalRate * 100).toFixed(0)}%</span>
      </div>
    `;

    card.querySelector(".js-apply-opt").addEventListener("click", () => {
      state.activePresetId = null;
      state.squadSize = sq.memberIds.length;
      state.slots = sq.memberIds.map((cid, mi) =>
        makeDefaultSlot(cid, {
          psychubeId: sq.psychubeIds[mi],
          portray: portrayVal,
          resonance: resVal,
        })
      );
      while (state.slots.length < 4) state.slots.push(makeDefaultSlot(state.characters[0].id));
      renderPresets();
      renderSquadSlots();
      renderOptimizerLocks();
      initInteractiveBattle();
      scheduleStageReload();
      runSimulation();
      showToast(lang === "zh" ? `已套用推荐阵容 #${idx + 1}` : `Applied Optimal Squad #${idx + 1}`);
    });
    els.optResults.appendChild(card);
  });
}

/* =====================================================================
   Stage Reload & Monte Carlo Analytics Charts
   ===================================================================== */

function scheduleStageReload() {
  clearTimeout(state.stageReloadTimer);
  state.stageReloadTimer = setTimeout(() => reloadBattleStage(), 70);
}

async function reloadBattleStage() {
  if (!state.stage) return;
  stopDemoPlayback();
  const members = getActiveCombatants();
  const enemies = getEffectiveEnemies();
  await state.stage.loadScene(members, enemies);
  if (state.arenaMode === "play") {
    syncStageFromInteractive();
  }
}

async function runSimulation() {
  if (state.isRunning) return;
  state.isRunning = true;
  els.runSimBtn.disabled = true;
  els.runSimBtn.textContent = t("simRunningBtn");
  els.simProgressTrack.classList.add("active");
  els.simProgressFill.style.width = "8%";

  const members = getActiveCombatants();
  const enemies = getEffectiveEnemies();
  const cfg = {
    members,
    enemies,
    turns: Math.max(3, Math.min(30, Number(state.turns) || 12)),
    policy: state.policy,
    stopOnKill: state.stopOnKill,
    enemyAttacks: state.enemyAttacks,
  };

  try {
    const res = await runMonteCarloAsync(cfg, {
      iterations: state.iterations,
      seed: state.seed,
      onProgress: (p) => {
        els.simProgressFill.style.width = `${Math.round(p * 100)}%`;
      },
    });
    state.lastResult = res;
    renderResults(res);
    if (state.arenaMode === "replay") resetDemoToStart();
  } finally {
    state.isRunning = false;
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
  const sign = pct >= 0 ? "+" : "";
  return ` <span class="${pct >= 0 ? "delta-pos" : "delta-neg"}">(${sign}${pct.toFixed(1)}%)</span>`;
}

function renderResults(res) {
  const base = state.baseline;
  els.kpiMean.innerHTML = `${fmtCompact(res.mean)}${base ? formatDeltaHtml(res.mean, base.mean) : ""}`;
  els.kpiMeanSub.textContent = `P50: ${fmtCompact(res.median)} · N=${res.iterations}`;

  els.kpiDpt.innerHTML = `${fmtCompact(res.meanDpt)}${base ? formatDeltaHtml(res.meanDpt, base.meanDpt) : ""}`;
  els.kpiDptSub.textContent = `σ: ±${fmtCompact(res.stdDev)}`;

  els.kpiRange.textContent = `${fmtCompact(res.p10)} – ${fmtCompact(res.p90)}`;
  els.kpiRangeSub.textContent = `CV: ${(res.cv * 100).toFixed(1)}% · Max ${fmtCompact(res.max)}`;

  els.kpiClear.textContent = `${(res.clearRate * 100).toFixed(1)}%`;
  els.kpiClearSub.textContent = `${t("simKpiSurvive")}: ${(res.survivalRate * 100).toFixed(0)}%${res.avgClearTurn ? ` · T${res.avgClearTurn.toFixed(1)}` : ""}`;

  drawHistogram(res, base);
  drawTurnCurve(res);
  renderBreakdown(res);
  renderBattleLog(res.sampleRun);
}

function prepCanvas(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(300, Math.round(rect.width || 500));
  const h = Math.max(170, Math.round(rect.height || 200));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function drawHistogram(res, baseline) {
  const { ctx, w, h } = prepCanvas(els.histCanvas);
  const pad = { l: 42, r: 14, t: 22, b: 28 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  ctx.strokeStyle = "rgba(219, 180, 104, 0.14)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
  }

  const maxCount = Math.max(1, ...res.bins.map((b) => b.count));
  const barW = plotW / res.bins.length;
  res.bins.forEach((b, i) => {
    const bh = (b.count / maxCount) * plotH;
    const x = pad.l + i * barW + 1;
    const y = pad.t + plotH - bh;
    const mid = (b.start + b.end) * 0.5;
    ctx.fillStyle = mid >= res.p10 && mid <= res.p90 ? "rgba(219, 180, 104, 0.78)" : "rgba(219, 180, 104, 0.28)";
    ctx.fillRect(x, y, Math.max(2, barW - 2), bh);
  });

  const span = Math.max(1, res.max - res.min);
  const xFor = (val) => pad.l + Math.max(0, Math.min(1, (val - res.min) / span)) * plotW;
  const drawMarker = (val, color, label, dashed = false) => {
    const x = xFor(val);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x, pad.t - 4);
    ctx.lineTo(x, pad.t + plotH);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = "600 10px Consolas, monospace";
    ctx.textAlign = x > w - 70 ? "right" : "left";
    ctx.fillText(label, x + (x > w - 70 ? -4 : 4), pad.t + 8);
    ctx.restore();
  };

  drawMarker(res.p10, "#8aa4bf", "P10", true);
  drawMarker(res.mean, "#ffe19c", `MEAN ${fmtCompact(res.mean)}`, false);
  drawMarker(res.p90, "#e37e4f", "P90", true);
  if (baseline && baseline.mean >= res.min && baseline.mean <= res.max) {
    drawMarker(baseline.mean, "#7ee09b", `BASE ${fmtCompact(baseline.mean)}`, true);
  }

  ctx.fillStyle = "#9d9282";
  ctx.font = "10px Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText(fmtCompact(res.min), pad.l, h - 8);
  ctx.textAlign = "center";
  ctx.fillText(fmtCompact(res.median), pad.l + plotW / 2, h - 8);
  ctx.textAlign = "right";
  ctx.fillText(fmtCompact(res.max), w - pad.r, h - 8);
  ctx.fillText(`${Math.round((maxCount / res.iterations) * 100)}%`, pad.l - 6, pad.t + 8);
  ctx.fillText("0%", pad.l - 6, pad.t + plotH);
}

function drawTurnCurve(res) {
  const { ctx, w, h } = prepCanvas(els.turnCanvas);
  const pad = { l: 46, r: 44, t: 18, b: 26 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  const n = res.turnAvgDmg.length;
  const maxTurn = Math.max(1, ...res.turnAvgDmg);
  const maxCum = Math.max(1, ...res.turnAvgCum);

  ctx.strokeStyle = "rgba(219, 180, 104, 0.14)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
  }

  const step = plotW / n;
  for (let i = 0; i < n; i++) {
    const bh = (res.turnAvgDmg[i] / maxTurn) * plotH * 0.88;
    ctx.fillStyle = "rgba(201, 90, 43, 0.56)";
    ctx.fillRect(pad.l + i * step + step * 0.16, pad.t + plotH - bh, Math.max(4, step * 0.68), bh);
  }

  ctx.strokeStyle = "#dbb468";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = pad.l + (i + 0.5) * step;
    const y = pad.t + plotH - (res.turnAvgCum[i] / maxCum) * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.fillStyle = "#ffe5a8";
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.arc(pad.l + (i + 0.5) * step, pad.t + plotH - (res.turnAvgCum[i] / maxCum) * plotH, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#9d9282";
  ctx.font = "10px Consolas, monospace";
  ctx.textAlign = "right";
  ctx.fillText(fmtCompact(maxTurn), pad.l - 6, pad.t + 10);
  ctx.fillText("0", pad.l - 6, pad.t + plotH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#dbb468";
  ctx.fillText(fmtCompact(maxCum), w - pad.r + 5, pad.t + 10);
  ctx.fillStyle = "#9d9282";
  ctx.textAlign = "center";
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
    const affIcon = affIconHtml(m.afflatus, 14);

    row.innerHTML = `
      <div class="bd-head">
        <span class="bd-name">${affIcon}<span>${charDisplayName(m)}</span></span>
        <span class="bd-nums">${fmtCompact(m.meanDmg)} (${(m.share * 100).toFixed(1)}%) · ULT ${m.meanUlts.toFixed(1)} · CR ${(m.critRateObserved * 100).toFixed(0)}%${m.meanHeal > 200 ? ` · +${fmtCompact(m.meanHeal)} HP` : ""}</span>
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

  events.forEach((ev, idx) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "log-row";
    row.dataset.evIdx = String(idx);

    const stars = ev.side === "enemy" ? "ENEMY" : ev.skillSlot === "ult" ? "ULT" : ev.isExtra ? "EXTRA" : "★".repeat(ev.rank || 1);
    const icon = skillIconUrl(ev.skillIcon);
    const actorName = lang === "zh" ? ev.actorNameZh : ev.actorNameEn;
    const dmgCls =
      ev.side === "enemy"
        ? "log-dmg"
        : ev.dmgTotal > 0
          ? ev.isCrit
            ? "log-dmg crit"
            : "log-dmg"
          : "log-dmg buff";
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
        <div class="log-sub">${ev.genesisDmg > 0 ? `+${fmtNum(ev.genesisDmg)} 本源 · ` : ""}Moxie ${ev.moxieAfter}/5${ev.buffs?.length ? ` · ${ev.buffs.join(", ")}` : ""}</div>
      </div>
      <span class="${dmgCls}" style="${ev.side === "enemy" ? "color:#f07862;" : ""}">${dmgText}</span>
    `;
    row.addEventListener("click", () => {
      if (state.arenaMode !== "replay") setArenaMode("replay");
      stopDemoPlayback();
      presentEventAtIndex(idx);
    });
    els.battleLog.appendChild(row);
  });
}

/* =====================================================================
   Replay Controls (Mode B)
   ===================================================================== */

function renderMoxieStrip(moxieArr) {
  const members = getActiveCombatants();
  els.moxieStrip.textContent = "";
  members.forEach((m, idx) => {
    const val = moxieArr[idx] || 0;
    const chip = document.createElement("div");
    chip.className = "moxie-unit";
    const pips = Array.from({ length: 5 }, (_, p) => {
      const cls = p < val ? (val >= 5 ? "moxie-pip filled full" : "moxie-pip filled") : "moxie-pip";
      return `<span class="${cls}"></span>`;
    }).join("");
    chip.innerHTML = `<span>${charDisplayName(m)}</span><span class="moxie-pips">${pips}</span>`;
    els.moxieStrip.appendChild(chip);
  });
}

function resetDemoToStart() {
  stopDemoPlayback();
  state.demoIdx = -1;
  els.arenaTurnBadge.textContent = `TURN 00 / ${String(state.turns).padStart(2, "0")}`;
  els.skillCallout.classList.remove("visible");
  const enemies = getEffectiveEnemies();
  const maxHp = enemies.reduce((s, e) => s + e.stats.hp, 0);
  els.totalEnemyHpBadge.textContent = `ENEMY HP ${fmtCompact(maxHp)} / ${fmtCompact(maxHp)}`;
  renderMoxieStrip(new Array(state.squadSize).fill(0));
  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
}

function presentEventAtIndex(idx) {
  const events = state.lastResult?.sampleRun?.events || [];
  if (!events.length || idx < 0 || idx >= events.length) return;
  state.demoIdx = idx;
  const ev = events[idx];

  els.arenaTurnBadge.textContent = `TURN ${String(ev.turn).padStart(2, "0")} / ${String(state.turns).padStart(2, "0")}`;
  els.totalEnemyHpBadge.textContent = `ENEMY HP ${fmtCompact(ev.enemyHpAfter)} / ${fmtCompact(ev.enemyMaxHp)}`;

  if (ev.snapshotAllies && ev.snapshotEnemies) {
    state.stage?.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
    renderMoxieStrip(ev.snapshotAllies.map((a) => a.moxie));
  }
  showEventCallout(ev);

  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
  const activeRow = els.battleLog.querySelector(`[data-ev-idx="${idx}"]`);
  if (activeRow) {
    activeRow.classList.add("active");
    const targetTop = Math.max(0, activeRow.offsetTop - els.battleLog.offsetTop - els.battleLog.clientHeight * 0.35);
    els.battleLog.scrollTo({ top: targetTop, behavior: "smooth" });
  }
  state.stage?.playAction(ev);
}

function stepDemo() {
  const events = state.lastResult?.sampleRun?.events || [];
  if (!events.length) return;
  presentEventAtIndex(state.demoIdx + 1 >= events.length ? 0 : state.demoIdx + 1);
}

function startDemoPlayback() {
  const events = state.lastResult?.sampleRun?.events || [];
  if (!events.length) return;
  if (state.demoIdx >= events.length - 1) state.demoIdx = -1;
  state.demoPlaying = true;
  els.playDemoBtn.textContent = t("simPauseDemo");
  const tick = () => {
    if (!state.demoPlaying) return;
    const next = state.demoIdx + 1;
    if (next >= events.length) {
      stopDemoPlayback();
      return;
    }
    presentEventAtIndex(next);
    state.demoTimer = setTimeout(tick, Math.round(860 / state.demoSpeed));
  };
  tick();
}

function stopDemoPlayback() {
  state.demoPlaying = false;
  clearTimeout(state.demoTimer);
  els.playDemoBtn.textContent = t("simPlayDemo");
}

/* =====================================================================
   Event Binding & Initialization
   ===================================================================== */

function bindEvents() {
  els.modePlayBtn.addEventListener("click", () => setArenaMode("play"));
  els.modeReplayBtn.addEventListener("click", () => setArenaMode("replay"));
  els.cardSkinSelect.addEventListener("change", (e) => {
    state.cardSkin = e.target.value;
    renderHandDock();
  });

  // Playable Card Battle Controls
  els.moveModeBtn.addEventListener("click", () => {
    if (state.isAnimatingTurn) return;
    state.moveMode = !state.moveMode;
    state.moveSourceIdx = -1;
    renderHandDock();
  });
  els.undoQueueBtn.addEventListener("click", () => {
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn) return;
    for (let i = s.queue.length - 1; i >= 0; i--) {
      if (s.queue[i].type === "card") {
        s.unqueueCard(i);
        break;
      }
    }
    syncStageFromInteractive();
    renderHandDock();
  });
  els.autoQueueBtn.addEventListener("click", () => {
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn || s.status !== "playing") return;
    s.autoFillQueue(state.policy);
    syncStageFromInteractive();
    renderHandDock();
  });
  els.actTurnBtn.addEventListener("click", () => executeInteractiveTurnAnimated());
  els.restartBattleBtn.addEventListener("click", () => initInteractiveBattle());

  // Squad & Enemy Controls
  els.toggleSlot4Btn.addEventListener("click", () => {
    state.squadSize = state.squadSize === 4 ? 3 : 4;
    state.activePresetId = null;
    renderPresets();
    renderSquadSlots();
    renderOptimizerLocks();
    initInteractiveBattle();
    scheduleStageReload();
    runSimulation();
  });
  els.addEnemySlotBtn.addEventListener("click", () => {
    if (state.enemySlots.length >= 4) return;
    state.enemySlots.push(state.enemySlots[0] || state.enemies[0].id);
    renderEnemyFormation();
    renderSquadSlots();
    initInteractiveBattle();
    scheduleStageReload();
    runSimulation();
  });

  const bindEnemyNum = (el, key, scale = 1) => {
    el.addEventListener("change", () => {
      state.enemyOverrides[key] = (Number(el.value) || 0) * scale;
      renderEnemyFormation();
      renderSquadSlots();
      initInteractiveBattle();
      runSimulation();
    });
  };
  els.enemyAffSelect.addEventListener("change", () => {
    state.enemyOverrides.afflatus = els.enemyAffSelect.value;
    renderEnemyFormation();
    renderSquadSlots();
    initInteractiveBattle();
    runSimulation();
  });
  bindEnemyNum(els.enemyHpInput, "hp", 1);
  bindEnemyNum(els.enemyAtkInput, "atk", 1);
  bindEnemyNum(els.enemyDefInput, "def", 1);
  bindEnemyNum(els.enemyMdefInput, "mdef", 1);
  bindEnemyNum(els.enemyCritDefInput, "critDef", 0.01);
  bindEnemyNum(els.enemyDmgRedInput, "dmgRed", 0.01);

  // Optimizer & Monte Carlo Controls
  els.runOptBtn.addEventListener("click", () => runBestSquadOptimizer());
  els.iterSelect.addEventListener("change", () => { state.iterations = Number(els.iterSelect.value) || 1000; });
  els.turnsInput.addEventListener("change", () => {
    state.turns = Math.max(3, Math.min(30, Number(els.turnsInput.value) || 12));
    initInteractiveBattle();
  });
  els.policySelect.addEventListener("change", () => { state.policy = els.policySelect.value; runSimulation(); });
  els.seedInput.addEventListener("change", () => { state.seed = Number(els.seedInput.value) || 1999; });
  els.enemyAttacksCheck.addEventListener("change", () => {
    state.enemyAttacks = Boolean(els.enemyAttacksCheck.checked);
    initInteractiveBattle();
    runSimulation();
  });
  els.stopOnKillCheck.addEventListener("change", () => {
    state.stopOnKill = Boolean(els.stopOnKillCheck.checked);
    runSimulation();
  });
  els.runSimBtn.addEventListener("click", () => runSimulation());

  els.pinBaselineBtn.addEventListener("click", () => {
    if (state.baseline) {
      state.baseline = null;
      els.pinBaselineBtn.textContent = t("simPinBtn");
      els.pinBaselineBtn.classList.remove("active");
    } else if (state.lastResult) {
      state.baseline = { mean: state.lastResult.mean, meanDpt: state.lastResult.meanDpt, p90: state.lastResult.p90 };
      els.pinBaselineBtn.textContent = t("simUnpinBtn");
      els.pinBaselineBtn.classList.add("active");
      showToast(getLang() === "zh" ? "已锁定当前配队作为 A/B 对比基准" : "Pinned A/B baseline");
    }
    if (state.lastResult) renderResults(state.lastResult);
  });

  // Replay Controls
  els.playDemoBtn.addEventListener("click", () => (state.demoPlaying ? stopDemoPlayback() : startDemoPlayback()));
  els.stepDemoBtn.addEventListener("click", () => { stopDemoPlayback(); stepDemo(); });
  els.resetDemoBtn.addEventListener("click", () => resetDemoToStart());
  els.speedDemoBtn.addEventListener("click", () => {
    state.demoSpeed = state.demoSpeed === 1 ? 2 : 1;
    els.speedDemoBtn.textContent = `${state.demoSpeed}×`;
  });

  // Picker Modal Close
  els.pickerCloseBtn.addEventListener("click", closePicker);
  els.pickerModal.addEventListener("click", (e) => {
    if (e.target === els.pickerModal) closePicker();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePicker();
  });

  window.addEventListener("resize", () => {
    if (state.lastResult) {
      drawHistogram(state.lastResult, state.baseline);
      drawTurnCurve(state.lastResult);
    }
  });
}

async function init() {
  applyStaticI18n();
  bindLangToggle(() => {
    renderPresets();
    renderEnemyFormation();
    renderSquadSlots();
    renderOptimizerLocks();
    renderHandDock();
    if (state.lastResult) renderResults(state.lastResult);
  });
  bindEvents();

  state.stage = new BattleStage(els.battleViewport, els.battleFxLayer, els.battleVfxCanvas, {
    onStatus: (status, info) => {
      const lang = getLang();
      if (status === "loading") {
        els.arenaStageStatus.textContent = lang === "zh" ? "正在加载真实 Spine 战斗模型..." : "Loading Spine battle models...";
      } else if (status === "ready") {
        const a = info?.alliesLoaded ?? 0;
        const e = info?.enemiesLoaded ?? 0;
        els.arenaStageStatus.textContent =
          lang === "zh"
            ? `敌方(左) ${e}/${state.enemySlots.length} · 己方(右) ${a}/${state.squadSize}`
            : `Enemies(L) ${e}/${state.enemySlots.length} · Squad(R) ${a}/${state.squadSize}`;
        if (state.arenaMode === "play") syncStageFromInteractive();
      }
    },
    onSelectEnemy: (idx) => {
      state.battleSession?.setSelectedEnemy(idx);
    },
  });

  const [charsData, psyData, enemyData, presetData] = await Promise.all([
    fetch("registry/v1/combat/characters.json").then((r) => r.json()),
    fetch("registry/v1/combat/psychubes.json").then((r) => r.json()),
    fetch("registry/v1/combat/enemies.json").then((r) => r.json()),
    fetch("registry/v1/combat/presets.json").then((r) => r.json()),
  ]);

  state.characters = charsData.characters || [];
  state.charById = new Map(state.characters.map((c) => [c.id, c]));
  state.psychubes = psyData.psychubes || [];
  state.psychById = new Map(state.psychubes.map((p) => [p.id, p]));
  state.enemies = enemyData.enemies || [];
  state.enemyById = new Map(state.enemies.map((e) => [e.id, e]));
  state.presets = presetData.presets || [];

  state.enemySlots = [state.enemies[0]?.id];

  const urlChar = new URLSearchParams(window.location.search).get("char");
  if (urlChar && state.charById.has(urlChar)) {
    const basePreset = state.presets[0];
    const ids = [urlChar, ...(basePreset?.memberIds || []).filter((id) => id !== urlChar)].slice(0, 4);
    state.squadSize = Math.min(4, Math.max(3, ids.length));
    state.slots = ids.map((cid) => makeDefaultSlot(cid));
    renderPresets();
    renderEnemyFormation();
    renderSquadSlots();
    renderOptimizerLocks();
    initInteractiveBattle();
    reloadBattleStage();
    runSimulation();
  } else if (state.presets.length) {
    applyPreset(state.presets[0].id);
  }
}

init().catch((err) => {
  console.error(err);
  els.arenaStageStatus.textContent = `Init error: ${err.message}`;
});
