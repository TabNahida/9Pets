import { combatRoster, distinctSlots } from "./combat-roster.js";
import { previewRoster } from "./aisling-preview.js";
import { skillIconUrl } from "./reslib.js";
// Interactive battle and replay share a single presentation path.
import { focusUltimate, isSkillReel, mountSkillMenu, practiceConfig, skillEvents } from "./skill-reel.js";
import { audioHub } from "./audio-hub.js";
import { battleCues, missingCastVoice } from "./battle-audio.js";
import { resolveTimeline } from "./native-effects.js";
import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import {
  buildMemberCombatant,
  getAfflatusRelation,
  InteractiveBattleSession,
  runSingleBattle,
} from "./sim-engine.js";
import { BattleStage } from "./sim-stage.js";

const BATTLE_CONFIG_KEY = "ninepets-battle-config-v1";
const AUTO_AP_KEY = "ninepets-auto-full-ap";
const showcase = new URLSearchParams(location.search).get("mode") === "showcase";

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
  scenario: null,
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
  skillTimings: {},
  turnOpening: new WeakMap(),
  replayOrigin: null,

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
  demoDeadline: 0,
  pausedRemaining: null,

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
  autoOnFullAp: document.getElementById("autoOnFullAp"),
  turnHint: document.getElementById("turnHint"),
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

  replaySource: document.getElementById("replaySource"),
  replayProgress: document.getElementById("replayProgress"),
  replayControlsBar: document.getElementById("replayControlsBar"),
  playDemoBtn: document.getElementById("playDemoBtn"),
  stepDemoBtn: document.getElementById("stepDemoBtn"),
  nextRitual: document.getElementById("nextRitual"),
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
  const idx = state.arenaMode === "replay" ? state.stage.selectedEnemyIdx : state.battleSession?.selectedEnemyIdx;
  const lead = state.enemiesWave[idx] || state.enemiesWave[0];
  if (lead) {
    els.bossTopName.innerHTML = `${affIconHtml(lead.afflatus, 14)}<span>${enemyDisplayName(lead)}</span>`;
  }
  els.totalEnemyHpBadge.textContent = `${fmtCompact(curHp)} / ${fmtCompact(maxHp)}`;
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (curHp / maxHp) * 100)) : 0;
  els.totalEnemyHpFill.style.width = `${pct.toFixed(1)}%`;
  els.liveDmgCounter.textContent = `DMG ${fmtNum(totalDmg)}`;
}

function renderTuning() {
  const s = state.battleSession;
  const locked = state.isAnimatingTurn || s?.status !== "playing";
  els.tuningEnergyBadge.textContent = String(s?.tuningEnergy ?? 50);
  els.tuningRerollBtn.disabled = locked || s.tuningEnergy < 25;
  els.tuningRankUpBtn.disabled = locked || s.tuningEnergy < 50;
}

function voice(member, type, battleEvent, speed = 1) {
  if (member) audioHub.cue({ heroId: member.id, skinId: member.skinId, type, battleEvent, speed }).catch(() => {});
}

const preloaded = new WeakMap();
function warmCues(ev, cues) {
  for (const {voice, effects} of cues) {
    if (voice) audioHub.warm(voice, "voice", ev);
    for (const id of effects) audioHub.warm(id, "sfx", ev);
  }
}

function warmBattle(ev) {
  if (!ev || ev.side === "enemy" || ev.kind === "dot") return;
  const scene = resolveTimeline(state.stage?._effects?.[ev.actorIdx], ev);
  warmCues(ev,battleCues(scene, ev, audioHub));
  preloaded.set(ev,audioHub.lang);
}

function clearPresentation() {
  audioHub.stopVoice();
  audioHub.stopEvent("sfx");
  state.stage?.clearPendingActions();
  els.activeCastCardBox.classList.remove("visible");
}

function refreshBattleLabels() {
  const zh = getLang() === "zh";
  const replay = state.arenaMode === "replay";
  const ended = state.battleSession && state.battleSession.status !== "playing";
  els.modeTogglePill.textContent = isSkillReel ? (zh ? "切换角色" : "Change role") : !replay ? (zh ? "查看回放" : "Replay")
    : ended ? (zh ? "返回结算" : "Results") : (zh ? "返回实操" : "Back to play");
  els.replaySource.textContent = state.battleSession?.allEvents.length
    ? (zh ? "本局回放" : "Your battle") : isSkillReel && state.members?.length ? charDisplayName(state.members[0]) : showcase ? (zh ? "演出精选" : "Highlights") : (zh ? "自动演示" : "Auto demo");
  els.nextRitual.textContent = zh ? "下个终结技" : "Next ultimate";
  els.stepDemoBtn.textContent = zh ? "单步" : "Step";
  updateReplayControls();
  els.closeLogDrawerBtn.setAttribute("aria-label", zh ? "关闭战斗记录" : "Close battle log");
  els.sfxToggleBtn.textContent = state.sfxEnabled ? (zh ? "合成音效开" : "Synth effects on") : (zh ? "合成音效关" : "Synth effects off");
  els.sfxToggleBtn.setAttribute("aria-pressed", String(state.sfxEnabled));
  document.getElementById("resultReplayBtn").textContent = zh ? "本局回放" : "Replay battle";
  document.getElementById("resetTimings").textContent = zh ? "恢复默认" : "Restore defaults";
  document.getElementById("battleTimings").setAttribute("aria-label", zh ? "导入技能时间配置" : "Import skill timings");
  document.getElementById("timingHelp").textContent = zh
    ? "选择本地 JSON，以技能 ID 或时间轴名称为键，时间单位为毫秒。仅在本页生效，未配置时按动作时长估算。"
    : "Choose a local JSON file keyed by skill ID or timeline. Times are in milliseconds and apply to this page only. Missing timings use the animation duration.";
}

