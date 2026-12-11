// Authentic Edge-to-Edge Full-Screen Reverse: 1999 Live Battle Arena Controller
// Matches real in-game UX:
// - Floating Top-Center translucent AP Queue Slots -> AUTO-EXECUTES turn when AP fills!
// - Overhead HP/Afflatus/5-Moxie/Enemy-Intent HUDs + White Target Reticle
// - Bottom-Left Vertin's Tuning ("最初的刻度"): 0-AP Reroll (25) & Rank-Up (50)
// - Bottom-Right floating large Incantation Cards with "克制 Stronger" badge & arched Ultimates
// - Execution Phase hides hand & shows active casting card + full-duration Spine cinema camera!

import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import {
  buildMemberCombatant,
  getAfflatusRelation,
  InteractiveBattleSession,
  runSingleBattle,
} from "./sim-engine.js";
import { BattleStage } from "./sim-stage.js";

const BATTLE_CONFIG_KEY = "ninepets-battle-config-v1";

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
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

const ROMAN = ["", "I", "II", "III"];

const state = {
  characters: [],
  charById: new Map(),
  psychubes: [],
  psychById: new Map(),
  enemies: [],
  enemyById: new Map(),
  presets: [],

  members: [],
  enemiesWave: [],
  turns: 12,
  policy: "smart",
  seed: 1999,
  stopOnKill: false,
  enemyAttacks: true,
  sceneKey: "nightwoods",
  cardSkin: "classic",

  arenaMode: "play",
  speed: 1,
  sfxEnabled: false,
  autoBattle: false,
  tuningEnergy: 50,

  battleSession: null,
  isAnimatingTurn: false,
  autoActTimer: null,
  skipResolver: null,
  moveMode: false,
  moveSourceIdx: -1,
  dragSrcIdx: -1,

  replayEvents: [],
  demoIdx: -1,
  demoPlaying: false,
  demoTimer: null,

  stage: null,
};

const els = {
  arenaTurnBadge: document.getElementById("arenaTurnBadge"),
  arenaStageStatus: document.getElementById("arenaStageStatus"),
  modeTogglePill: document.getElementById("modeTogglePill"),
  bossTopName: document.getElementById("bossTopName"),
  totalEnemyHpBadge: document.getElementById("totalEnemyHpBadge"),
  totalEnemyHpFill: document.getElementById("totalEnemyHpFill"),
  liveDmgCounter: document.getElementById("liveDmgCounter"),

  speedCycleBtn: document.getElementById("speedCycleBtn"),
  speedCycleLbl: document.getElementById("speedCycleLbl"),
  autoBattleBtn: document.getElementById("autoBattleBtn"),
  settingsToggleBtn: document.getElementById("settingsToggleBtn"),
  battleSettingsPop: document.getElementById("battleSettingsPop"),
  sceneSegGroup: document.getElementById("sceneSegGroup"),
  cardSkinSegGroup: document.getElementById("cardSkinSegGroup"),
  sfxToggleBtn: document.getElementById("sfxToggleBtn"),
  restartBattleBtn: document.getElementById("restartBattleBtn"),
  executingBadge: document.getElementById("executingBadge"),
  skipAnimBtn: document.getElementById("skipAnimBtn"),

  logDrawerToggleBtn: document.getElementById("logDrawerToggleBtn"),
  closeLogDrawerBtn: document.getElementById("closeLogDrawerBtn"),
  battleLogDrawer: document.getElementById("battleLogDrawer"),
  battleLog: document.getElementById("battleLog"),

  battleViewport: document.getElementById("battleViewport"),
  battleVfxCanvas: document.getElementById("battleVfxCanvas"),
  battleFxLayer: document.getElementById("battleFxLayer"),

  activeCastCardBox: document.getElementById("activeCastCardBox"),
  calloutImg: document.getElementById("calloutImg"),
  calloutFrame: document.getElementById("calloutFrame"),
  calloutStars: document.getElementById("calloutStars"),
  calloutHead: document.getElementById("calloutHead"),
  calloutName: document.getElementById("calloutName"),
  calloutSub: document.getElementById("calloutSub"),

  cardHoverTip: document.getElementById("cardHoverTip"),
  hoverTipTitle: document.getElementById("hoverTipTitle"),
  hoverTipMeta: document.getElementById("hoverTipMeta"),
  hoverTipQuote: document.getElementById("hoverTipQuote"),
  hoverTipDesc: document.getElementById("hoverTipDesc"),

  apFloatZone: document.getElementById("apFloatZone"),
  apLabel: document.getElementById("apLabel"),
  apSlotsRow: document.getElementById("apSlotsRow"),
  moveModeBtn: document.getElementById("moveModeBtn"),
  undoQueueBtn: document.getElementById("undoQueueBtn"),
  autoQueueBtn: document.getElementById("autoQueueBtn"),
  actTurnBtn: document.getElementById("actTurnBtn"),

  tuningDock: document.getElementById("tuningDock"),
  tuningEnergyBadge: document.getElementById("tuningEnergyBadge"),
  tuningRerollBtn: document.getElementById("tuningRerollBtn"),
  tuningRankUpBtn: document.getElementById("tuningRankUpBtn"),

  playHandDock: document.getElementById("playHandDock"),
  handCardsRow: document.getElementById("handCardsRow"),

  replayControlsBar: document.getElementById("replayControlsBar"),
  playDemoBtn: document.getElementById("playDemoBtn"),
  stepDemoBtn: document.getElementById("stepDemoBtn"),
  resetDemoBtn: document.getElementById("resetDemoBtn"),
  moxieStrip: document.getElementById("moxieStrip"),

  battleResultOverlay: document.getElementById("battleResultOverlay"),
  resultEyebrow: document.getElementById("resultEyebrow"),
  resultTitle: document.getElementById("resultTitle"),
  resultSummaryLine: document.getElementById("resultSummaryLine"),
  resultBreakdown: document.getElementById("resultBreakdown"),
  resultAgainBtn: document.getElementById("resultAgainBtn"),
};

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
  if (!iconFile) return "";
  return `assets/skills/${iconFile.replace(/\.[^.]+$/, "")}.webp`;
}
function charDisplayName(ch) {
  return getLang() === "zh" ? ch.nameZh || ch.nameEn : ch.nameEn || ch.nameZh;
}
function enemyDisplayName(en) {
  return getLang() === "zh" ? en.nameZh || en.nameEn : en.nameEn || en.nameZh;
}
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
        return AFF_ICON_SRC[norm] ? `<img class="aff-icon" src="${AFF_ICON_SRC[norm]}" alt="" width="${size}" height="${size}">` : "";
      })
      .join("");
  }
  return "";
}

