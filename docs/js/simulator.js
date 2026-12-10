// Combat Theorycraft & Monte Carlo Simulator Controller (Pure Vanilla ES Module)
import { applyStaticI18n, bindLangToggle, getLang, showToast, t } from "./i18n.js";
import {
  buildMemberCombatant,
  getAfflatusRelation,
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

const AFF_LABEL_KEY = {
  Mineral: "affMineral",
  Star: "affStar",
  Plant: "affPlant",
  Beast: "affBeast",
  Spirit: "affSpirit",
  Intellect: "affIntellect",
};

const TIER_LABELS = {
  zh: { dummy: "标准化测伤木桩", raid: "团本 / 鬃毛首领", limbo: "人工梦游 / 精英", story: "经典怪物" },
  en: { dummy: "Theorycraft Dummies", raid: "Raid / Endgame Bosses", limbo: "Limbo / Elites", story: "Classic Enemies" },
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

  squadSize: 4,
  slots: [], // [{ charId, psychubeId, psychubeAmp, resonance, resProfile, portray, overrides }]
  enemyId: null,
  enemyOverrides: {},

  iterations: 1000,
  turns: 12,
  policy: "smart",
  seed: 1999,
  stopOnKill: false,

  lastResult: null,
  baseline: null,
  isRunning: false,

  // Live Spine battle stage playback
  stage: null,
  demoIdx: -1,
  demoPlaying: false,
  demoSpeed: 1,
  demoTimer: null,
  stageReloadTimer: null,
};

const els = {
  presetStrip: document.getElementById("presetStrip"),
  arenaTurnBadge: document.getElementById("arenaTurnBadge"),
  arenaStageStatus: document.getElementById("arenaStageStatus"),
  bossHudAvatar: document.getElementById("bossHudAvatar"),
  bossHudName: document.getElementById("bossHudName"),
  bossHudHpText: document.getElementById("bossHudHpText"),
  bossHpFill: document.getElementById("bossHpFill"),
  battleViewport: document.getElementById("battleViewport"),
  battleFxLayer: document.getElementById("battleFxLayer"),
  skillCallout: document.getElementById("skillCallout"),
  calloutImg: document.getElementById("calloutImg"),
  calloutHead: document.getElementById("calloutHead"),
  calloutName: document.getElementById("calloutName"),
  calloutSub: document.getElementById("calloutSub"),
  playDemoBtn: document.getElementById("playDemoBtn"),
  stepDemoBtn: document.getElementById("stepDemoBtn"),
  resetDemoBtn: document.getElementById("resetDemoBtn"),
  speedDemoBtn: document.getElementById("speedDemoBtn"),
  moxieStrip: document.getElementById("moxieStrip"),

  squadSlots: document.getElementById("squadSlots"),
  toggleSlot4Btn: document.getElementById("toggleSlot4Btn"),
  enemyAvatar: document.getElementById("enemyAvatar"),
  enemySelect: document.getElementById("enemySelect"),
  enemyDesc: document.getElementById("enemyDesc"),
  enemyAffSelect: document.getElementById("enemyAffSelect"),
  enemyCountInput: document.getElementById("enemyCountInput"),
  enemyHpInput: document.getElementById("enemyHpInput"),
  enemyDefInput: document.getElementById("enemyDefInput"),
  enemyMdefInput: document.getElementById("enemyMdefInput"),
  enemyCritDefInput: document.getElementById("enemyCritDefInput"),
  enemyDmgRedInput: document.getElementById("enemyDmgRedInput"),

  iterSelect: document.getElementById("iterSelect"),
  turnsInput: document.getElementById("turnsInput"),
  policySelect: document.getElementById("policySelect"),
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
};

function fmtNum(n) {
  if (!Number.isFinite(n)) return "-";
  return Math.round(n).toLocaleString();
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

function psychDisplayName(p) {
  return getLang() === "zh" ? p.nameZh || p.nameEn : p.nameEn || p.nameZh;
}

function pickDefaultPsychubeId(ch) {
  for (const rid of ch.recPsychubes || []) {
    if (state.psychById.has(rid)) return rid;
  }
  // Prefer signature Psychube matching charId
  const sig = state.psychubes.find((p) => (p.sigChars || []).includes(ch.id));
  if (sig) return sig.id;
  return state.psychubes[0]?.id || null;
}

function makeDefaultSlot(charId) {
  const ch = state.charById.get(charId) || state.characters[0];
  return {
    charId: ch.id,
    psychubeId: pickDefaultPsychubeId(ch),
    psychubeAmp: 1,
    resonance: 10,
    resProfile: "crit",
    portray: 0,
    overrides: { flatAtk: 0, critRate: 0, multScale: 1.0 },
  };
}

function getEffectiveEnemy() {
  const base = state.enemyById.get(state.enemyId) || state.enemies[0];
  const ov = state.enemyOverrides;
  return {
    ...base,
    afflatus: ov.afflatus ?? base.afflatus,
    count: Math.max(1, Math.min(4, Number(ov.count ?? base.count) || 1)),
    stats: {
      ...base.stats,
      hp: Math.max(10000, Number(ov.hp ?? base.stats.hp) || base.stats.hp),
      def: Math.max(0, Number(ov.def ?? base.stats.def)),
      mdef: Math.max(0, Number(ov.mdef ?? base.stats.mdef)),
      critDef: Math.max(0, Number(ov.critDef ?? base.stats.critDef)),
      critDmgDef: Math.max(0, Number(ov.critDef ?? base.stats.critDef) * 0.5),
      dmgRed: Number(ov.dmgRed ?? base.stats.dmgRed),
    },
  };
}

function getActiveCombatants() {
  return state.slots.slice(0, state.squadSize).map((slot) => {
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    return buildMemberCombatant(slot, ch, psy);
  });
}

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
  if (preset.enemyId && state.enemyById.has(preset.enemyId)) {
    state.enemyId = preset.enemyId;
    state.enemyOverrides = {};
  }
  renderPresets();
  renderEnemyPanel();
  renderSquadSlots();
  scheduleStageReload();
  runSimulation();
}

function renderEnemySelectOptions() {
  const lang = getLang();
  const labels = TIER_LABELS[lang] || TIER_LABELS.en;
  els.enemySelect.textContent = "";
  const tiers = ["dummy", "raid", "limbo", "story"];
  for (const tier of tiers) {
    const group = state.enemies.filter((e) => e.tier === tier);
    if (!group.length) continue;
    const og = document.createElement("optgroup");
    og.label = labels[tier];
    for (const en of group) {
      const opt = document.createElement("option");
      opt.value = en.id;
      const affText = en.afflatus === "Neutral" ? (lang === "zh" ? "中性" : "Neutral") : t(AFF_LABEL_KEY[en.afflatus] || en.afflatus);
      opt.textContent = `[${affText}] ${enemyDisplayName(en)}${en.count > 1 ? ` ×${en.count}` : ""}`;
      if (en.id === state.enemyId) opt.selected = true;
      og.appendChild(opt);
    }
    els.enemySelect.appendChild(og);
  }
}

function renderEnemyPanel() {
  renderEnemySelectOptions();
  const eff = getEffectiveEnemy();
  const icon = monsterIconUrl(eff.headIcon);
  els.enemyAvatar.style.display = icon ? "" : "none";
  els.enemyAvatar.src = icon;
  els.enemyAvatar.alt = enemyDisplayName(eff);
  els.enemyAvatar.onerror = () => { els.enemyAvatar.style.display = "none"; };
  els.enemyDesc.textContent = eff.descZh || `${eff.spine?.dir || ""}`;

  els.enemyAffSelect.value = eff.afflatus;
  els.enemyCountInput.value = eff.count;
  els.enemyHpInput.value = eff.stats.hp;
  els.enemyDefInput.value = eff.stats.def;
  els.enemyMdefInput.value = eff.stats.mdef;
  els.enemyCritDefInput.value = Math.round(eff.stats.critDef * 100);
  els.enemyDmgRedInput.value = Math.round(eff.stats.dmgRed * 100);

  updateBossHud(eff.stats.hp * eff.count, eff.stats.hp * eff.count);
}

function updateBossHud(curHp, maxHp) {
  const eff = getEffectiveEnemy();
  const icon = monsterIconUrl(eff.headIcon);
  els.bossHudAvatar.style.display = icon ? "" : "none";
  els.bossHudAvatar.src = icon;
  els.bossHudAvatar.onerror = () => { els.bossHudAvatar.style.display = "none"; };
  const affImg = AFF_ICON_SRC[eff.afflatus]
    ? `<img class="aff-icon" src="${AFF_ICON_SRC[eff.afflatus]}" alt="" width="15" height="15">`
    : "";
  els.bossHudName.innerHTML = `${affImg}<span>${enemyDisplayName(eff)}${eff.count > 1 ? ` ×${eff.count}` : ""}</span>`;
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (curHp / maxHp) * 100)) : 0;
  els.bossHpFill.style.width = `${pct.toFixed(1)}%`;
  els.bossHudHpText.textContent = `HP ${fmtCompact(curHp)} / ${fmtCompact(maxHp)}`;
}

