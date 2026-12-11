// Dedicated Full-Screen Reverse: 1999 Live Battle Arena Controller (Pure Vanilla ES Module)
// Loads the active squad & enemy formation saved by simulator.html (with safe preset fallback),
// runs full-duration official Spine skill & ultimate animations, cinema camera, auto-battle,
// drag-to-merge card hand, slide-out battle log, and Monte Carlo Replay playback.

import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import {
  buildMemberCombatant,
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

  arenaMode: "play", // "play" | "replay"
  speed: 1,
  sfxEnabled: false,
  autoBattle: false,

  battleSession: null,
  isAnimatingTurn: false,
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
  modePlayBtn: document.getElementById("modePlayBtn"),
  modeReplayBtn: document.getElementById("modeReplayBtn"),
  arenaTurnBadge: document.getElementById("arenaTurnBadge"),
  arenaStageStatus: document.getElementById("arenaStageStatus"),
  speedSegGroup: document.getElementById("speedSegGroup"),
  totalEnemyHpBadge: document.getElementById("totalEnemyHpBadge"),
  totalEnemyHpFill: document.getElementById("totalEnemyHpFill"),
  liveDmgCounter: document.getElementById("liveDmgCounter"),
  autoBattleBtn: document.getElementById("autoBattleBtn"),
  sceneSegGroup: document.getElementById("sceneSegGroup"),
  cardSkinSegGroup: document.getElementById("cardSkinSegGroup"),
  sfxToggleBtn: document.getElementById("sfxToggleBtn"),
  logDrawerToggleBtn: document.getElementById("logDrawerToggleBtn"),
  closeLogDrawerBtn: document.getElementById("closeLogDrawerBtn"),
  battleLogDrawer: document.getElementById("battleLogDrawer"),
  battleLog: document.getElementById("battleLog"),
  skipAnimBtn: document.getElementById("skipAnimBtn"),

  battleViewport: document.getElementById("battleViewport"),
  battleVfxCanvas: document.getElementById("battleVfxCanvas"),
  battleFxLayer: document.getElementById("battleFxLayer"),
  skillCallout: document.getElementById("skillCallout"),
  calloutImg: document.getElementById("calloutImg"),
  calloutHead: document.getElementById("calloutHead"),
  calloutName: document.getElementById("calloutName"),
  calloutSub: document.getElementById("calloutSub"),

  cardHoverTip: document.getElementById("cardHoverTip"),
  hoverTipTitle: document.getElementById("hoverTipTitle"),
  hoverTipMeta: document.getElementById("hoverTipMeta"),
  hoverTipQuote: document.getElementById("hoverTipQuote"),
  hoverTipDesc: document.getElementById("hoverTipDesc"),

  battleResultOverlay: document.getElementById("battleResultOverlay"),
  resultEyebrow: document.getElementById("resultEyebrow"),
  resultTitle: document.getElementById("resultTitle"),
  resultSummaryLine: document.getElementById("resultSummaryLine"),
  resultBreakdown: document.getElementById("resultBreakdown"),
  resultAgainBtn: document.getElementById("resultAgainBtn"),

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
  moxieStrip: document.getElementById("moxieStrip"),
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
  els.totalEnemyHpBadge.textContent = `ENEMY HP ${fmtCompact(curHp)} / ${fmtCompact(maxHp)}`;
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (curHp / maxHp) * 100)) : 0;
  els.totalEnemyHpFill.style.width = `${pct.toFixed(1)}%`;
  els.liveDmgCounter.textContent = `${t("battleTotalDmg")} ${fmtNum(totalDmg)}`;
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
    squadSize = pr ? Math.min(4, pr.memberIds.length) : 4;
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
  els.modePlayBtn.classList.toggle("active", mode === "play");
  els.modeReplayBtn.classList.toggle("active", mode === "replay");
  els.playHandDock.style.display = mode === "play" ? "" : "none";
  els.replayControlsBar.style.display = mode === "replay" ? "" : "none";
  els.autoBattleBtn.style.display = mode === "play" ? "" : "none";
  hideCardHoverTip();
  hideResultOverlay();

  if (mode === "play") {
    stopDemoPlayback();
    if (!state.battleSession) initInteractiveBattle();
    syncStageFromInteractive();
    renderHandDock();
    renderLiveBattleLog(state.battleSession?.allEvents || []);
  } else {
    state.autoBattle = false;
    syncAutoBattleBtn();
    buildReplayTrace();
    resetDemoToStart();
  }
}