function updateTopEnemyBar(curHp, maxHp, totalDmg = 0) {
  const lead = state.enemiesWave[state.battleSession?.selectedEnemyIdx || 0] || state.enemiesWave[0];
  if (lead) {
    els.bossTopName.innerHTML = `${affIconHtml(lead.afflatus, 14)}<span>${enemyDisplayName(lead)}</span>`;
  }
  els.totalEnemyHpBadge.textContent = `${fmtCompact(curHp)} / ${fmtCompact(maxHp)}`;
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (curHp / maxHp) * 100)) : 0;
  els.totalEnemyHpFill.style.width = `${pct.toFixed(1)}%`;
  els.liveDmgCounter.textContent = `DMG ${fmtNum(totalDmg)}`;
}

function renderTuning() {
  els.tuningEnergyBadge.textContent = String(state.tuningEnergy);
  const locked = state.isAnimatingTurn || state.battleSession?.status !== "playing";
  els.tuningRerollBtn.disabled = locked || state.tuningEnergy < 25;
  els.tuningRankUpBtn.disabled = locked || state.tuningEnergy < 50;
}

function addTuningEnergy(delta) {
  state.tuningEnergy = Math.max(0, Math.min(100, state.tuningEnergy + delta));
  renderTuning();
}

function loadConfigOrPreset() {
  let cfg = null;
  try {
    const raw = localStorage.getItem(BATTLE_CONFIG_KEY);
    if (raw) cfg = JSON.parse(raw);
  } catch {
    cfg = null;
  }

  let slots = [];
  let enemySlots = [];
  let enemyOverrides = {};
  let squadSize = 4;

  if (cfg && Array.isArray(cfg.slots) && cfg.slots.length >= 3 && Array.isArray(cfg.enemySlots) && cfg.enemySlots.length >= 1) {
    squadSize = Math.min(4, Math.max(3, Number(cfg.squadSize) || cfg.slots.length));
    slots = cfg.slots.slice(0, squadSize).filter((s) => state.charById.has(s.charId));
    enemySlots = cfg.enemySlots.slice(0, 4).filter((eid) => state.enemyById.has(eid));
    enemyOverrides = cfg.enemyOverrides || {};
    state.turns = Math.max(3, Math.min(30, Number(cfg.turns) || 12));
    state.policy = cfg.policy || "smart";
    state.seed = Number(cfg.seed) || 1999;
    state.stopOnKill = Boolean(cfg.stopOnKill);
    state.enemyAttacks = cfg.enemyAttacks !== false;
    state.sceneKey = cfg.sceneKey || "nightwoods";
    state.cardSkin = cfg.cardSkin || "classic";
  }

  if (slots.length < 3 || !enemySlots.length) {
    const pr = state.presets[0];
    const ids = pr ? pr.memberIds : state.characters.slice(0, 4).map((c) => c.id);
    slots = ids.map((cid) => {
      const ch = state.charById.get(cid) || state.characters[0];
      const recPsy = (ch.recPsychubes || []).find((id) => state.psychById.has(id)) || state.psychubes[0]?.id;
      return {
        charId: ch.id,
        skinId: ch.skins?.[0]?.skinId || "",
        insight: ch.stats?.insight ?? 3,
        psychubeId: recPsy,
        psychubeAmp: 1,
        resonance: 10,
        resProfile: "crit",
        portray: 0,
        euphoriaLevel: 0,
        overrides: { flatAtk: 0, critRate: 0, multScale: 1.0 },
      };
    });
    const e0 = state.enemyById.get(pr?.enemyIds?.[0]) || state.enemies[0];
    enemySlots = [e0.id];
    enemyOverrides = {};
  }

  state.members = slots.map((slot) => {
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    return buildMemberCombatant(slot, ch, psy);
  });

  state.enemiesWave = enemySlots.map((eid, idx) => {
    const base = state.enemyById.get(eid) || state.enemies[0];
    if (idx !== 0) return { ...base, count: 1, stats: { ...base.stats } };
    const critDef = Math.max(0, Number(enemyOverrides.critDef ?? base.stats.critDef));
    return {
      ...base,
      count: 1,
      afflatus: enemyOverrides.afflatus ?? base.afflatus,
      stats: {
        ...base.stats,
        hp: Math.max(10000, Number(enemyOverrides.hp ?? base.stats.hp) || base.stats.hp),
        atk: Math.max(100, Number(enemyOverrides.atk ?? base.stats.atk) || base.stats.atk),
        def: Math.max(0, Number(enemyOverrides.def ?? base.stats.def)),
        mdef: Math.max(0, Number(enemyOverrides.mdef ?? base.stats.mdef)),
        critDef,
        critDmgDef: critDef * 0.5,
        dmgRed: Number(enemyOverrides.dmgRed ?? base.stats.dmgRed),
      },
    };
  });
}