function undoAction(s, index) {
  if (state.isAnimatingTurn || !s.queue[index]) return;
  if (!s.unqueueCard(index)) {
    showToast(getLang() === "zh" ? "后续操作依赖此行动，无法撤回" : "Later actions depend on this move.");
    return;
  }
  clearTimeout(state.autoActTimer);
  state.autoBattle = false;
  syncAutoBattleBtn();
  state.moveSourceIdx = -1;
  state.stage?.sfx.play("card");
  syncStageFromInteractive();
  renderHandDock();
}

function loadConfigOrPreset() {
  let cfg = null;
  try {
    const raw = localStorage.getItem(BATTLE_CONFIG_KEY);
    if (raw) cfg = JSON.parse(raw);
  } catch {
    cfg = null;
  }

  // A shareable highlights reel never overwrites the user's current formation.
  if (isSkillReel) cfg = practiceConfig(state.charById);
  else if (showcase) {
    cfg = {
      slots: ["3066", "3079", "3007"].map(charId => ({ charId, skinId: charId+"01" })),
      enemySlots: ["enemy_dummy_single", "enemy_dummy_aoe"],
      seed:1999, turns:12, enemyAttacks:true
    };
  }
  let slots = [];
  let enemySlots = [];
  let enemyOverrides = {};
  let squadSize = 4;

  const minimum = isSkillReel ? 1 : 3;
  if (cfg && Array.isArray(cfg.slots) && cfg.slots.length >= minimum && Array.isArray(cfg.enemySlots) && cfg.enemySlots.length >= 1) {
    squadSize = Math.min(4, Math.max(3, Number(cfg.squadSize) || cfg.slots.length));
    slots = distinctSlots(cfg.slots.slice(0, squadSize),state.charById);
    enemySlots = cfg.enemySlots.slice(0, 4).filter((eid) => state.enemyById.has(eid));
    enemyOverrides = cfg.enemyOverrides || {};
    state.turns = Math.max(3, Math.min(30, Number(cfg.turns) || 12));
    state.policy = cfg.policy || "smart";
    state.scenario = cfg.scenario || null;
    state.seed = Number.isFinite(Number(cfg.seed)) ? Number(cfg.seed) : 1999;
    state.skillTimings = cfg.skillTimings || {};
    state.stopOnKill = Boolean(cfg.stopOnKill);
    state.enemyAttacks = cfg.enemyAttacks !== false;
    state.sceneKey = cfg.sceneKey || "nightwoods";
    state.cardSkin = cfg.cardSkin || "classic";
  }

  if (slots.length < minimum || !enemySlots.length) {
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
        portray: 0,
        euphoriaLevel: pr?.euphoria?.[cid] ?? 0,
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
  if (state.isAnimatingTurn) return;
  clearTimeout(state.autoActTimer);
  clearPresentation();
  document.body.classList.remove("is-enemy-phase");
  state.arenaMode = mode;
  els.battleFxLayer.inert = mode === "replay";
  toggleLog(false);
  document.body.classList.toggle("is-replaying", mode === "replay");
  els.autoBattleBtn.disabled = mode === "replay";
  audioHub.music("battle");
  refreshBattleLabels();
  els.playHandDock.style.display = mode === "play" ? "" : "none";
  els.apFloatZone.style.display = mode === "play" ? "" : "none";
  els.tuningDock.style.display = mode === "play" ? "" : "none";
  els.replayControlsBar.style.display = mode === "replay" ? "flex" : "none";
  hideCardHoverTip();
  hideResultOverlay();

  if (mode === "play") {
    stopDemoPlayback();
    if (!state.battleSession) return initInteractiveBattle();
    syncStageFromInteractive();
    renderHandDock();
    renderTuning();
    renderLiveBattleLog(state.battleSession?.allEvents || []);
    if (state.battleSession.status !== "playing") showResultOverlay(state.battleSession);
    else maybeAutoExecuteOnFullAp();
  } else {
    state.autoBattle = false;
    syncAutoBattleBtn();
    buildReplayTrace();
    resetDemoToStart();
  }
}

function initInteractiveBattle() {
  clearTimeout(state.autoActTimer);
  state.skipResolver?.();
  clearPresentation();
  state.turnOpening = new WeakMap();
  state.replayEvents = [];
  state.replayOrigin = null;
  state.demoIdx = -1;
  els.modeTogglePill.disabled = false;
  state.isAnimatingTurn = false;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  state.dragSrcIdx = -1;
  els.battleFxLayer.inert = false;
  els.handCardsRow.parentElement.scrollLeft = 0;
  toggleLog(false);
  document.body.classList.remove("is-executing", "is-enemy-phase");
  els.executingBadge.style.display = "none";
  els.activeCastCardBox.classList.remove("visible");
  hideResultOverlay();

  state.battleSession = new InteractiveBattleSession(
    {
      members: state.members,
      enemies: state.enemiesWave,
      scenario: state.scenario,
      turns: state.turns,
      policy: state.policy,
      stopOnKill: state.stopOnKill,
      enemyAttacks: state.enemyAttacks,
    },
    state.seed
  );
  syncStageFromInteractive();
  renderHandDock();
  renderTuning();
  renderLiveBattleLog([]);
  state.stage?.playBornEntrance(1.55);
  audioHub.music("battle");
  voice(state.members[0], 2);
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
  renderTuning();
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

function turnHint(s) {
  if (state.isAnimatingTurn || s.status !== "playing") return "";
  const zh = getLang() === "zh";
  if (state.autoBattle) return zh ? "自动战斗中，点右上方循环箭头停止" : "Auto-battle on. Tap the circular arrows to stop.";
  if (state.moveMode) return state.moveSourceIdx < 0
    ? (zh ? "选择要移动的牌，再点目标位置" : "Pick a card, then tap its destination.")
    : (zh ? "点另一张牌指定位置，或再点原牌取消选择" : "Tap a destination or tap the card again to deselect.");
  if (!s.apLeft && els.autoOnFullAp.checked) return zh ? "队列已满，即将自动执行" : "Queue full. Acting automatically.";
  if (s.queue.length) return zh ? "点上方已选牌撤回，点「开始行动」执行" : "Tap a queued card to undo, or Act to execute.";
  if (s.turn !== 1) return "";
  const scrollable = els.handCardsRow.scrollWidth > els.handCardsRow.parentElement.clientWidth;
  if (scrollable) return zh ? "左右滑动手牌，点选排入队列，每张消耗 1 AP" : "Swipe to browse. Tap to queue for 1 AP.";
  return zh ? "点敌人选目标，点手牌排入队列，每张消耗 1 AP" : "Tap an enemy to target it. Tap cards to queue for 1 AP each.";
}

function renderHandDock() {
  const s = state.battleSession;
  if (!s) return;
  const lang = getLang();
  const targetEnemy = s.enemies[s.selectedEnemyIdx] || s.enemies[0];

  els.apLabel.textContent = `AP ${s.apLeft}/${s.apMax}`;
  els.moveModeBtn.classList.toggle("active", state.moveMode);
  els.moveModeBtn.setAttribute("aria-pressed", String(state.moveMode));
  els.moveModeBtn.textContent = state.moveMode ? (lang === "zh" ? "取消移卡" : "Cancel move") : t("simMoveModeBtn");
  els.actTurnBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0;
  els.autoQueueBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;
  els.undoQueueBtn.disabled = state.isAnimatingTurn || s.queue.length === 0;
  els.moveModeBtn.disabled = state.isAnimatingTurn || s.status !== "playing" || s.apLeft <= 0;

  // Only filled slots are actionable.
  els.apSlotsRow.textContent = "";
  for (let i = 0; i < s.apMax; i++) {
    const q = s.queue[i];
    const div = document.createElement(q ? "button" : "div");
    div.className = `ap-float-slot${q ? " filled" : ""}`;
    if (q) {
      div.type = "button";
      div.disabled = state.isAnimatingTurn;
      div.addEventListener("click", () => undoAction(s, i));
      if (q.type === "move") {
        div.innerHTML = `<span class="ap-slot-badge">⇄ ${lang === "zh" ? "移卡" : "Move"}</span>`;
        div.title = lang === "zh" ? "撤回移卡" : "Undo move";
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
      }
      div.setAttribute("aria-label", div.title);
    } else {
      div.innerHTML = `<img class="ap-slot-empty-img" src="assets/fight/card-empty.webp" alt="">`;
    }
    els.apSlotsRow.appendChild(div);
  }

  // Bottom-Right Floating Large Incantation Hand!
  els.handCardsRow.textContent = "";
  if (s.status !== "playing") {
    els.turnHint.textContent = "";
    return;
  }

  const ultFrameSrc = CARD_ULT_FRAME[state.cardSkin] || CARD_ULT_FRAME.classic;
  // Group ultimates on the right without changing their indices in the session.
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
    btn.disabled = state.isAnimatingTurn || !s.apLeft;
    btn.draggable = !btn.disabled;
    btn.setAttribute("aria-label", `${charDisplayName(m)} · ${sk.nameZh} · ${card.isUlt ? "ULT" : "★".repeat(card.rank)}`);
    if (state.moveMode) btn.setAttribute("aria-pressed", String(state.moveSourceIdx === idx));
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
    btn.addEventListener("dragend", () => { state.dragSrcIdx = -1; });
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
          state.moveMode = false;
          state.moveSourceIdx = -1;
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
        if (!s.queueCard(idx)) return;
        const merged = s.hand.length < beforeLen - 1;
        state.stage?.sfx.play(merged ? "merge" : "card");
        // Selection and cast have separate voice banks. Moving a card and
        // queuing a card automatically must not replay the selection line.
        voice(m, card.isUlt ? 5 : card.rank >= 3 ? 4 : 3, card);
        syncStageFromInteractive();
        renderHandDock();
        maybeAutoExecuteOnFullAp();
      }
    });
    els.handCardsRow.appendChild(btn);
  }
  els.turnHint.textContent = turnHint(s);
}