function buildCharOptionsHtml(selectedId) {
  const lang = getLang();
  return state.characters
    .map((c) => {
      const aff = t(AFF_LABEL_KEY[c.afflatus] || c.afflatus);
      const name = lang === "zh" ? c.nameZh : c.nameEn;
      const sel = c.id === selectedId ? " selected" : "";
      return `<option value="${c.id}"${sel}>${c.rarity}★ [${aff}] ${name}</option>`;
    })
    .join("");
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
  const enemy = getEffectiveEnemy();
  els.toggleSlot4Btn.textContent = state.squadSize === 4 ? t("simUseSlot3") : t("simAddSlot4");
  els.squadSlots.textContent = "";

  const charOptsTemplate = buildCharOptionsHtml("");
  const psyOptsTemplate = buildPsychubeOptionsHtml("");

  for (let i = 0; i < state.squadSize; i++) {
    const slot = state.slots[i];
    const ch = state.charById.get(slot.charId) || state.characters[0];
    const psy = state.psychById.get(Number(slot.psychubeId)) || null;
    const combatant = buildMemberCombatant(slot, ch, psy);
    const affRel = getAfflatusRelation(ch.afflatus, enemy.afflatus);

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

    // Skill cards inspector HTML
    const skillsHtml = (ch.skills || [])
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

    card.innerHTML = `
      <div class="slot-top">
        <img class="slot-avatar" src="${ch.thumb}" alt="${charDisplayName(ch)}">
        <div class="slot-selects">
          <select class="sim-select js-char-sel" aria-label="Slot ${i + 1} character">${charOptsTemplate}</select>
          <div class="slot-badges">
            <span class="mini-pill aff-${ch.afflatus}">
              <img class="aff-icon" src="${AFF_ICON_SRC[ch.afflatus]}" alt="" width="14" height="14">
              <span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>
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
      <div class="slot-subgrid">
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
        <div class="mini-field">
          <label>${t("simResonance")}</label>
          <select class="sim-select js-res-sel">
            ${[0, 5, 10, 12, 15].map((lv) => `<option value="${lv}"${slot.resonance === lv ? " selected" : ""}>R${lv}</option>`).join("")}
          </select>
        </div>
        <div class="mini-field">
          <label>${t("simPortray")}</label>
          <select class="sim-select js-port-sel">
            ${[0, 1, 2, 3, 4, 5].map((lv) => `<option value="${lv}"${slot.portray === lv ? " selected" : ""}>P${lv}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="slot-stats-bar">
        <span>ATK ${effAtk}</span>
        <span>CR ${(combatant.staticCritRate * 100).toFixed(1)}%</span>
        <span>CD ${(combatant.staticCritDmg * 100).toFixed(1)}%</span>
        <span>DMG+ ${(combatant.staticDmgBonus * 100).toFixed(0)}%</span>
        ${combatant.staticIncantMight > 0 ? `<span>术法+${(combatant.staticIncantMight * 100).toFixed(0)}%</span>` : ""}
        ${combatant.staticUltMight > 0 ? `<span>仪式+${(combatant.staticUltMight * 100).toFixed(0)}%</span>` : ""}
      </div>
      <details class="slot-details">
        <summary>${t("simSkillsInspect")}</summary>
        <div class="skill-cards-list">${skillsHtml}</div>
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

    const charSel = card.querySelector(".js-char-sel");
    charSel.value = slot.charId;
    charSel.addEventListener("change", (e) => {
      state.activePresetId = null;
      const newChar = state.charById.get(e.target.value);
      slot.charId = newChar.id;
      slot.psychubeId = pickDefaultPsychubeId(newChar);
      slot.overrides = { flatAtk: 0, critRate: 0, multScale: 1.0 };
      renderPresets();
      renderSquadSlots();
      scheduleStageReload();
      runSimulation();
    });

    const psySel = card.querySelector(".js-psy-sel");
    psySel.value = String(slot.psychubeId || "");
    psySel.addEventListener("change", (e) => {
      slot.psychubeId = Number(e.target.value);
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-amp-sel").addEventListener("change", (e) => {
      slot.psychubeAmp = Number(e.target.value);
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-res-sel").addEventListener("change", (e) => {
      slot.resonance = Number(e.target.value);
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-port-sel").addEventListener("change", (e) => {
      slot.portray = Number(e.target.value);
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-ov-atk").addEventListener("change", (e) => {
      slot.overrides.flatAtk = Number(e.target.value) || 0;
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-ov-cr").addEventListener("change", (e) => {
      slot.overrides.critRate = (Number(e.target.value) || 0) / 100;
      renderSquadSlots();
      runSimulation();
    });

    card.querySelector(".js-ov-mult").addEventListener("change", (e) => {
      slot.overrides.multScale = Math.max(0.2, Number(e.target.value) || 1);
      runSimulation();
    });

    els.squadSlots.appendChild(card);
  }

  renderMoxieStrip(new Array(state.squadSize).fill(0));
}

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