function setArenaMode(mode) {
  state.arenaMode = mode;
  const lang = getLang();
  els.modeTogglePill.textContent =
    mode === "play"
      ? lang === "zh" ? "⚔️ 实操模式 (切回放)" : "⚔️ Play Mode (→Replay)"
      : lang === "zh" ? "🎬 录像回放 (切实操)" : "🎬 Replay (→Play)";
  els.playHandDock.style.display = mode === "play" ? "" : "none";
  els.apFloatZone.style.display = mode === "play" ? "" : "none";
  els.tuningDock.style.display = mode === "play" ? "" : "none";
  els.replayControlsBar.style.display = mode === "replay" ? "flex" : "none";
  hideCardHoverTip();
  hideResultOverlay();

  if (mode === "play") {
    stopDemoPlayback();
    if (!state.battleSession) initInteractiveBattle();
    syncStageFromInteractive();
    renderHandDock();
    renderTuning();
    renderLiveBattleLog(state.battleSession?.allEvents || []);
  } else {
    state.autoBattle = false;
    syncAutoBattleBtn();
    buildReplayTrace();
    resetDemoToStart();
  }
}

function initInteractiveBattle() {
  clearTimeout(state.autoActTimer);
  state.stage?.clearPendingActions();
  state.isAnimatingTurn = false;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  state.tuningEnergy = 50;
  document.body.classList.remove("is-executing");
  els.executingBadge.style.display = "none";
  els.activeCastCardBox.classList.remove("visible");
  hideResultOverlay();

  state.battleSession = new InteractiveBattleSession(
    {
      members: state.members,
      enemies: state.enemiesWave,
      turns: state.turns,
      policy: state.policy,
      stopOnKill: state.stopOnKill,
      enemyAttacks: state.enemyAttacks,
    },
    state.seed + Math.floor(Math.random() * 97)
  );
  syncStageFromInteractive();
  renderHandDock();
  renderTuning();
  renderLiveBattleLog([]);
  state.stage?.showPhaseBanner("ROUND 01", "PLAYER PHASE · 行动阶段");
}

function syncStageFromInteractive() {
  const s = state.battleSession;
  if (!s) return;
  els.arenaTurnBadge.textContent = `Round: ${s.turn}/${s.maxTurns}`;
  const { cur, max } = s.getTotalEnemyHp();
  updateTopEnemyBar(cur, max, s.totalDamage);
  state.stage?.setSelectedEnemy(s.selectedEnemyIdx);
  state.stage?.syncCombatBars(s._snapshotAllies(), s._snapshotEnemies());
}

function showCardHoverTip(member, sk, card, rankInfo) {
  const stars = card.isUlt ? "ULTIMATE · 至终的仪式" : `${"★".repeat(card.rank)} 阶咒语`;
  const multBits = [];
  if (rankInfo.mult > 0) multBits.push(`${Math.round(rankInfo.mult * 100)}%`);
  if (rankInfo.genesisAtk > 0) multBits.push(`+${Math.round(rankInfo.genesisAtk * 100)}% 本源`);
  els.hoverTipTitle.textContent = `${charDisplayName(member)} · ${sk.nameZh}`;
  els.hoverTipMeta.textContent = `${stars}${multBits.length ? ` · ${multBits.join(" ")}` : ""}`;
  els.hoverTipQuote.textContent = sk.descArt ? `“${sk.descArt}”` : "";
  els.hoverTipQuote.style.display = sk.descArt ? "" : "none";
  els.hoverTipDesc.textContent = rankInfo.descZh || "";
  els.cardHoverTip.classList.add("visible");
  els.cardHoverTip.setAttribute("aria-hidden", "false");
}

function hideCardHoverTip() {
  els.cardHoverTip.classList.remove("visible");
  els.cardHoverTip.setAttribute("aria-hidden", "true");
}

function kindFooterLabel(kind, rank, isUlt) {
  const lang = getLang();
  if (isUlt) return lang === "zh" ? "至终的仪式" : "Ultimate";
  const rStr = ROMAN[rank] || "I";
  if (lang === "zh") {
    const map = { attack: "攻击", buff: "增益", debuff: "减益", heal: "治疗", counter: "反制", channel: "吟诵" };
    return `${map[kind] || "攻击"} ${rStr}`;
  }
  const mapEn = { attack: "Attack", buff: "Buff", debuff: "Debuff", heal: "Heal", counter: "Counter", channel: "Channel" };
  return `${mapEn[kind] || "Attack"} ${rStr}`;
}