// Manual selection waits for confirmation unless the player opted in.
function maybeAutoExecuteOnFullAp() {
  const s = state.battleSession;
  if (!els.autoOnFullAp.checked || !s || state.isAnimatingTurn || s.status !== "playing") return;
  if (s.apLeft === 0 && s.queue.length > 0) {
    clearTimeout(state.autoActTimer);
    state.autoActTimer = setTimeout(() => {
      if (els.autoOnFullAp.checked && s === state.battleSession && state.arenaMode === 'play' && s.apLeft === 0 && !state.isAnimatingTurn) {
        executeInteractiveTurnAnimated();
      }
    }, 700);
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
  if (!s || state.arenaMode !== "play" || state.isAnimatingTurn || s.status !== "playing" || s.queue.length === 0) return;

  state.isAnimatingTurn = true;
  els.battleFxLayer.inert = true;
  els.modeTogglePill.disabled = true;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  hideCardHoverTip();
  document.body.classList.add("is-executing");
  els.executingBadge.style.display = "flex";
  renderHandDock();
  renderTuning();

  const opening = snapshot(s);
  const turnEvents = s.executeTurn(true);
  if (turnEvents.length) state.turnOpening.set(turnEvents[0], opening);
  let shownEnemyBanner = false;

  for (const [i, ev] of turnEvents.entries()) {
    if (ev.side === "enemy" && !shownEnemyBanner) {
      shownEnemyBanner = true;
      document.body.classList.add("is-enemy-phase");
      els.activeCastCardBox.classList.remove("visible");
      state.stage?.showPhaseBanner("ENEMY ACTION", "敌方行动阶段");
      await waitSkippable(Math.round(480 / state.speed));
    }
    if (state.battleSession !== s) return;
    const timing = playEvent(ev);
    warmBattle(turnEvents[i+1]);
    await waitSkippable(timing.totalMs);
    if (state.battleSession !== s) return;
    syncEvent(ev);
  }

  document.body.classList.remove("is-enemy-phase");
  els.modeTogglePill.disabled = false;
  renderLiveBattleLog(s.allEvents);
  document.body.classList.remove("is-executing");
  els.executingBadge.style.display = "none";
  els.activeCastCardBox.classList.remove("visible");

  if (s.status === "playing") {
    s.startNextTurn();
    els.handCardsRow.parentElement.scrollLeft = 0;
    els.battleFxLayer.inert = false;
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
    state.autoActTimer = setTimeout(runAutoTurnIfActive, 380);
  }
}

function runAutoTurnIfActive() {
  const s = state.battleSession;
  if (!state.autoBattle || state.arenaMode !== "play" || state.isAnimatingTurn || !s || s.status !== "playing") return;
  state.moveMode = false;
  state.moveSourceIdx = -1;
  s.autoFillQueue(state.policy);
  syncStageFromInteractive();
  renderHandDock();
  if (s.queue.length > 0) {
    clearTimeout(state.autoActTimer);
    state.autoActTimer = setTimeout(() => {
      if (state.autoBattle && state.arenaMode === "play" && !state.isAnimatingTurn) {
        executeInteractiveTurnAnimated();
      }
    }, 260);
  }
}

function syncAutoBattleBtn() {
  els.autoBattleBtn.classList.toggle("active", state.autoBattle);
  els.autoBattleBtn.setAttribute("aria-pressed", String(state.autoBattle));
}

/* =====================================================================
   Vertin's Tuning Skills ("最初的刻度" — 0 AP!)
   ===================================================================== */

function useTuningReroll() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn || !s.rerollHand()) return;
  state.moveSourceIdx = -1;
  state.stage?.sfx.play("merge");
  showToast(getLang() === "zh" ? "已重洗普通咒语" : "Redrew incantations");
  syncStageFromInteractive();
  renderHandDock();
}