function scheduleStageReload() {
  clearTimeout(state.stageReloadTimer);
  state.stageReloadTimer = setTimeout(() => {
    reloadBattleStage();
  }, 80);
}

async function reloadBattleStage() {
  if (!state.stage) return;
  stopDemoPlayback();
  const members = getActiveCombatants();
  const enemy = getEffectiveEnemy();
  await state.stage.loadScene(members, enemy);
}

/* =====================================================================
   Monte Carlo Execution & Dashboard Rendering
   ===================================================================== */

async function runSimulation() {
  if (state.isRunning) return;
  state.isRunning = true;
  els.runSimBtn.disabled = true;
  els.runSimBtn.textContent = t("simRunningBtn");
  els.simProgressTrack.classList.add("active");
  els.simProgressFill.style.width = "8%";

  const members = getActiveCombatants();
  const enemy = getEffectiveEnemy();
  const cfg = {
    members,
    enemy,
    turns: Math.max(3, Math.min(30, Number(state.turns) || 12)),
    policy: state.policy,
    stopOnKill: state.stopOnKill,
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
    resetDemoToStart();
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
  const cls = pct >= 0 ? "delta-pos" : "delta-neg";
  return ` <span class="${cls}">(${sign}${pct.toFixed(1)}%)</span>`;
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
  els.kpiClearSub.textContent = res.avgClearTurn
    ? `Avg Turn ${res.avgClearTurn.toFixed(1)} / ${res.turns}`
    : `${res.turns} Turns`;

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

  // Grid lines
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
    const inCore = mid >= res.p10 && mid <= res.p90;
    ctx.fillStyle = inCore ? "rgba(219, 180, 104, 0.78)" : "rgba(219, 180, 104, 0.28)";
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

  drawMarker(res.p10, "#8aa4bf", `P10`, true);
  drawMarker(res.mean, "#ffe19c", `MEAN ${fmtCompact(res.mean)}`, false);
  drawMarker(res.p90, "#e37e4f", `P90`, true);

  if (baseline && baseline.mean >= res.min && baseline.mean <= res.max) {
    drawMarker(baseline.mean, "#7ee09b", `BASE ${fmtCompact(baseline.mean)}`, true);
  }

  // Axis ticks
  ctx.fillStyle = "#9d9282";
  ctx.font = "10px Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText(fmtCompact(res.min), pad.l, h - 8);
  ctx.textAlign = "center";
  ctx.fillText(fmtCompact(res.median), pad.l + plotW / 2, h - 8);
  ctx.textAlign = "right";
  ctx.fillText(fmtCompact(res.max), w - pad.r, h - 8);

  ctx.textAlign = "right";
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
  // Bars: avg damage per turn
  for (let i = 0; i < n; i++) {
    const bh = (res.turnAvgDmg[i] / maxTurn) * plotH * 0.88;
    const x = pad.l + i * step + step * 0.16;
    const bw = Math.max(4, step * 0.68);
    ctx.fillStyle = "rgba(201, 90, 43, 0.56)";
    ctx.fillRect(x, pad.t + plotH - bh, bw, bh);
  }

  // Line: cumulative damage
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

  // Dots on line
  ctx.fillStyle = "#ffe5a8";
  for (let i = 0; i < n; i++) {
    const x = pad.l + (i + 0.5) * step;
    const y = pad.t + plotH - (res.turnAvgCum[i] / maxCum) * plotH;
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Axis labels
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
    if (n <= 12 || i % 2 === 0 || i === n - 1) {
      ctx.fillText(`T${i + 1}`, pad.l + (i + 0.5) * step, h - 8);
    }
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

    const affIcon = AFF_ICON_SRC[m.afflatus]
      ? `<img class="aff-icon" src="${AFF_ICON_SRC[m.afflatus]}" alt="" width="14" height="14">`
      : "";

    row.innerHTML = `
      <div class="bd-head">
        <span class="bd-name">${affIcon}<span>${charDisplayName(m)}</span></span>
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

  events.forEach((ev, idx) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "log-row";
    row.dataset.evIdx = String(idx);

    const stars = ev.skillSlot === "ult" ? "ULT" : ev.isExtra ? "EXTRA" : "★".repeat(ev.rank || 1);
    const icon = skillIconUrl(ev.skillIcon);
    const actorName = lang === "zh" ? ev.actorNameZh : ev.actorNameEn;
    const dmgCls = ev.dmgTotal > 0 ? (ev.isCrit ? "log-dmg crit" : "log-dmg") : "log-dmg buff";
    const dmgText =
      ev.dmgTotal > 0
        ? `${ev.isCrit ? "CRIT " : ""}${fmtNum(ev.dmgTotal)}`
        : ev.buffs?.length
          ? `✦ ${ev.buffs[0]}`
          : "BUFF";

    row.innerHTML = `
      <span class="log-turn">T${String(ev.turn).padStart(2, "0")}</span>
      ${icon ? `<img class="log-icon" src="${icon}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span class="log-icon"></span>`}
      <div class="log-main">
        <div class="log-title">${actorName} · ${ev.skillNameZh} <span style="color:var(--accent);font-size:10.5px;">[${stars}]</span></div>
        <div class="log-sub">${ev.genesisDmg > 0 ? `+${fmtNum(ev.genesisDmg)} 本源 · ` : ""}Moxie ${ev.moxieAfter}/5${ev.buffs?.length ? ` · ${ev.buffs.join(", ")}` : ""}</div>
      </div>
      <span class="${dmgCls}">${dmgText}</span>
    `;
    row.addEventListener("click", () => {
      stopDemoPlayback();
      presentEventAtIndex(idx);
    });
    els.battleLog.appendChild(row);
  });
}

/* =====================================================================
   Live Battle Stage Replay Controls
   ===================================================================== */

function resetDemoToStart() {
  stopDemoPlayback();
  state.demoIdx = -1;
  els.arenaTurnBadge.textContent = `TURN 00 / ${String(state.turns).padStart(2, "0")}`;
  els.skillCallout.classList.remove("visible");
  const eff = getEffectiveEnemy();
  updateBossHud(eff.stats.hp * eff.count, eff.stats.hp * eff.count);
  renderMoxieStrip(new Array(state.squadSize).fill(0));
  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
}

function presentEventAtIndex(idx) {
  const events = state.lastResult?.sampleRun?.events || [];
  if (!events.length || idx < 0 || idx >= events.length) return;
  state.demoIdx = idx;
  const ev = events[idx];
  const lang = getLang();

  els.arenaTurnBadge.textContent = `TURN ${String(ev.turn).padStart(2, "0")} / ${String(state.turns).padStart(2, "0")}`;
  updateBossHud(ev.enemyHpAfter, ev.enemyMaxHp);

  // Reconstruct moxie state up to idx
  const moxieArr = new Array(state.squadSize).fill(0);
  for (let i = 0; i <= idx; i++) {
    moxieArr[events[i].actorIdx] = events[i].moxieAfter;
  }
  renderMoxieStrip(moxieArr);

  // Show active skill card callout
  const icon = skillIconUrl(ev.skillIcon);
  els.calloutImg.src = icon;
  els.calloutImg.style.display = icon ? "" : "none";
  els.calloutImg.onerror = () => { els.calloutImg.style.display = "none"; };
  const stars = ev.skillSlot === "ult" ? "ULTIMATE" : ev.isExtra ? "FOLLOW-UP" : "★".repeat(ev.rank || 1);
  els.calloutHead.textContent = `T${ev.turn} · ${lang === "zh" ? ev.actorNameZh : ev.actorNameEn} · ${stars}`;
  els.calloutName.textContent = ev.skillNameZh;
  els.calloutSub.textContent =
    ev.dmgTotal > 0
      ? `${fmtNum(ev.dmgTotal)}${ev.isCrit ? " CRIT" : ""}${ev.genesisDmg > 0 ? ` (+${fmtNum(ev.genesisDmg)} Genesis)` : ""}`
      : ev.buffs?.join(" / ") || "Support";
  els.skillCallout.classList.add("visible");

  // Highlight battle log row (scroll ONLY inside #battleLog container, never jump the page!)
  for (const r of els.battleLog.querySelectorAll(".log-row.active")) r.classList.remove("active");
  const activeRow = els.battleLog.querySelector(`[data-ev-idx="${idx}"]`);
  if (activeRow) {
    activeRow.classList.add("active");
    const targetTop = Math.max(0, activeRow.offsetTop - els.battleLog.offsetTop - els.battleLog.clientHeight * 0.35);
    els.battleLog.scrollTo({ top: targetTop, behavior: "smooth" });
  }

  // Trigger Spine animation + floating damage numbers!
  state.stage?.playAction(ev);
}

function stepDemo() {
  const events = state.lastResult?.sampleRun?.events || [];
  if (!events.length) return;
  const next = state.demoIdx + 1 >= events.length ? 0 : state.demoIdx + 1;
  presentEventAtIndex(next);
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
    const delay = Math.round(920 / state.demoSpeed);
    state.demoTimer = setTimeout(tick, delay);
  };
  tick();
}

function stopDemoPlayback() {
  state.demoPlaying = false;
  clearTimeout(state.demoTimer);
  els.playDemoBtn.textContent = t("simPlayDemo");
}

function bindEvents() {
  els.toggleSlot4Btn.addEventListener("click", () => {
    state.squadSize = state.squadSize === 4 ? 3 : 4;
    state.activePresetId = null;
    renderPresets();
    renderSquadSlots();
    scheduleStageReload();
    runSimulation();
  });

  els.enemySelect.addEventListener("change", (e) => {
    state.enemyId = e.target.value;
    state.enemyOverrides = {};
    renderEnemyPanel();
    renderSquadSlots();
    scheduleStageReload();
    runSimulation();
  });

  const bindEnemyNum = (el, key, scale = 1, reloadStage = false) => {
    el.addEventListener("change", () => {
      state.enemyOverrides[key] = (Number(el.value) || 0) * scale;
      renderEnemyPanel();
      renderSquadSlots();
      if (reloadStage) scheduleStageReload();
      runSimulation();
    });
  };
  els.enemyAffSelect.addEventListener("change", () => {
    state.enemyOverrides.afflatus = els.enemyAffSelect.value;
    renderEnemyPanel();
    renderSquadSlots();
    runSimulation();
  });
  bindEnemyNum(els.enemyCountInput, "count", 1, true);
  bindEnemyNum(els.enemyHpInput, "hp", 1, false);
  bindEnemyNum(els.enemyDefInput, "def", 1, false);
  bindEnemyNum(els.enemyMdefInput, "mdef", 1, false);
  bindEnemyNum(els.enemyCritDefInput, "critDef", 0.01, false);
  bindEnemyNum(els.enemyDmgRedInput, "dmgRed", 0.01, false);

  els.iterSelect.addEventListener("change", () => {
    state.iterations = Number(els.iterSelect.value) || 1000;
  });
  els.turnsInput.addEventListener("change", () => {
    state.turns = Math.max(3, Math.min(30, Number(els.turnsInput.value) || 12));
  });
  els.policySelect.addEventListener("change", () => {
    state.policy = els.policySelect.value;
    runSimulation();
  });
  els.seedInput.addEventListener("change", () => {
    state.seed = Number(els.seedInput.value) || 1999;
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
      state.baseline = {
        mean: state.lastResult.mean,
        meanDpt: state.lastResult.meanDpt,
        p90: state.lastResult.p90,
      };
      els.pinBaselineBtn.textContent = t("simUnpinBtn");
      els.pinBaselineBtn.classList.add("active");
      showToast(getLang() === "zh" ? "已锁定当前配队作为 A/B 对比基准" : "Pinned A/B baseline");
    }
    if (state.lastResult) renderResults(state.lastResult);
  });

  els.playDemoBtn.addEventListener("click", () => {
    if (state.demoPlaying) stopDemoPlayback();
    else startDemoPlayback();
  });
  els.stepDemoBtn.addEventListener("click", () => {
    stopDemoPlayback();
    stepDemo();
  });
  els.resetDemoBtn.addEventListener("click", () => resetDemoToStart());
  els.speedDemoBtn.addEventListener("click", () => {
    state.demoSpeed = state.demoSpeed === 1 ? 2 : 1;
    els.speedDemoBtn.textContent = `${state.demoSpeed}×`;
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
    renderEnemyPanel();
    renderSquadSlots();
    if (state.lastResult) renderResults(state.lastResult);
  });
  bindEvents();

  state.stage = new BattleStage(els.battleViewport, els.battleFxLayer, (status, info) => {
    const lang = getLang();
    if (status === "loading") {
      els.arenaStageStatus.textContent = lang === "zh" ? "正在加载真实 Spine 战斗模型..." : "Loading Spine battle models...";
    } else if (status === "ready") {
      const a = info?.alliesLoaded ?? 0;
      const e = info?.enemiesLoaded ?? 0;
      els.arenaStageStatus.textContent =
        lang === "zh"
          ? `Spine 舞台就绪 · 友方 ${a}/${state.squadSize} · 敌方 ${e}`
          : `Spine Stage Ready · Allies ${a}/${state.squadSize} · Enemies ${e}`;
    }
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

  state.enemyId = state.enemies[0]?.id || null;

  const urlChar = new URLSearchParams(window.location.search).get("char");
  if (urlChar && state.charById.has(urlChar)) {
    const basePreset = state.presets[0];
    const ids = [urlChar, ...(basePreset?.memberIds || []).filter((id) => id !== urlChar)].slice(0, 4);
    state.squadSize = Math.min(4, Math.max(3, ids.length));
    state.slots = ids.map((cid) => makeDefaultSlot(cid));
    renderPresets();
    renderEnemyPanel();
    renderSquadSlots();
    reloadBattleStage();
    runSimulation();
  } else if (state.presets.length) {
    applyPreset(state.presets[0].id);
  } else {
    state.slots = state.characters.slice(0, 4).map((c) => makeDefaultSlot(c.id));
    renderPresets();
    renderEnemyPanel();
    renderSquadSlots();
    reloadBattleStage();
    runSimulation();
  }
}

init().catch((err) => {
  console.error(err);
  els.arenaStageStatus.textContent = `Init error: ${err.message}`;
});