function renderHandDock() {
  const s = state.battleSession;
  if (!s) return;
  const lang = getLang();
  const targetEnemy = s.enemies[s.selectedEnemyIdx] || s.enemies[0];

  els.apLabel.textContent = `AP ${s.apLeft}/${s.apMax}`;
  els.moveModeBtn.classList.toggle("active", state.moveMode);
  els.actTurnBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0;
  els.autoQueueBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;
  els.undoQueueBtn.disabled = state.isAnimatingTurn || s.queue.length === 0;
  els.moveModeBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;

  // Top-Center Floating AP Queue Slots (exact Reverse: 1999 translucent eye-watermark cards!)
  els.apSlotsRow.textContent = "";
  for (let i = 0; i < s.apMax; i++) {
    const q = s.queue[i];
    const div = document.createElement("div");
    div.className = `ap-float-slot${q ? " filled" : ""}`;
    if (q) {
      if (q.type === "move") {
        div.innerHTML = `<span class="ap-slot-badge">⇄ 移卡</span>`;
      } else {
        const m = s.members[q.card.memberIdx];
        const sk = m.skills[q.card.slot];
        const icon = skillIconUrl(sk?.icon);
        div.innerHTML = `
          ${icon ? `<img class="ap-slot-art" src="${icon}" alt="" onerror="this.style.display='none'">` : ""}
          <img class="ap-slot-owner" src="${m.thumb}" alt="">
          <span class="ap-slot-badge">${q.card.isUlt ? "ULT" : "★".repeat(q.card.rank)}</span>
        `;
        div.title = `${charDisplayName(m)} · ${sk?.nameZh || ""} (${lang === "zh" ? "点击撤回" : "Click to cancel"})`;
        div.addEventListener("click", () => {
          if (state.isAnimatingTurn) return;
          clearTimeout(state.autoActTimer);
          if (s.unqueueCard(i)) {
            state.stage?.sfx.play("card");
            syncStageFromInteractive();
            renderHandDock();
          }
        });
      }
    } else {
      div.innerHTML = `<img class="ap-slot-empty-img" src="assets/fight/card-empty.webp" alt="">`;
    }
    els.apSlotsRow.appendChild(div);
  }

  // Bottom-Right Floating Large Incantation Hand!
  els.handCardsRow.textContent = "";
  if (s.status !== "playing") return;

  const ultFrameSrc = CARD_ULT_FRAME[state.cardSkin] || CARD_ULT_FRAME.classic;
  // Sort visually like Reverse: 1999 (normal cards left-to-right, Ultimates perched on the far right!)
  const indexedHand = s.hand.map((card, idx) => ({ card, idx }));
  indexedHand.sort((a, b) => (a.card.isUlt ? 1 : 0) - (b.card.isUlt ? 1 : 0) || a.idx - b.idx);

  for (const { card, idx } of indexedHand) {
    const m = s.members[card.memberIdx];
    const sk = m.skills[card.slot];
    if (!sk) continue;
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
      : [1, 2, 3]
          .map((n) => `<img src="assets/fight/star-gold.webp" alt="" class="${n <= card.rank ? "star-on" : "star-dim"}">`)
          .join("");

    const affRel = sk.kind === "attack" && targetEnemy ? getAfflatusRelation(m.afflatus, targetEnemy.afflatus) : null;
    const advBadge =
      affRel?.state === "strong"
        ? `<span class="card-stronger-tag">${lang === "zh" ? "克制" : "Stronger"}</span>`
        : affRel?.state === "weak"
          ? `<span class="card-weaker-tag">${lang === "zh" ? "弱势" : "Weaker"}</span>`
          : "";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.draggable = true;
    btn.className = `r1999-card r1999-card-lg rank-${card.rank}${card.isUlt ? " is-ult" : ""}${card.justMerged ? " just-merged" : ""}${state.moveMode && state.moveSourceIdx === idx ? " move-selected" : ""}`;
    btn.innerHTML = `
      ${!card.isUlt ? `<img class="r1999-card-bg" src="${frameSrc}" alt="">` : ""}
      ${icon ? `<img class="r1999-card-art" src="${icon}" alt="" onerror="this.style.display='none'">` : `<div class="r1999-card-art"></div>`}
      ${card.isUlt ? `<img class="r1999-card-frame-overlay" src="${frameSrc}" alt="">` : ""}
      <div class="r1999-card-stars">${starImg}</div>
      <img class="r1999-card-owner" src="${m.thumb}" alt="">
      ${advBadge}
      <div class="r1999-card-footer r1999-card-footer-official">
        <div class="r1999-card-foot-cat"><img src="${typeSrc}" alt=""><span>${kindFooterLabel(sk.kind, card.rank, card.isUlt)}</span></div>
        <div class="r1999-card-title">${sk.nameZh}</div>
      </div>
    `;

    btn.addEventListener("mouseenter", () => showCardHoverTip(m, sk, card, rankInfo));
    btn.addEventListener("mouseleave", hideCardHoverTip);

    btn.addEventListener("dragstart", () => {
      state.dragSrcIdx = idx;
      hideCardHoverTip();
    });
    btn.addEventListener("dragover", (e) => {
      if (state.dragSrcIdx >= 0 && state.dragSrcIdx !== idx) {
        e.preventDefault();
        btn.classList.add("drag-over");
      }
    });
    btn.addEventListener("dragleave", () => btn.classList.remove("drag-over"));
    btn.addEventListener("drop", (e) => {
      e.preventDefault();
      btn.classList.remove("drag-over");
      if (state.dragSrcIdx >= 0 && state.dragSrcIdx !== idx && !state.isAnimatingTurn) {
        const ok = s.moveCard(state.dragSrcIdx, idx);
        state.dragSrcIdx = -1;
        if (ok) {
          addTuningEnergy(15);
          state.stage?.sfx.play("merge");
          showToast(lang === "zh" ? "拖拽移卡完成 (+1 激情 · +15 刻度)" : "Moved card (+1 Moxie · +15 Tuning)");
          maybeAutoExecuteOnFullAp();
        }
        syncStageFromInteractive();
        renderHandDock();
      }
    });

    btn.addEventListener("click", () => {
      hideCardHoverTip();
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
          if (ok) {
            addTuningEnergy(15);
            state.stage?.sfx.play("merge");
            showToast(lang === "zh" ? "移卡完成 (+1 激情)" : "Card moved (+1 Moxie)");
            maybeAutoExecuteOnFullAp();
          }
          syncStageFromInteractive();
          renderHandDock();
        }
      } else {
        if (s.apLeft <= 0) return;
        const beforeLen = s.hand.length;
        s.queueCard(idx);
        const merged = s.hand.length < beforeLen - 1;
        addTuningEnergy(merged ? 20 : 10);
        state.stage?.sfx.play(merged ? "merge" : "card");
        syncStageFromInteractive();
        renderHandDock();
        maybeAutoExecuteOnFullAp();
      }
    });
    els.handCardsRow.appendChild(btn);
  }
}