function useTuningRankUp() {
  const s = state.battleSession;
  if (!s || state.isAnimatingTurn) return;
  if (!s.rankUpHand()) {
    showToast(getLang() === "zh" ? "手牌中没有可升阶的咒语" : "No upgradeable card in hand");
    return;
  }
  state.moveSourceIdx = -1;
  state.stage?.sfx.play("merge");
  showToast(getLang() === "zh" ? "咒语升阶，激情 +1" : "Rank up, +1 Moxie");
  syncStageFromInteractive();
  renderHandDock();
}

function showResultOverlay(session) {
  audioHub.music("result");
  // Role type 7 is specifically a victory line, including in score trials.
  if (session.status === "victory") voice(session.members.find((m, i) => session.allyStates[i].hp > 0), 7);
  document.getElementById("resultReplayBtn").disabled = !session.allEvents.length;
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
  if (icon) els.calloutImg.src = icon;
  else els.calloutImg.removeAttribute("src");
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
  const stars = isUlt ? "ULTIMATE" : ev.kind === "dot" ? (lang === "zh" ? "持续伤害" : "DoT")
    : ev.isExtra ? (lang === "zh" ? "追击" : "FOLLOW-UP") : "★".repeat(rank);
  els.activeCastCardBox.classList.toggle("is-passive", ev.kind === "dot" || ev.isExtra);
  els.calloutHead.textContent = `${sideTag ? sideTag + " · " : ""}T${ev.turn} · ${lang === "zh" ? ev.actorNameZh : ev.actorNameEn} · ${stars}`;
  els.calloutName.textContent = ev.skillNameZh;
  els.calloutSub.textContent =
    ev.dmgTotal > 0
      ? `${ev.side === "enemy" ? "-" : ""}${fmtNum(ev.dmgTotal)}${ev.isCrit ? " CRIT" : ""}${ev.genesisDmg > 0 ? ` (${lang === "zh" ? "含本源" : "incl. Genesis"} ${fmtNum(ev.genesisDmg)})` : ""}`
      : ev.healTotal > 0
        ? `+${fmtNum(ev.healTotal)} HP`
        : ev.buffs?.join(" / ") || "Support";
  els.activeCastCardBox.classList.add("visible");
}

/* =====================================================================
   Replay Mode & Slide-Out Battle Log
   ===================================================================== */

function snapshot(s) {
  return {
    allies: s._snapshotAllies(),
    enemies: s._snapshotEnemies(),
    target: s.selectedEnemyIdx,
    damage: s.totalDamage,
  };
}

function syncEvent(ev) {
  state.stage.syncCombatBars(ev.snapshotAllies, ev.snapshotEnemies);
  updateTopEnemyBar(ev.enemyHpAfter, ev.enemyMaxHp, ev.cumulativeDamage);
  if (state.arenaMode === "replay") renderMoxieStrip(ev.snapshotAllies.map(a => a.moxie));
}