function initInteractiveBattle() {
  state.stage?.clearPendingActions();
  state.isAnimatingTurn = false;
  state.moveMode = false;
  state.moveSourceIdx = -1;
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
  renderLiveBattleLog([]);
  state.stage?.showPhaseBanner("ROUND 01", "PLAYER PHASE · 发牌阶段");
}

function syncStageFromInteractive() {
  const s = state.battleSession;
  if (!s) return;
  els.arenaTurnBadge.textContent = `TURN ${String(s.turn).padStart(2, "0")} / ${String(s.maxTurns).padStart(2, "0")}`;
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

function renderHandDock() {
  const s = state.battleSession;
  if (!s) return;
  const lang = getLang();
  els.apLabel.textContent = `AP ${s.apLeft}/${s.apMax}`;
  els.moveModeBtn.classList.toggle("active", state.moveMode);
  els.actTurnBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0;
  els.autoQueueBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;
  els.undoQueueBtn.disabled = state.isAnimatingTurn || s.queue.length === 0;
  els.moveModeBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;

  els.apSlotsRow.textContent = "";
  for (let i = 0; i < s.apMax; i++) {
    const q = s.queue[i];
    const div = document.createElement("div");
    div.className = `ap-slot${q ? " filled" : ""}`;
    if (q) {
      if (q.type === "move") {
        div.innerHTML = `<span class="ap-slot-badge">⇄ 移卡</span>`;
      } else {
        const m = s.members[q.card.memberIdx];
        const sk = m.skills[q.card.slot];
        const icon = skillIconUrl(sk?.icon);
        div.innerHTML = `
          ${icon ? `<img src="${icon}" alt="" onerror="this.style.display='none'">` : ""}
          <span class="ap-slot-badge">${q.card.isUlt ? "ULT" : "★".repeat(q.card.rank)}</span>
        `;
        div.title = `${charDisplayName(m)} · ${sk?.nameZh || ""}`;
        div.addEventListener("click", () => {
          if (state.isAnimatingTurn) return;
          if (s.unqueueCard(i)) {
            state.stage?.sfx.play("card");
            syncStageFromInteractive();
            renderHandDock();
          }
        });
      }
    } else {
      div.innerHTML = `<img src="assets/fight/card-empty.webp" alt="" style="opacity:0.42;object-fit:contain;padding:6px;">`;
    }
    els.apSlotsRow.appendChild(div);
  }

  els.handCardsRow.textContent = "";
  if (s.status !== "playing") {
    const msg = document.createElement("div");
    msg.style.cssText = "color:var(--accent);font-family:var(--font-serif);font-size:16px;padding:28px;";
    msg.textContent =
      s.status === "victory"
        ? lang === "zh"
          ? `战斗胜利！总伤害 ${fmtNum(s.totalDamage)}（共 ${s.turn} 回合）`
          : `Victory! Total DMG ${fmtNum(s.totalDamage)} in ${s.turn} turns`
        : lang === "zh"
          ? `战斗结束（总伤害 ${fmtNum(s.totalDamage)}），点击「重开对局」再战一局。`
          : `Battle ended (Total DMG ${fmtNum(s.totalDamage)}). Click Restart.`;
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
    btn.draggable = true;
    btn.className = `r1999-card rank-${card.rank}${card.isUlt ? " is-ult" : ""}${card.justMerged ? " just-merged" : ""}${state.moveMode && state.moveSourceIdx === idx ? " move-selected" : ""}`;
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
          state.stage?.sfx.play("merge");
          showToast(lang === "zh" ? "拖拽移卡完成 (+1 激情)" : "Moved card (+1 Moxie)");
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
            state.stage?.sfx.play("merge");
            showToast(lang === "zh" ? "移卡完成 (+1 激情)" : "Card moved (+1 Moxie)");
          }
          syncStageFromInteractive();
          renderHandDock();
        }
      } else {
        if (s.apLeft <= 0) {
          showToast(lang === "zh" ? "行动点已满，请点击「开始行动」" : "AP full — click ACT");
          return;
        }
        const beforeLen = s.hand.length;
        s.queueCard(idx);
        const merged = s.hand.length < beforeLen - 1;
        state.stage?.sfx.play(merged ? "merge" : "card");
        syncStageFromInteractive();
        renderHandDock();
      }
    });
    els.handCardsRow.appendChild(btn);
  });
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
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0) return;

  state.isAnimatingTurn = true;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  hideCardHoverTip();
  els.skipAnimBtn.style.display = "";
  renderHandDock();

  const turnEvents = s.executeTurn(true);
  let shownEnemyBanner = false;

  for (const ev of turnEvents) {
    if (ev.side === "enemy" && !shownEnemyBanner) {
      shownEnemyBanner = true;
      state.stage?.showPhaseBanner("ENEMY ACTION", "敌方行动阶段");
      await waitSkippable(Math.round(520 / state.speed));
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
  els.skipAnimBtn.style.display = "none";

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

  if (state.autoBattle && s.status === "playing" && state.arenaMode === "play") {
    setTimeout(() => runAutoTurnIfActive(), 420);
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
  els.autoBattleBtn.textContent = state.autoBattle ? t("battleAutoOn") : t("battleAutoOff");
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
  const icon = ev.side === "enemy" ? "assets/fight/intent-boss.webp" : skillIconUrl(ev.skillIcon);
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
  els.arenaTurnBadge.textContent = `TURN 00 / ${String(state.turns).padStart(2, "0")}`;
  els.skillCallout.classList.remove("visible");
  const maxHp = state.enemiesWave.reduce((s, e) => s + e.stats.hp, 0);
  updateTopEnemyBar(maxHp, maxHp, 0);
  renderMoxieStrip(new Array(state.members.length).fill(0));
}

function presentReplayAtIndex(idx) {
  if (!state.replayEvents.length || idx < 0 || idx >= state.replayEvents.length) return { totalMs: 900 };
  state.demoIdx = idx;
  const ev = state.replayEvents[idx];
  els.arenaTurnBadge.textContent = `TURN ${String(ev.turn).padStart(2, "0")} / ${String(state.turns).padStart(2, "0")}`;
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
  els.modePlayBtn.addEventListener("click", () => setArenaMode("play"));
  els.modeReplayBtn.addEventListener("click", () => setArenaMode("replay"));

  bindSegmented(els.speedSegGroup, "spd", (val) => {
    state.speed = Number(val) || 1;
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
    els.sfxToggleBtn.textContent = state.sfxEnabled ? "🔊" : "🔇";
    els.sfxToggleBtn.classList.toggle("active", state.sfxEnabled);
    if (state.sfxEnabled) state.stage?.sfx.play("card");
  });

  els.autoBattleBtn.addEventListener("click", () => {
    state.autoBattle = !state.autoBattle;
    syncAutoBattleBtn();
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

  els.moveModeBtn.addEventListener("click", () => {
    if (state.isAnimatingTurn) return;
    state.moveMode = !state.moveMode;
    state.moveSourceIdx = -1;
    renderHandDock();
  });
  els.undoQueueBtn.addEventListener("click", () => {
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
        els.arenaStageStatus.textContent = lang === "zh" ? "正在加载全员 Spine 战斗模型..." : "Loading Spine battle sprites...";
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
        showToast(getLang() === "zh" ? `已锁定目标 #${idx + 1}` : `Locked Target #${idx + 1}`);
      }
    },
  });
  state.stage.setScene(state.sceneKey);

  bindEvents();

  const initialMode = new URLSearchParams(window.location.search).get("mode") === "replay" ? "replay" : "play";
  await state.stage.loadScene(state.members, state.enemiesWave, { playBorn: true, speed: 1.3 });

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