/**
 * Exact Reverse: 1999 UX: as soon as all AP slots are filled, automatically execute the turn!
 */
function maybeAutoExecuteOnFullAp() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing") return;
  if (s.apLeft === 0 && s.queue.length > 0) {
    clearTimeout(state.autoActTimer);
    state.autoActTimer = setTimeout(() => {
      if (state.battleSession?.apLeft === 0 && !state.isAnimatingTurn) {
        executeInteractiveTurnAnimated();
      }
    }, 340);
  }
}

function waitSkippable(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      state.skipResolver = null;
      resolve();
    }, ms);
    state.skipResolver = () => {
      clearTimeout(timer);
      state.skipResolver = null;
      resolve();
    };
  });
}

async function executeInteractiveTurnAnimated() {
  clearTimeout(state.autoActTimer);
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0) return;

  state.isAnimatingTurn = true;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  hideCardHoverTip();
  document.body.classList.add("is-executing");
  els.executingBadge.style.display = "flex";
  renderHandDock();
  renderTuning();

  const turnEvents = s.executeTurn(true);
  let shownEnemyBanner = false;

  for (const ev of turnEvents) {
    if (ev.side === "enemy" && !shownEnemyBanner) {
      shownEnemyBanner = true;
      state.stage?.showPhaseBanner("ENEMY ACTION", "敌方行动阶段");
      await waitSkippable(Math.round(480 / state.speed));
    }
    showEventCallout(ev);
    const timing = state.stage?.playAction(ev, state.speed) || { totalMs: 1200, impactMs: 520 };
    const impactSyncTimer = setTimeout(() => {
      if (ev.snapshotAllies && ev.snapshotEnemies) {
        state.stage?.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
      }
      updateTopEnemyBar(ev.enemyHpAfter, ev.enemyMaxHp, s.totalDamage);
    }, timing.impactMs);

    await waitSkippable(timing.totalMs);
    clearTimeout(impactSyncTimer);
    if (ev.snapshotAllies && ev.snapshotEnemies) {
      state.stage?.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
    }
    updateTopEnemyBar(ev.enemyHpAfter, ev.enemyMaxHp, s.totalDamage);
  }

  renderLiveBattleLog(s.allEvents);
  document.body.classList.remove("is-executing");
  els.executingBadge.style.display = "none";
  els.activeCastCardBox.classList.remove("visible");

  if (s.status === "playing") {
    s.startNextTurn();
    state.stage?.showPhaseBanner(`ROUND ${String(s.turn).padStart(2, "0")}`, "PLAYER PHASE · 发牌阶段");
  } else {
    state.autoBattle = false;
    syncAutoBattleBtn();
    showResultOverlay(s);
  }

  state.isAnimatingTurn = false;
  syncStageFromInteractive();
  renderHandDock();
  renderTuning();

  if (state.autoBattle && s.status === "playing" && state.arenaMode === "play") {
    setTimeout(() => runAutoTurnIfActive(), 380);
  }
}

function runAutoTurnIfActive() {
  const s = state.battleSession;
  if (!state.autoBattle || state.arenaMode !== "play" || state.isAnimatingTurn || !s || s.status !== "playing") return;
  s.autoFillQueue(state.policy);
  renderHandDock();
  if (s.queue.length > 0) {
    setTimeout(() => {
      if (state.autoBattle && state.arenaMode === "play" && !state.isAnimatingTurn) {
        executeInteractiveTurnAnimated();
      }
    }, 260);
  }
}

function syncAutoBattleBtn() {
  els.autoBattleBtn.classList.toggle("active", state.autoBattle);
}

/* =====================================================================
   Vertin's Tuning Skills ("最初的刻度" — 0 AP!)
   ===================================================================== */

function useTuningReroll() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing" || state.tuningEnergy < 25) return;
  const ults = s.hand.filter((c) => c.isUlt);
  const normals = s.hand.filter((c) => !c.isUlt);
  if (!normals.length) return;

  const living = [];
  for (let i = 0; i < s.members.length; i++) {
    if (s.allyStates[i].hp > 0) living.push(i);
  }
  if (!living.length) return;

  const fresh = normals.map(() => {
    const mIdx = living[Math.floor(Math.random() * living.length)];
    const slot = Math.random() < 0.5 ? "s1" : "s2";
    return { uid: s.uidCounter++, memberIdx: mIdx, slot, rank: 1, isUlt: false };
  });
  s.hand = [...ults, ...fresh];
  // Trigger auto-merge via harmless queue/merge helper
  for (let pass = 0; pass < 4; pass++) {
    let merged = false;
    for (let i = 0; i < s.hand.length - 1; i++) {
      const a = s.hand[i];
      const b = s.hand[i + 1];
      if (!a.isUlt && !b.isUlt && a.memberIdx === b.memberIdx && a.slot === b.slot && a.rank === b.rank && a.rank < 3) {
        a.rank += 1;
        a.justMerged = true;
        s.hand.splice(i + 1, 1);
        if (s.allyStates[a.memberIdx].hp > 0) {
          s.allyStates[a.memberIdx].moxie = Math.min(5, s.allyStates[a.memberIdx].moxie + 1);
        }
        merged = true;
        break;
      }
    }
    if (!merged) break;
  }

  addTuningEnergy(-25);
  state.stage?.sfx.play("merge");
  showToast(getLang() === "zh" ? "最初的刻度 · 已重洗普通咒语 (0 AP)" : "First Melody · Redrew incantations (0 AP)");
  syncStageFromInteractive();
  renderHandDock();
}