function playEvent(ev) {
  showEventCallout(ev);
  const speed=state.speed;
  const timing=state.stage.playAction(ev, state.speed, {
    cues: native => {
      const cues=battleCues(native,ev,audioHub);
      // A direct skill preview, jump or opening action has no previous cast
      // to preload the later beats of a multi-part attack.
      if (preloaded.get(ev)!==audioHub.lang) warmCues(ev,cues.filter(c=>c.time>=.2));
      preloaded.delete(ev);
      return cues;
    },
    effect: id => audioHub.playEvent(id,{channel:"sfx",battleEvent:ev,speed}),
    voice: id => {
      if (ev.side === "enemy") return;
      if (id) return audioHub.playEvent(id,{battleEvent:ev,speed});
      // Many follow-ups only have a sound effect. A random type-18 fallback
      // could be the same actor's unrelated ultimate or second incantation.
      if (ev.isExtra || ev.skillSlot==="extra") return;
      const cast = missingCastVoice(ev,audioHub);
      if (cast) return audioHub.playEvent(cast,{battleEvent:ev,speed});
      const type = ev.skillSlot === "ult" ? 5 : ev.rank >= 3 ? 4 : 3;
      voice(state.members[ev.actorIdx], type, ev, speed);
    },
    impact: () => {
      syncEvent(ev);
      if (ev.side !== "enemy") return;
      // Only one voice per impact. A knockout takes precedence over a hit reaction.
      const fallen = ev.results.find(r => r.hpAfter === 0 && r.hpLoss > 0);
      const hit = fallen || ev.results.find(r => r.hpLoss > 0);
      if (hit) voice(state.members[hit.targetIdx], fallen ? 8 : 6, ev, speed);
    },
  });
  if (isSkillReel) updateSkillLanguage();
  return timing;
}

function updateSkillLanguage() {
  const button=document.getElementById("skillChinese");
  if (!button) return;
  const shot=state.stage?._shot;
  const event=state.replayEvents[state.demoIdx];
  const voiced=lang=>battleCues(shot?.native,event,audioHub,lang).some(c=>c.voice) ||
    !!missingCastVoice(event,audioHub,lang);
  button.hidden=!(audioHub.lang!=="zh" && audioHub.settings.voice &&
    voiced("zh") && !voiced(audioHub.lang));
  button.textContent=getLang()==="zh"?"当前配音缺失 · 中文重播":"Voice unavailable · Replay in Chinese";
}

function buildReplayTrace() {
  const session = state.battleSession;
  const live = Boolean(session?.allEvents.length);
  if (live) {
    state.replayEvents = session.allEvents.slice();
    state.replayOrigin = state.turnOpening.get(state.replayEvents[0]);
  } else {
    // An explicitly labelled demo is still available before the first manual turn.
    const config = {
      members: state.members, enemies: state.enemiesWave, turns: state.turns,
      scenario: state.scenario,
      policy: state.policy, stopOnKill: state.stopOnKill, enemyAttacks: state.enemyAttacks,
    };
    state.replayEvents = isSkillReel ? skillEvents(config,state.seed) : runSingleBattle(config, state.seed, true).events;
    state.replayOrigin = snapshot(new InteractiveBattleSession(config, state.seed));
    if (showcase) {
      const seen = new Set();
      state.replayEvents = state.replayEvents.filter((ev,index,all) => {
        const key = ev.side === "enemy" ? "counter" : ev.skillSlot === "ult" ? "ult-"+ev.actorId
          : ev.isExtra ? "follow-up" : ev.dmgTotal > 0 ? ev.dmgType : "";
        if (!key || seen.has(key)) return false;
        seen.add(key);
        const prev=all[index-1];
        if (prev) state.turnOpening.set(ev, {
          allies:prev.snapshotAllies, enemies:prev.snapshotEnemies, target:0, damage:prev.cumulativeDamage
        });
        return true;
      });
    }
  }
  renderLiveBattleLog(state.replayEvents, true);
}