function useTuningRankUp() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing" || state.tuningEnergy < 50) return;
  const cand = s.hand.find((c) => !c.isUlt && c.rank < 3);
  if (!cand) {
    showToast(getLang() === "zh" ? "手牌中没有可升阶的咒语" : "No upgradeable card in hand");
    return;
  }
  cand.rank += 1;
  cand.justMerged = true;
  if (s.allyStates[cand.memberIdx]?.hp > 0) {
    s.allyStates[cand.memberIdx].moxie = Math.min(5, s.allyStates[cand.memberIdx].moxie + 1);
  }
  addTuningEnergy(-50);
  state.stage?.sfx.play("merge");
  showToast(getLang() === "zh" ? "最初的刻度 · 咒语升阶并 +1 激情 (0 AP)" : "First Melody · Card upgraded (+1 Moxie)");
  syncStageFromInteractive();
  renderHandDock();
}

function showResultOverlay(session) {
  const lang = getLang();
  const isWin = session.status === "victory";
  els.resultEyebrow.textContent = isWin ? "OPERATION COMPLETE ▸ ST. PAVLOV" : "BATTLE CONCLUDED";
  els.resultTitle.textContent = isWin ? (lang === "zh" ? "战斗胜利 ✦" : "VICTORY ✦") : (lang === "zh" ? "战斗结束" : "BATTLE ENDED");
  els.resultSummaryLine.textContent =
    lang === "zh"
      ? `累计总伤害 ${fmtNum(session.totalDamage)} · 共经历 ${session.turn} 回合 · 回合均伤 ${fmtNum(session.totalDamage / Math.max(1, session.turn))}`
      : `Total DMG ${fmtNum(session.totalDamage)} · ${session.turn} Turns · DPT ${fmtNum(session.totalDamage / Math.max(1, session.turn))}`;

  const total = Math.max(1, session.totalDamage);
  const rows = session.perMember
    .map((pm, idx) => ({ pm, m: session.members[idx] }))
    .sort((a, b) => b.pm.totalDmg - a.pm.totalDmg);
  const topDmg = Math.max(1, rows[0]?.pm.totalDmg || 1);

  els.resultBreakdown.innerHTML = rows
    .map(({ pm, m }) => {
      const pct = ((pm.totalDmg / total) * 100).toFixed(1);
      const w = ((pm.totalDmg / topDmg) * 100).toFixed(1);
      return `
        <div class="res-bar-row">
          <div class="res-bar-head">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <img src="${m.thumb}" alt="" style="width:24px;height:24px;object-fit:cover;object-position:top;border:1px solid var(--border-strong);">
              ${affIconHtml(m.afflatus, 13)}
              <strong>${charDisplayName(m)}</strong>
            </span>
            <span style="font-family:var(--font-mono);color:var(--accent);">${fmtNum(pm.totalDmg)} (${pct}%)</span>
          </div>
          <div class="res-bar-track"><div class="res-bar-fill" style="width:${w}%"></div></div>
        </div>`;
    })
    .join("");

  els.battleResultOverlay.classList.add("open");
  els.battleResultOverlay.setAttribute("aria-hidden", "false");
}

function hideResultOverlay() {
  els.battleResultOverlay.classList.remove("open");
  els.battleResultOverlay.setAttribute("aria-hidden", "true");
}

function showEventCallout(ev) {
  const lang = getLang();
  const isUlt = ev.skillSlot === "ult";
  const rank = ev.rank || 1;
  const icon = ev.side === "enemy" ? "assets/fight/intent-boss.webp" : skillIconUrl(ev.skillIcon);
  els.calloutImg.src = icon;
  els.calloutImg.style.display = icon ? "" : "none";
  els.calloutImg.onerror = () => { els.calloutImg.style.display = "none"; };

  if (els.calloutFrame) {
    els.calloutFrame.src = isUlt
      ? (CARD_ULT_FRAME[state.cardSkin] || CARD_ULT_FRAME.classic)
      : rank === 3
        ? "assets/fight/card-r3.webp"
        : rank === 2
          ? "assets/fight/card-r2.webp"
          : "assets/fight/card-r1.webp";
  }
  if (els.calloutStars) {
    els.calloutStars.textContent = ev.side === "enemy" ? "ENEMY" : isUlt ? "✦" : "★".repeat(rank);
  }
  els.activeCastCardBox.classList.toggle("is-ult", isUlt);

  const sideTag = ev.side === "enemy" ? (lang === "zh" ? "敌方" : "ENEMY") : "";
  const stars = isUlt ? "ULTIMATE" : ev.isExtra ? "FOLLOW-UP" : "★".repeat(rank);
  els.calloutHead.textContent = `${sideTag ? sideTag + " · " : ""}T${ev.turn} · ${lang === "zh" ? ev.actorNameZh : ev.actorNameEn} · ${stars}`;
  els.calloutName.textContent = ev.skillNameZh;
  els.calloutSub.textContent =
    ev.dmgTotal > 0
      ? `${ev.side === "enemy" ? "-" : ""}${fmtNum(ev.dmgTotal)}${ev.isCrit ? " CRIT" : ""}${ev.genesisDmg > 0 ? ` (+${fmtNum(ev.genesisDmg)} 本源)` : ""}`
      : ev.healTotal > 0
        ? `+${fmtNum(ev.healTotal)} HP`
        : ev.buffs?.join(" / ") || "Support";
  els.activeCastCardBox.classList.add("visible");
}

/* =====================================================================
   Replay Mode & Slide-Out Battle Log
   ===================================================================== */

function buildReplayTrace() {
  const run = runSingleBattle(
    {
      members: state.members,
      enemies: state.enemiesWave,
      turns: state.turns,
      policy: state.policy,
      stopOnKill: state.stopOnKill,
      enemyAttacks: state.enemyAttacks,
    },
    state.seed,
    true
  );
  state.replayEvents = run.events || [];
  renderLiveBattleLog(state.replayEvents, true);
}

function renderLiveBattleLog(events, clickableReplay = false) {
  els.battleLog.textContent = "";
  const lang = getLang();
  events.forEach((ev, idx) => {
    const row = document.createElement(clickableReplay ? "button" : "div");
    if (clickableReplay) row.type = "button";
    row.className = "log-row";
    row.dataset.evIdx = String(idx);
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
    if (clickableReplay) {
      row.addEventListener("click", () => {
        stopDemoPlayback();
        presentReplayAtIndex(idx);
      });
    }
    els.battleLog.appendChild(row);
  });
}

function renderMoxieStrip(moxieArr) {
  els.moxieStrip.textContent = "";
  state.members.forEach((m, idx) => {
    const val = moxieArr[idx] || 0;
    const chip = document.createElement("div");
    chip.className = "moxie-unit";
    const pips = Array.from({ length: 5 }, (_, p) => `<span class="moxie-pip${p < val ? (val >= 5 ? " filled full" : " filled") : ""}"></span>`).join("");
    chip.innerHTML = `<span>${charDisplayName(m)}</span><span class="moxie-pips">${pips}</span>`;
    els.moxieStrip.appendChild(chip);
  });
}

function resetDemoToStart() {
  stopDemoPlayback();
  state.stage?.clearPendingActions();
  state.demoIdx = -1;
  els.arenaTurnBadge.textContent = `Round: 0/${state.turns}`;
  els.activeCastCardBox.classList.remove("visible");
  const maxHp = state.enemiesWave.reduce((s, e) => s + e.stats.hp, 0);
  updateTopEnemyBar(maxHp, maxHp, 0);
  renderMoxieStrip(new Array(state.members.length).fill(0));
}

function presentReplayAtIndex(idx) {
  if (!state.replayEvents.length || idx < 0 || idx >= state.replayEvents.length) return { totalMs: 900 };
  state.demoIdx = idx;
  const ev = state.replayEvents[idx];
  els.arenaTurnBadge.textContent = `Round: ${ev.turn}/${state.turns}`;
  const cumDmg = state.replayEvents.slice(0, idx + 1).reduce((s, x) => s + (x.side === "ally" ? x.dmgTotal : 0), 0);
  showEventCallout(ev);
  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
  const activeRow = els.battleLog.querySelector(`[data-ev-idx="${idx}"]`);
  if (activeRow) {
    activeRow.classList.add("active");
    const targetTop = Math.max(0, activeRow.offsetTop - els.battleLog.offsetTop - els.battleLog.clientHeight * 0.35);
    els.battleLog.scrollTo({ top: targetTop, behavior: "smooth" });
  }
  const timing = state.stage?.playAction(ev, state.speed) || { totalMs: 1200, impactMs: 480 };
  setTimeout(() => {
    if (ev.snapshotAllies && ev.snapshotEnemies) {
      state.stage?.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
      renderMoxieStrip(ev.snapshotAllies.map((a) => a.moxie));
    }
    updateTopEnemyBar(ev.enemyHpAfter, ev.enemyMaxHp, cumDmg);
  }, timing.impactMs);
  return timing;
}

function startDemoPlayback() {
  if (!state.replayEvents.length) buildReplayTrace();
  if (!state.replayEvents.length) return;
  if (state.demoIdx >= state.replayEvents.length - 1) state.demoIdx = -1;
  state.demoPlaying = true;
  els.playDemoBtn.textContent = t("simPauseDemo");
  const tick = () => {
    if (!state.demoPlaying) return;
    const next = state.demoIdx + 1;
    if (next >= state.replayEvents.length) { stopDemoPlayback(); return; }
    const timing = presentReplayAtIndex(next);
    state.demoTimer = setTimeout(tick, Math.max(480, timing.totalMs + 140));
  };
  tick();
}