function renderLiveBattleLog(events, clickableReplay = false) {
  els.battleLog.textContent = "";
  const lang = getLang();
  if (!events.length) {
    const empty = document.createElement("p");
    empty.textContent = lang === "zh" ? "完成一个回合后，可在这里查看每次行动。" : "Complete a turn to see its actions here.";
    els.battleLog.appendChild(empty);
  }
  events.forEach((ev, idx) => {
    const row = document.createElement(clickableReplay ? "button" : "div");
    if (clickableReplay) row.type = "button";
    row.className = "log-row";
    row.dataset.evIdx = String(idx);
    const stars = ev.side === "enemy" ? "ENEMY" : ev.kind === "dot" ? "DOT" : ev.skillSlot === "ult" ? "ULT" : ev.isExtra ? "EXTRA" : "★".repeat(ev.rank || 1);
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
    const details = ev.results?.map(r =>
      `#${r.targetIdx + 1} ${fmtNum(r.damage)}${r.isCrit ? " CRIT" : ""}${r.absorbed ? " (" + fmtNum(r.absorbed) + " SH)" : ""}`
    ).join(" · ");
    row.innerHTML = `
      <span class="log-turn" style="${ev.side === "enemy" ? "color:#e86b4a;" : ""}">T${String(ev.turn).padStart(2, "0")}</span>
      ${icon ? `<img class="log-icon" src="${icon}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span class="log-icon"></span>`}
      <div class="log-main">
        <div class="log-title">${actorName} · ${ev.skillNameZh} <span style="color:${ev.side === "enemy" ? "#e86b4a" : "var(--accent)"};font-size:10.5px;">[${stars}]</span></div>
        <div class="log-sub">${details ? details + " · " : ""}Moxie ${ev.moxieAfter}/5</div>
      </div>
      <span class="log-dmg${ev.isCrit ? " crit" : ""}" style="${ev.side === "enemy" ? "color:#f07862;" : ""}">${dmgText}</span>
    `;
    if (clickableReplay) {
      row.addEventListener("click", () => {
        stopDemoPlayback();
        toggleLog(false);
        presentReplayAtIndex(idx);
      });
      row.classList.toggle("active", state.demoIdx === idx);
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
  state.demoIdx = -1;
  stopDemoPlayback();
  clearPresentation();
  const origin = state.replayOrigin;
  state.stage.syncCombatBars(origin.allies, origin.enemies);
  state.stage.setSelectedEnemy(origin.target);
  els.battleLog.querySelector(".active")?.classList.remove("active");
  els.arenaTurnBadge.textContent = `Round: ${state.replayEvents[0]?.turn || 1}/${state.turns}`;
  els.activeCastCardBox.classList.remove("visible");
  const maxHp = origin.enemies.reduce((s, e) => s + e.maxHp, 0);
  const hp = origin.enemies.reduce((s, e) => s + e.hp, 0);
  updateTopEnemyBar(hp, maxHp, origin.damage);
  renderMoxieStrip(origin.allies.map(a => a.moxie));
}

function presentReplayAtIndex(idx) {
  if (!state.replayEvents.length || idx < 0 || idx >= state.replayEvents.length) return { totalMs: 900 };
  state.demoIdx = idx;
  updateReplayControls();
  const ev = state.replayEvents[idx];
  els.arenaTurnBadge.textContent = `Round: ${ev.turn}/${state.turns}`;
  clearPresentation();
  const before = state.turnOpening.get(ev) || (idx === 0 ? state.replayOrigin : null);
  const enemies = before?.enemies || state.replayEvents[idx - 1]?.snapshotEnemies || [];
  const primary = ev.side === "enemy" ? ev.actorIdx : ev.targetIdxs?.[0] ?? before?.target;
  const focus = enemies[primary]?.hp > 0 ? primary : enemies.findIndex(e => e.hp > 0);
  state.stage.setSelectedEnemy(focus);
  if (before) {
    state.stage.syncCombatBars(before.allies, before.enemies);
    const hp = before.enemies.reduce((n, e) => n + e.hp, 0);
    updateTopEnemyBar(hp, ev.enemyMaxHp, before.damage);
    renderMoxieStrip(before.allies.map(a => a.moxie));
  } else {
    syncEvent(state.replayEvents[idx - 1]);
  }
  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
  const activeRow = els.battleLog.querySelector(`[data-ev-idx="${idx}"]`);
  if (activeRow) {
    activeRow.classList.add("active");
    const targetTop = Math.max(0, activeRow.offsetTop - els.battleLog.offsetTop - els.battleLog.clientHeight * 0.35);
    els.battleLog.scrollTo({ top: targetTop, behavior: "smooth" });
  }
  return playEvent(ev);
}

function updateReplayControls() {
  const zh = getLang() === "zh";
  const count = state.replayEvents.length;
  const position = state.demoIdx + 1;
  const ended = count > 0 && position === count && state.pausedRemaining == null;
  for (const b of els.replayControlsBar.querySelectorAll("[data-slot]")) {
    if(state.replayEvents[state.demoIdx]?.skillSlot===b.dataset.slot) b.setAttribute("aria-current","true");
    else b.removeAttribute("aria-current");
  }
  els.replayProgress.textContent = `${position} / ${count}`;
  els.playDemoBtn.disabled = !count;
  els.stepDemoBtn.disabled = !count || position === count;
  els.nextRitual.hidden = !state.replayEvents.some(ev => ev.skillSlot === "ult");
  els.playDemoBtn.textContent = state.demoPlaying ? t("simPauseDemo")
    : ended ? (zh ? "重播" : "Replay") : position ? (zh ? "继续" : "Resume") : (zh ? "播放" : "Play");
  els.playDemoBtn.setAttribute("aria-pressed", String(state.demoPlaying));
}

function startDemoPlayback() {
  if (!state.replayEvents.length) buildReplayTrace();
  if (!state.replayEvents.length) return;
  if (state.pausedRemaining != null) {
    state.demoPlaying = true;
    state.stage.setPaused(false);
    audioHub.pauseAction(false);
    scheduleReplay(state.pausedRemaining);
    state.pausedRemaining = null;
    updateReplayControls();
  } else {
    if (state.demoIdx >= state.replayEvents.length - 1) resetDemoToStart();
    state.demoPlaying = true;
    advanceReplay();
  }
}

function scheduleReplay(ms) {
  state.demoDeadline = performance.now() + ms;
  state.demoTimer = setTimeout(advanceReplay, ms);
}

function advanceReplay() {
  if (!state.demoPlaying) return;
  const next = state.demoIdx + 1;
  if (next >= state.replayEvents.length) { stopDemoPlayback(); return; }
  const timing = presentReplayAtIndex(next);
  warmBattle(state.replayEvents[next+1]);
  scheduleReplay(Math.max(480, timing.totalMs + 140));
}

function stopDemoPlayback(pause = false) {
  state.demoPlaying = false;
  clearTimeout(state.demoTimer);
  state.pausedRemaining = pause ? Math.max(0, state.demoDeadline - performance.now()) : null;
  if (pause) {
    state.stage.setPaused(true);
    audioHub.pauseAction(true);
  }
  updateReplayControls();
}

function toggleLog(open) {
  els.battleLogDrawer.classList.toggle("open", open);
  els.logDrawerToggleBtn.setAttribute("aria-expanded", String(open));
}

function toggleSettings(open) {
  els.battleSettingsPop.classList.toggle("open", open);
  els.settingsToggleBtn.classList.toggle("active", open);
  els.settingsToggleBtn.setAttribute("aria-expanded", String(open));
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
  try { els.autoOnFullAp.checked = localStorage.getItem(AUTO_AP_KEY) === "true"; } catch {}
  els.autoOnFullAp.addEventListener("change", () => {
    try { localStorage.setItem(AUTO_AP_KEY, String(els.autoOnFullAp.checked)); } catch {}
    if (state.arenaMode === "play" && !state.autoBattle) {
      renderHandDock();
      maybeAutoExecuteOnFullAp();
    }
  });
  window.addEventListener("resize", () => {
    if (state.arenaMode === "play" && state.battleSession) els.turnHint.textContent = turnHint(state.battleSession);
  });
  els.modeTogglePill.addEventListener("click", () => {
    if (isSkillReel) return document.getElementById("skillPicker")?.click();
    setArenaMode(state.arenaMode === "play" ? "replay" : "play");
  });

  els.speedCycleBtn.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 1.5 : state.speed === 1.5 ? 2 : 1;
    els.speedCycleLbl.textContent = `${state.speed}×`;
    els.speedCycleBtn.classList.toggle("active", state.speed > 1);
  });

  els.settingsToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSettings(!els.battleSettingsPop.classList.contains("open"));
  });
  document.addEventListener("click", (e) => {
    if (!els.battleSettingsPop.contains(e.target)) toggleSettings(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (els.battleLogDrawer.classList.contains("open")) {
      toggleLog(false);
      els.logDrawerToggleBtn.focus();
    } else if (els.battleSettingsPop.classList.contains("open")) {
      toggleSettings(false);
      els.settingsToggleBtn.focus();
    } else if (state.arenaMode === "play" && state.moveMode) {
      els.moveModeBtn.click();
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

  const timingInput = document.getElementById("battleTimings");
  timingInput.addEventListener("change", async () => {
    const file = timingInput.files?.[0];
    if (!file) return;
    const status = document.getElementById("timingStatus");
    try {
      if (file.size > 256 * 1024) throw new Error("size");
      const cues = JSON.parse(await file.text());
      const entries = Object.entries(cues);
      const valid = ([id, cue]) => /^[a-z0-9_.-]+$/i.test(id) && cue && typeof cue === "object" &&
        Object.keys(cue).length && Object.entries(cue).every(([k, v]) => k === "animation"
          ? typeof v === "string" && v.length <= 120
          : ["voiceMs", "launchMs", "impactMs", "recoverMs", "durationMs"].includes(k)
            && Number.isFinite(v) && v >= 0 && v <= 30000);
      if (Array.isArray(cues) || !entries.length || !entries.every(valid)) throw new Error("schema");
      state.stage.skillTimings = cues;
      status.textContent = getLang() === "zh" ? `已应用 ${entries.length} 条时间配置` : `${entries.length} timings applied`;
    } catch {
      status.textContent = getLang() === "zh" ? "请检查时间配置格式和大小（最多 256 KB）" : "Check timing format and size (256 KB max).";
    }
    timingInput.value = "";
  });
  document.getElementById("resetTimings").addEventListener("click", () => {
    state.stage.skillTimings = state.skillTimings;
    document.getElementById("timingStatus").textContent = "";
  });

  els.sfxToggleBtn.addEventListener("click", () => {
    state.sfxEnabled = !state.sfxEnabled;
    state.stage?.setSfxEnabled(state.sfxEnabled);
    refreshBattleLabels();
    els.sfxToggleBtn.classList.toggle("active", state.sfxEnabled);
    if (state.sfxEnabled) state.stage?.sfx.play("card");
  });

  els.autoBattleBtn.addEventListener("click", () => {
    state.autoBattle = !state.autoBattle;
    syncAutoBattleBtn();
    showToast(state.autoBattle ? t("battleAutoOn") : t("battleAutoOff"));
    if (state.autoBattle) runAutoTurnIfActive();
    else {
      clearTimeout(state.autoActTimer);
      renderHandDock();
      maybeAutoExecuteOnFullAp();
    }
  });

  els.logDrawerToggleBtn.addEventListener("click", () => {
    toggleLog(!els.battleLogDrawer.classList.contains("open"));
  });
  els.closeLogDrawerBtn.addEventListener("click", () => {
    toggleLog(false);
  });

  els.skipAnimBtn.addEventListener("click", () => {
    if (!state.skipResolver) return;
    clearPresentation();
    state.skipResolver();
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
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn || !s.queue.length) return;
    undoAction(s, s.queue.length - 1);
  });
  els.autoQueueBtn.addEventListener("click", () => {
    const s = state.battleSession;
    if (!s || state.isAnimatingTurn) return;
    state.moveMode = false;
    state.moveSourceIdx = -1;
    s.autoFillQueue(state.policy);
    state.stage?.sfx.play("card");
    syncStageFromInteractive();
    renderHandDock();
    maybeAutoExecuteOnFullAp();
  });
  els.actTurnBtn.addEventListener("click", executeInteractiveTurnAnimated);
  document.getElementById("resultReplayBtn").addEventListener("click", () => {
    setArenaMode("replay");
    startDemoPlayback();
  });
  els.restartBattleBtn.addEventListener("click", () => {
    if (state.arenaMode === "replay") return resetDemoToStart();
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
    if (state.demoPlaying) stopDemoPlayback(true);
    else startDemoPlayback();
  });
  els.stepDemoBtn.addEventListener("click", () => {
    stopDemoPlayback();
    presentReplayAtIndex(state.demoIdx + 1);
  });
  els.nextRitual.addEventListener("click", () => {
    const events = state.replayEvents;
    const next = events.findIndex((ev,i)=>i>state.demoIdx && ev.skillSlot==="ult");
    const target = next >= 0 ? next : events.findIndex(ev=>ev.skillSlot==="ult");
    if (target < 0) return;
    stopDemoPlayback();
    presentReplayAtIndex(target);
  });
  els.resetDemoBtn.addEventListener("click", resetDemoToStart);
}

async function boot() {
  applyStaticI18n();
  refreshBattleLabels();
  bindLangToggle(() => {
    applyStaticI18n();
    refreshBattleLabels();
    if (isSkillReel) updateSkillLanguage();
    syncAutoBattleBtn();
    renderHandDock();
    renderLiveBattleLog(state.arenaMode === "play" ? state.battleSession?.allEvents || [] : state.replayEvents, state.arenaMode === "replay");
  });

  const [charsPayload, psychsPayload, enemiesPayload, presetsPayload] = await Promise.all([
    fetch("registry/v1/combat/characters.json").then((r) => r.json()),
    fetch("registry/v1/combat/psychubes.json").then((r) => r.json()),
    fetch("registry/v1/combat/enemies.json").then((r) => r.json()),
    fetch("registry/v1/combat/presets.json?v=formation42").then((r) => r.json()),
    audioHub.loadResAudio(),
    audioHub.loadRoleLines(),
  ]);

  state.characters = combatRoster(charsPayload.characters || []);
  if (isSkillReel) state.characters=previewRoster(state.characters);
  state.charById = new Map(state.characters.map((c) => [c.id, c]));
  state.psychubes = psychsPayload.psychubes || [];
  state.psychById = new Map(state.psychubes.map((p) => [p.id, p]));
  state.enemies = enemiesPayload.enemies || [];
  state.enemyById = new Map(state.enemies.map((e) => [e.id, e]));
  state.presets = presetsPayload.presets || [];

  const requested = new URLSearchParams(location.search).get("hero");
  if (isSkillReel && requested && !state.charById.has(requested)) {
    if (/^\d+$/.test(requested)) {
      location.replace("character.html?id="+requested);
      return;
    }
  }
  loadConfigOrPreset();
  audioHub.mount(document.getElementById("battleAudio"));

  for (const btn of els.sceneSegGroup.querySelectorAll("[data-scene]")) {
    btn.classList.toggle("active", btn.dataset.scene === state.sceneKey);
  }
  for (const btn of els.cardSkinSegGroup.querySelectorAll("[data-cardskin]")) {
    btn.classList.toggle("active", btn.dataset.cardskin === state.cardSkin);
  }

  state.stage = new BattleStage(els.battleViewport, els.battleFxLayer, els.battleVfxCanvas, {
    playEffect: kind => audioHub.playEffect(kind),
    skillTimings: state.skillTimings,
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
      if (state.isAnimatingTurn || state.arenaMode !== "play" || !state.battleSession) return false;
      if (state.battleSession.enemyStates[idx]?.hp > 0) {
        state.battleSession.setSelectedEnemy(idx);
        renderHandDock();
        syncStageFromInteractive();
        showToast(getLang() === "zh" ? `已锁定目标 #${idx + 1}` : `Locked Target #${idx + 1}`);
        return true;
      }
      return false;
    },
  });
  state.stage.setScene(state.sceneKey);

  const initialMode = isSkillReel || showcase || new URLSearchParams(window.location.search).get("mode") === "replay" ? "replay" : "play";
  // Let entrance, card selection and reaction lines share the role index
  // request while the models are loading, before the first pointer gesture.
  if (initialMode==="play" && state.members[0] && audioHub.settings.voice) {
    audioHub.list(state.members[0].id,state.members[0].skinId).catch(()=>{});
  }
  await state.stage.loadScene(state.members, state.enemiesWave, { playBorn: false });
  bindEvents();

  const playReel = () => {
    resetDemoToStart();
    if (focusUltimate) state.demoIdx = state.replayEvents.length - 2;
    startDemoPlayback();
  };
  mountSkillMenu(state,{
    pause:()=>stopDemoPlayback(true),
    resume:startDemoPlayback,
    jump:i=>{stopDemoPlayback();presentReplayAtIndex(i);}
  });
  if (isSkillReel) {
    const button=document.createElement("button");
    button.type="button";
    button.hidden=true;
    button.id="skillChinese";
    button.className="btn";
    button.onclick=()=>{
      audioHub.setVoiceLanguage("zh");
      stopDemoPlayback();
      presentReplayAtIndex(state.demoIdx);
    };
    els.replayControlsBar.append(button);
    audioHub.on("change",updateSkillLanguage);
  }
  if (initialMode === "replay") {
    setArenaMode("replay");
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive && Object.keys(audioHub.events).length) {
      const listen = document.createElement("button");
      listen.type = "button";
      listen.className = "btn active";
      listen.id = "playWithSound";
      listen.textContent = getLang() === "zh" ? "从头有声播放" : "Replay with sound";
      els.replayControlsBar.prepend(listen);
      listen.onclick = () => { listen.remove(); playReel(); };
    }
    playReel();
  } else {
    initInteractiveBattle();
  }
}

boot().catch((err) => {
  console.error(err);
  showToast(`Battle stage failed: ${err.message}`);
});