function stopDemoPlayback() {
  state.demoPlaying = false;
  clearTimeout(state.demoTimer);
  els.playDemoBtn.textContent = t("simPlayDemo");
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

function bindEvents() {
  els.modeTogglePill.addEventListener("click", () => {
    setArenaMode(state.arenaMode === "play" ? "replay" : "play");
  });

  els.speedCycleBtn.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 1.5 : state.speed === 1.5 ? 2 : 1;
    els.speedCycleLbl.textContent = `${state.speed}×`;
    els.speedCycleBtn.classList.toggle("active", state.speed > 1);
  });

  els.settingsToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    els.battleSettingsPop.classList.toggle("open");
    els.settingsToggleBtn.classList.toggle("active", els.battleSettingsPop.classList.contains("open"));
  });
  document.addEventListener("click", (e) => {
    if (!els.battleSettingsPop.contains(e.target) && e.target !== els.settingsToggleBtn) {
      els.battleSettingsPop.classList.remove("open");
      els.settingsToggleBtn.classList.remove("active");
    }
  });

  bindSegmented(els.sceneSegGroup, "scene", (val) => {
    state.sceneKey = val;
    state.stage?.setScene(val);
  });
  bindSegmented(els.cardSkinSegGroup, "cardskin", (val) => {
    state.cardSkin = val;
    renderHandDock();
  });

  els.sfxToggleBtn.addEventListener("click", () => {
    state.sfxEnabled = !state.sfxEnabled;
    state.stage?.setSfxEnabled(state.sfxEnabled);
    els.sfxToggleBtn.textContent = state.sfxEnabled ? "🔊 音效开" : "🔇 音效关";
    els.sfxToggleBtn.classList.toggle("active", state.sfxEnabled);
    if (state.sfxEnabled) state.stage?.sfx.play("card");
  });

  els.autoBattleBtn.addEventListener("click", () => {
    state.autoBattle = !state.autoBattle;
    syncAutoBattleBtn();
    showToast(state.autoBattle ? t("battleAutoOn") : t("battleAutoOff"));
    if (state.autoBattle) runAutoTurnIfActive();
  });

  els.logDrawerToggleBtn.addEventListener("click", () => {
    els.battleLogDrawer.classList.toggle("open");
  });
  els.closeLogDrawerBtn.addEventListener("click", () => {
    els.battleLogDrawer.classList.remove("open");
  });

  els.skipAnimBtn.addEventListener("click", () => {
    if (state.skipResolver) state.skipResolver();
  });

  els.tuningRerollBtn.addEventListener("click", useTuningReroll);
  els.tuningRankUpBtn.addEventListener("click", useTuningRankUp);

  els.moveModeBtn.addEventListener("click", () => {
    if (state.isAnimatingTurn) return;
    state.moveMode = !state.moveMode;
    state.moveSourceIdx = -1;
    renderHandDock();
  });
  els.undoQueueBtn.addEventListener("click", () => {
    clearTimeout(state.autoActTimer);
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn || !s.queue.length) return;
    for (let i = s.queue.length - 1; i >= 0; i--) {
      if (s.queue[i].type === "card") {
        s.unqueueCard(i);
        state.stage?.sfx.play("card");
        break;
      }
    }
    syncStageFromInteractive();
    renderHandDock();
  });
  els.autoQueueBtn.addEventListener("click", () => {
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn) return;
    s.autoFillQueue(state.policy);
    state.stage?.sfx.play("card");
    syncStageFromInteractive();
    renderHandDock();
    maybeAutoExecuteOnFullAp();
  });
  els.actTurnBtn.addEventListener("click", executeInteractiveTurnAnimated);
  els.restartBattleBtn.addEventListener("click", () => {
    state.autoBattle = false;
    syncAutoBattleBtn();
    initInteractiveBattle();
  });
  els.resultAgainBtn.addEventListener("click", () => {
    state.autoBattle = false;
    syncAutoBattleBtn();
    initInteractiveBattle();
  });

  els.playDemoBtn.addEventListener("click", () => {
    if (state.demoPlaying) stopDemoPlayback();
    else startDemoPlayback();
  });
  els.stepDemoBtn.addEventListener("click", () => {
    stopDemoPlayback();
    if (!state.replayEvents.length) buildReplayTrace();
    const next = state.demoIdx + 1 >= state.replayEvents.length ? 0 : state.demoIdx + 1;
    presentReplayAtIndex(next);
  });
  els.resetDemoBtn.addEventListener("click", resetDemoToStart);
}

async function boot() {
  applyStaticI18n();
  bindLangToggle(() => {
    applyStaticI18n();
    syncAutoBattleBtn();
    renderHandDock();
    renderLiveBattleLog(state.arenaMode === "play" ? state.battleSession?.allEvents || [] : state.replayEvents, state.arenaMode === "replay");
  });

  const [charsPayload, psychsPayload, enemiesPayload, presetsPayload] = await Promise.all([
    fetch("registry/v1/combat/characters.json").then((r) => r.json()),
    fetch("registry/v1/combat/psychubes.json").then((r) => r.json()),
    fetch("registry/v1/combat/enemies.json").then((r) => r.json()),
    fetch("registry/v1/combat/presets.json").then((r) => r.json()),
  ]);

  state.characters = charsPayload.characters || [];
  state.charById = new Map(state.characters.map((c) => [c.id, c]));
  state.psychubes = psychsPayload.psychubes || [];
  state.psychById = new Map(state.psychubes.map((p) => [p.id, p]));
  state.enemies = enemiesPayload.enemies || [];
  state.enemyById = new Map(state.enemies.map((e) => [e.id, e]));
  state.presets = presetsPayload.presets || [];

  loadConfigOrPreset();

  for (const btn of els.sceneSegGroup.querySelectorAll("[data-scene]")) {
    btn.classList.toggle("active", btn.dataset.scene === state.sceneKey);
  }
  for (const btn of els.cardSkinSegGroup.querySelectorAll("[data-cardskin]")) {
    btn.classList.toggle("active", btn.dataset.cardskin === state.cardSkin);
  }

  state.stage = new BattleStage(els.battleViewport, els.battleFxLayer, els.battleVfxCanvas, {
    onStatus: (status, info) => {
      const lang = getLang();
      if (status === "loading") {
        els.arenaStageStatus.textContent = lang === "zh" ? "载入 Spine 战斗模型..." : "Loading Spine sprites...";
      } else {
        els.arenaStageStatus.textContent =
          lang === "zh"
            ? `敌方(左) ${info.enemiesLoaded}/${state.enemiesWave.length} · 己方(右) ${info.alliesLoaded}/${state.members.length}`
            : `Enemies(L) ${info.enemiesLoaded}/${state.enemiesWave.length} · Squad(R) ${info.alliesLoaded}/${state.members.length}`;
      }
    },
    onSelectEnemy: (idx) => {
      if (state.battleSession) {
        state.battleSession.selectedEnemyIdx = idx;
        renderHandDock();
        syncStageFromInteractive();
        showToast(getLang() === "zh" ? `已锁定目标 #${idx + 1}` : `Locked Target #${idx + 1}`);
      }
    },
  });
  state.stage.setScene(state.sceneKey);

  bindEvents();

  const initialMode = new URLSearchParams(window.location.search).get("mode") === "replay" ? "replay" : "play";
  await state.stage.loadScene(state.members, state.enemiesWave, { playBorn: true, speed: 1.55 });

  if (initialMode === "replay") {
    setArenaMode("replay");
    startDemoPlayback();
  } else {
    initInteractiveBattle();
  }
}

boot().catch((err) => {
  console.error(err);
  showToast(`Battle stage failed: ${err.message}`);
});
