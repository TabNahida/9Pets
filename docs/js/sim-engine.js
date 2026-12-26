import { resonanceStats, boardFor } from "./resonance.js";
import { Challenge } from "./challenge.js";
import { stageEnemies, matchesWeakness, stageFor } from "./challenge-stages.js";
// Reverse: 1999 Core Combat Engine, Interactive Card Battle Session, Monte Carlo Runner & Best-Squad Optimizer
// Pure Vanilla ES Module — zero TypeScript, zero bundler.

export const AFFLATUS_LIST = ["Mineral", "Star", "Plant", "Beast", "Spirit", "Intellect"];

const ADVANTAGE_MAP = {
  Mineral: "Beast",
  Beast: "Plant",
  Plant: "Star",
  Star: "Mineral",
  Spirit: "Intellect",
  Intellect: "Spirit",
};

export function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 19990101;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getAfflatusRelation(attackerAff, defenderAff, weaknesses) {
  if (weaknesses?.length) return matchesWeakness(attackerAff,weaknesses)
    ? { mult: 1.3, state:"strong" } : { mult:1, state:"neutral" };
  if (!attackerAff || !defenderAff || defenderAff === "Neutral") {
    return { mult: 1.0, state: "neutral" };
  }
  // Support dual-afflatus arcanists like "Mineral & star" (The Twins)
  if (attackerAff.includes("&")) {
    const parts = attackerAff.split("&").map((s) => {
      const t = s.trim();
      return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
    });
    let best = { mult: 0.7, state: "weak" };
    for (const p of parts) {
      const r = getAfflatusRelation(p, defenderAff);
      if (r.mult > best.mult) best = r;
    }
    return best;
  }
  if (ADVANTAGE_MAP[attackerAff] === defenderAff) {
    return { mult: 1.3, state: "strong" };
  }
  if (ADVANTAGE_MAP[defenderAff] === attackerAff) {
    return { mult: 0.7, state: "weak" };
  }
  return { mult: 1.0, state: "neutral" };
}

function interpolatePsychubeAmp(psychube, ampLevel = 1) {
  if (!psychube) return {};
  const lv = Math.max(1, Math.min(5, Number(ampLevel) || 1));
  const t = (lv - 1) / 4;
  const m1 = psychube.ampLv1 || {};
  const m5 = psychube.ampLv5 || {};
  const keys = new Set([...Object.keys(m1), ...Object.keys(m5)]);
  const out = {};
  for (const k of keys) {
    const v1 = Number(m1[k] || 0);
    const v5 = Number(m5[k] || v1);
    out[k] = v1 + (v5 - v1) * t;
  }
  return out;
}

function cloneSkill(sk) {
  if (!sk) return null;
  return {
    ...sk,
    ranks: (sk.ranks || []).map((r) => ({
      ...r,
      buffs: r.buffs ? r.buffs.map((b) => ({ ...b, mods: { ...(b.mods || {}) } })) : undefined,
    })),
  };
}

/**
 * Build a combatant from the registry's stat checkpoints and parsed effects.
 */
export const levelCap = insight => [30, 40, 50, 60][insight] ?? 60;

export function buildMemberCombatant(slotCfg, charData, psychubeData) {
  const maxInsight = charData.stats?.insight ?? 3;
  const insight = Math.max(0, Math.min(maxInsight, slotCfg.insight ?? maxInsight));
  const cap = levelCap(insight);
  const level = Math.max(1, Math.min(cap, Math.trunc(Number(slotCfg.level)) || cap));
  const insCheckpoint = { ...(charData.insightStats?.[`i${insight}`] || charData.stats) };
  // Only the four capped checkpoints are published. Estimate intermediate
  // levels linearly. I0 Lv.1 is about 66% of Lv.30 in character_level.json.
  if (level < cap) {
    const prev = charData.insightStats?.[`i${insight - 1}`];
    for (const attr of ["hp", "atk", "def", "mdef"]) {
      const end = insCheckpoint[attr];
      const start = prev?.[attr] ?? end * 0.66;
      const fraction = insight ? level / cap : (level - 1) / (cap - 1);
      insCheckpoint[attr] = Math.round(start + (end - start) * fraction);
    }
  }

  const resonance = boardFor(charData.id,slotCfg.resonance).level;
  const res = resonanceStats(charData.id,resonance,slotCfg.resTiles);
  const portray = Math.max(0, Math.min(5, Number(slotCfg.portray) || 0));
  const euphoriaLv = Math.max(0, Math.min(4, Number(slotCfg.euphoriaLevel) || 0));

  const pStats = psychubeData?.stats || { atk: 0, hp: 0, def: 0, mdef: 0 };
  const pBreak = psychubeData?.breakMods || {};
  const pAmp = interpolatePsychubeAmp(psychubeData, slotCfg.psychubeAmp ?? 1);

  const passiveMods = { ...(charData.passives?.mods || {}) };
  const traits = JSON.parse(JSON.stringify(charData.passives?.traits || {}));

  // Deep-clone skills so real P1-P5 portray replacements never mutate source data
  const s1 = cloneSkill(charData.skills?.find((s) => s.slot === "s1"));
  const s2 = cloneSkill(charData.skills?.find((s) => s.slot === "s2"));
  const ult = cloneSkill(charData.skills?.find((s) => s.slot === "ult"));

  // Apply parsed P1..P5 upgrades from skill_ex_level.json.
  let implicitPortrayMult = 1.0;
  for (const pRow of charData.portrays || []) {
    if (pRow.level > portray) break;
    let appliedExplicit = false;
    if (pRow.s1Ranks && s1) {
      s1.ranks = pRow.s1Ranks.map((r) => ({ ...r }));
      appliedExplicit = true;
    }
    if (pRow.s2Ranks && s2) {
      s2.ranks = pRow.s2Ranks.map((r) => ({ ...r }));
      appliedExplicit = true;
    }
    if (pRow.ultRank && ult) {
      ult.ranks = [{ ...pRow.ultRank }];
      appliedExplicit = true;
    }
    if (pRow.passiveMods) {
      for (const [k, v] of Object.entries(pRow.passiveMods)) {
        // Portray passive upgrades typically replace a lower tier value (e.g. 20% -> 40% critRate)
        passiveMods[k] = Math.max(passiveMods[k] || 0, v);
      }
      appliedExplicit = true;
    }
    if (pRow.passiveTraits) {
      Object.assign(traits, JSON.parse(JSON.stringify(pRow.passiveTraits)));
      appliedExplicit = true;
    }
    if (!appliedExplicit) {
      // Modest calibrated uplift for bespoke portray effects not expressed as simple damageRate
      implicitPortrayMult += 0.055;
    }
  }

  // Apply available Euphoria / 狂想 levels.
  if (euphoriaLv > 0 && charData.euphoria?.levels) {
    for (const elv of charData.euphoria.levels) {
      if (elv.level > euphoriaLv) break;
      for (const [k, v] of Object.entries(elv.mods || {})) {
        passiveMods[k] = (passiveMods[k] || 0) + v;
      }
      if (elv.traits) Object.assign(traits, elv.traits);
    }
  }

  // Selected Garment skin fight Spine
  const chosenSkin =
    (charData.skins || []).find((sk) => sk.skinId === slotCfg.skinId) ||
    (charData.skins || [])[0] ||
    null;

  const custom = slotCfg.overrides || {};
  const technic = insCheckpoint.technic || charData.stats?.technic || 300;
  const baseCritRate = technic / 3000.0;
  const baseCritDmg = 1.30 + technic / 2000.0;

  const baseAtk = Math.round((insCheckpoint.atk || 1000) * (1 + (res.atk || 0))) + (pStats.atk || 0) + (Number(custom.flatAtk) || 0);
  const baseHp = Math.round((insCheckpoint.hp || 5000) * (1 + (res.hp || 0))) + (pStats.hp || 0);
  const baseDef = Math.round((insCheckpoint.def || 450) * (1 + (res.def || 0))) + (pStats.def || 0);
  const baseMdef = Math.round((insCheckpoint.mdef || 450) * (1 + (res.mdef || 0))) + (pStats.mdef || 0);

  const staticAtkPct =
    (pBreak.atkPct || 0) +
    (pAmp.atkPct || 0) +
    (passiveMods.atkPct || 0) +
    (Number(custom.atkPct) || 0);

  const staticCritRate =
    baseCritRate +
    (res.cri || 0) +
    (pBreak.critRate || 0) +
    (pAmp.critRate || 0) +
    (passiveMods.critRate || 0) +
    (Number(custom.critRate) || 0);

  const staticCritDmg =
    baseCritDmg +
    (res.cri_dmg || 0) +
    (pBreak.critDmg || 0) +
    (pAmp.critDmg || 0) +
    (passiveMods.critDmg || 0) +
    (Number(custom.critDmg) || 0);

  const staticDmgBonus =
    (res.add_dmg || 0) +
    (pBreak.dmgBonus || 0) +
    (pAmp.dmgBonus || 0) +
    (passiveMods.dmgBonus || 0) +
    (Number(custom.dmgBonus) || 0);

  const staticIncantMight =
    (pBreak.incantMight || 0) + (pAmp.incantMight || 0) + (passiveMods.incantMight || 0);
  const staticUltMight =
    (pBreak.ultMight || 0) + (pAmp.ultMight || 0) + (passiveMods.ultMight || 0);
  const staticPenetration =
    (pBreak.penetration || 0) + (pAmp.penetration || 0) + (passiveMods.penetration || 0);
  const staticHealBonus = (pBreak.healBonus || 0) + (passiveMods.healBonus || 0);
  const staticExtraDmg = pAmp.extraDmg || 0;

  // Classify role for Best-Squad Optimizer
  const hasHealOrShield = [s1, s2, ult].some(
    (sk) => sk && (sk.kind === "heal" || sk.ranks.some((r) => (r.healAtk || 0) > 0 || (r.shieldAtk || 0) > 0))
  );
  const hasTeamBuff = [s1, s2, ult].some(
    (sk) => sk && sk.ranks.some((r) => (r.buffs || []).some((b) => b.side === "allyAll" || b.side === "enemyAll"))
  );

  return {
    id: charData.id,
    nameZh: charData.nameZh,
    nameEn: charData.nameEn,
    afflatus: charData.afflatus,
    dmgType: charData.dmgType,
    rarity: charData.rarity,
    thumb: chosenSkin?.thumb || charData.thumb,
    skinId: chosenSkin?.skinId || "",
    skinNameZh: chosenSkin?.nameZh || "",
    fightSpine: charData.fightSpine,
    skinFightSpine: chosenSkin?.fightSpine || charData.fightSpine,
    psychubeId: psychubeData?.id || null,
    psychubeNameZh: psychubeData?.nameZh || "",
    psychubeNameEn: psychubeData?.nameEn || "",
    insight,
    level,
    resonance,
    portray,
    euphoriaLevel: euphoriaLv,
    portrayScale: implicitPortrayMult,
    multOverride: Number(custom.multScale) || 1.0,
    baseAtk,
    baseHp,
    baseDef,
    baseMdef,
    staticAtkPct,
    staticCritRate,
    staticCritDmg,
    staticDmgBonus,
    staticIncantMight,
    staticUltMight,
    staticPenetration,
    staticHealBonus,
    staticReduction: res.drop_dmg || 0,
    staticCritResist: res.recri || 0,
    staticCritDef: res.cri_def || 0,
    staticExtraDmg,
    hasHealOrShield,
    hasTeamBuff,
    traits,
    skills: { s1, s2, ult },
  };
}

function sumActiveMods(buffList) {
  const acc = {
    atkPct: 0,
    defPct: 0,
    mdefPct: 0,
    allDefPct: 0,
    critRate: 0,
    critResist: 0,
    critDmg: 0,
    critDef: 0,
    dmgBonus: 0,
    dmgRed: 0,
    finalDmgBonus: 0,
    incantMight: 0,
    ultMight: 0,
    penetration: 0,
    extraDmg: 0,
  };
  for (const b of buffList) {
    if (!b.mods) continue;
    for (const [k, v] of Object.entries(b.mods)) {
      if (k in acc) acc[k] += v;
    }
  }
  return acc;
}

function addOrRefreshBuff(list, buffEntry) {
  if (buffEntry.mods?.poisonAtk || buffEntry.mods?.burnStacks) {
    if (list.length < 18) list.push({ ...buffEntry });
    return;
  }
  const existing = list.find((b) => b.key === buffEntry.key);
  if (existing) {
    existing.remaining = Math.max(existing.remaining, buffEntry.remaining);
  } else {
    list.push({ ...buffEntry });
  }
}

function tickBuffs(list) {
  for (let i = list.length - 1; i >= 0; i--) {
    list[i].remaining -= 1;
    if (list[i].remaining <= 0) list.splice(i, 1);
  }
}

function selectLivingEnemyIndices(enemyStates, targetType, primaryIdx = 0) {
  const living = [];
  for (let i = 0; i < enemyStates.length; i++) {
    if (enemyStates[i].hp > 0) living.push(i);
  }
  if (!living.length) return [];
  if (targetType === "aoeAll") return living;
  const primary = living.includes(primaryIdx) ? primaryIdx : living[0];
  if (targetType === "aoe2") {
    const others = living.filter((i) => i !== primary);
    return others.length ? [primary, others[0]] : [primary];
  }
  if (targetType === "single") return [primary];
  return [];
}

/**
 * Simulator damage for one target. Conditional bonuses and minimum damage
 * use estimates where the registry lacks activation rules.
 */
export function computeSingleTargetDamage({
  actor,
  actorBuffs,
  teamAura,
  enemy,
  enemyBuffs,
  rankInfo,
  isUlt,
  isExtra,
  rng,
}) {
  const mult = (Number(rankInfo.mult) || 0) * actor.portrayScale * actor.multOverride;
  const condMult = (Number(rankInfo.condMult) || 0) * 0.5 * actor.portrayScale * actor.multOverride;
  const genesisAtk = (Number(rankInfo.genesisAtk) || 0) * actor.portrayScale * actor.multOverride;

  if (mult <= 0 && condMult <= 0 && genesisAtk <= 0) {
    return { total: 0, direct: 0, genesis: 0, isCrit: false, affState: "neutral" };
  }

  const aMods = sumActiveMods(actorBuffs);
  const eMods = sumActiveMods(enemyBuffs);

  const effAtk = actor.baseAtk * Math.max(0.4, 1 + actor.staticAtkPct + aMods.atkPct);
  const rawEnemyDef = actor.dmgType === "reality" ? enemy.stats.def : enemy.stats.mdef;
  const defModKey = actor.dmgType === "reality" ? "defPct" : "mdefPct";
  const defPctDelta = eMods[defModKey] + eMods.allDefPct;
  const totalPen = Math.min(0.85, actor.staticPenetration + aMods.penetration + (rankInfo.penetration || 0));
  const effDef = Math.max(0, rawEnemyDef * Math.max(0.2, 1 + defPctDelta) * (1 - totalPen));

  // Estimated minimum damage floor.
  const basePool = Math.max(effAtk * 0.10, effAtk - effDef);

  const totalDmgBonus =
    actor.staticDmgBonus + aMods.dmgBonus + aMods.finalDmgBonus + (rankInfo.bonusDmg || 0);
  const effEnemyDmgRed = Math.max(-0.6, (enemy.stats.dmgRed || 0) + eMods.dmgRed);
  const dmgBucket = Math.max(0.30, 1 + totalDmgBonus - effEnemyDmgRed);

  const mightBucket = isUlt
    ? 1 + actor.staticUltMight + aMods.ultMight
    : 1 +
      actor.staticIncantMight +
      aMods.incantMight +
      (isExtra ? actor.staticExtraDmg + (teamAura.extraDmg || 0) : 0);

  const aff = getAfflatusRelation(actor.afflatus, enemy.afflatus, enemy.weaknesses);

  const enemyCritResist = Math.max(0, (enemy.stats.critDef || 0) + eMods.critResist + eMods.critDef);
  const rawCritRate =
    actor.staticCritRate + aMods.critRate + (rankInfo.bonusCritRate || 0) - enemyCritResist;
  const critRate = Math.max(0, Math.min(1, rawCritRate));
  const overflowCritDmg = actor.traits?.critOverflowToDmg && rawCritRate > 1 ? rawCritRate - 1 : 0;
  const enemyCritDmgDef = Math.max(0, (enemy.stats.critDmgDef || 0) + eMods.critDef * 0.5);
  const critDmgMult = Math.max(
    1.10,
    actor.staticCritDmg +
      aMods.critDmg +
      (teamAura.critDmg || 0) +
      (rankInfo.bonusCritDmg || 0) +
      overflowCritDmg -
      enemyCritDmgDef
  );

  const genesisCanCrit = Boolean(rankInfo.genesisCanCrit || actor.traits?.genesisCanCrit);
  const isCrit = rng() < critRate && (mult + condMult > 0 || genesisCanCrit);
  const cMult = isCrit ? critDmgMult : 1.0;

  let direct = 0;
  let genesis = 0;
  if (mult + condMult > 0) {
    direct = Math.round(basePool * dmgBucket * mightBucket * (mult + condMult) * aff.mult * cMult);
  }
  if (genesisAtk > 0) {
    const gCrit = genesisCanCrit ? cMult : 1.0;
    genesis = Math.round(effAtk * genesisAtk * gCrit);
  }

  return { total: direct + genesis, direct, genesis, isCrit, affState: aff.state };
}

/**
 * Backward-compatible helper used by unit tests (aggregates across enemyCount).
 */
export function computeSkillDamage({
  actor,
  actorBuffs,
  teamAura,
  enemy,
  enemyBuffs,
  enemyCount = 1,
  rankInfo,
  isUlt,
  isExtra,
  rng,
}) {
  const hits =
    rankInfo.target === "aoeAll"
      ? Math.max(1, enemyCount)
      : rankInfo.target === "aoe2"
        ? Math.min(2, Math.max(1, enemyCount))
        : rankInfo.target === "single"
          ? 1
          : 0;
  let total = 0;
  let direct = 0;
  let genesis = 0;
  let crits = 0;
  let affState = "neutral";
  for (let i = 0; i < hits; i++) {
    const r = computeSingleTargetDamage({
      actor,
      actorBuffs,
      teamAura,
      enemy,
      enemyBuffs,
      rankInfo,
      isUlt,
      isExtra,
      rng,
    });
    total += r.total;
    direct += r.direct;
    genesis += r.genesis;
    if (r.isCrit) crits += 1;
    affState = r.affState;
  }
  return { total, direct, genesis, crits, hits, affState };
}

/**
 * Enemy counterattack damage onto one ally (mitigated by ally DEF/MDEF & DMG Reduction).
 */
function computeEnemyAttackOnAlly(enemy, enemySkill, ally, allyBuffs, rng) {
  const mult = Number(enemySkill.mult) || 0;
  if (mult <= 0) return { total: 0, isCrit: false, affState: "neutral" };
  const aMods = sumActiveMods(allyBuffs);
  const atk = enemy.stats?.atk || 1100;
  const allyDef =
    (enemy.dmgType === "mental" ? ally.baseMdef : ally.baseDef) *
    Math.max(0.3, 1 + (enemy.dmgType === "mental" ? aMods.mdefPct : aMods.defPct));
  const basePool = Math.max(atk * 0.12, atk - allyDef);
  const aff = getAfflatusRelation(enemy.afflatus, ally.afflatus);
  const dmgRed = Math.max(-0.3, Math.min(0.7, (aMods.dmgRed || 0) + (ally.staticReduction || 0)));
  const isCrit = rng() < 0.12 - (ally.staticCritResist || 0);
  // Balanced scaling so endgame bosses genuinely threaten non-healer teams over 10-12 turns
  const total = Math.round(basePool * mult * aff.mult * (1 - dmgRed) * (isCrit ? Math.max(1,1.25-(ally.staticCritDef || 0)) : 1) * 0.62);
  return { total, isCrit, affState: aff.state };
}

function autoMergeHand(hand, allyStates) {
  let mergedAny = true;
  let merges = 0;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < hand.length - 1; i++) {
      const a = hand[i];
      const b = hand[i + 1];
      if (
        !a.isUlt &&
        !b.isUlt &&
        a.memberIdx === b.memberIdx &&
        a.slot === b.slot &&
        a.rank === b.rank &&
        a.rank < 3
      ) {
        hand.splice(i, 2, {
          uid: a.uid,
          memberIdx: a.memberIdx,
          slot: a.slot,
          rank: a.rank + 1,
          isUlt: false,
          justMerged: true,
        });
        if (allyStates[a.memberIdx] && allyStates[a.memberIdx].hp > 0) {
          allyStates[a.memberIdx].moxie = Math.min(5, allyStates[a.memberIdx].moxie + 1);
        }
        merges += 1;
        mergedAny = true;
        break;
      }
    }
  }
  return merges;
}

function normalizeEnemies(config) {
  if (Array.isArray(config.enemies) && config.enemies.length > 0) {
    return config.enemies;
  }
  const base = config.enemy;
  const cnt = Math.max(1, Math.min(4, Number(base?.count) || 1));
  return Array.from({ length: cnt }, () => base);
}

function scoreCardForAI(card, session, policy) {
  const m = session.members[card.memberIdx];
  const st = session.allyStates[card.memberIdx];
  if (!st || st.hp <= 0) return -999;
  const sk = m.skills[card.slot];
  if (!sk) return -999;
  const rInfo = sk.ranks[Math.min(card.rank - 1, sk.ranks.length - 1)] || sk.ranks[0];
  const livingEnemies = session.enemyStates.filter((e) => e.hp > 0).length;
  const hitCount =
    rInfo.target === "aoeAll"
      ? livingEnemies
      : rInfo.target === "aoe2"
        ? Math.min(2, livingEnemies)
        : rInfo.target === "single"
          ? 1
          : 0;

  if (policy === "random") return 1 + session.rng();

  // Emergency healing priority when an ally drops below 65% HP!
  let sustainScore = 0;
  const minAllyHpRatio = Math.min(
    ...session.allyStates.filter((a) => a.hp > 0).map((a) => a.hp / Math.max(1, a.maxHp))
  );
  if ((rInfo.healAtk || 0) > 0 || sk.kind === "heal") {
    sustainScore = minAllyHpRatio < 0.55 ? 16.0 : minAllyHpRatio < 0.78 ? 6.5 : 0.4;
  } else if ((rInfo.shieldAtk || 0) > 0) {
    sustainScore = minAllyHpRatio < 0.72 ? 8.0 : 1.5;
  }

  let utilityScore = 0;
  for (const bf of rInfo.buffs || []) {
    const key = `${m.id}_${bf.nameZh}`;
    const pool = bf.good ? session.allyStates[0].buffs : session.enemyStates[0]?.buffs || [];
    const alreadyUp = pool.some((x) => x.key === key && x.remaining >= 1);
    if (!alreadyUp) utilityScore += bf.side === "allyAll" || bf.side === "enemyAll" ? 4.4 : 2.0;
  }

  const rawMult = ((rInfo.mult || 0) + (rInfo.genesisAtk || 0) * 1.15) * Math.max(1, hitCount);
  let score = rawMult * (m.baseAtk / 1100) + utilityScore + sustainScore;

  if (card.isUlt) {
    score += rInfo.mult > 0 ? 12.5 : 14.5;
    if (policy === "ult-rush") score += 6.0;
  } else {
    score += (card.rank - 1) * 1.45;
    if (st.moxie === 4) score += 2.3;
    if (rInfo.moxieGain) score += rInfo.moxieGain * (policy === "ult-rush" ? 2.8 : 1.1);
  }
  if (policy === "dps-carry" && card.memberIdx === 0) score *= 1.55;
  return score;
}

/**
 * Shared turn resolution for interactive play and Monte Carlo simulation.
 */
export class InteractiveBattleSession {
  constructor(config, seed = 1999, { automated = false } = {}) {
    this.rng = mulberry32(seed);
    this.seed = seed;
    this._automatic = automated;
    this._turnResolved = true;
    this.challenge = new Challenge(config.scenario);
    this.members = this.challenge.prepareTeam(config.members);
    this.enemies = stageEnemies(normalizeEnemies(config), this.challenge.stage);
    this.maxTurns = Math.trunc(Math.max(3, Math.min(30, Number(config.turns) || 12)));
    this.policy = config.policy || "smart";
    // The fixed-length analysis window is only relevant to automated runs.
    this.stopOnKill = !automated || Boolean(config.stopOnKill);
    this.enemyAttacksEnabled = config.enemyAttacks !== false;

    this.nMembers = this.members.length;
    this.apMax = this.nMembers >= 4 ? 4 : 3;
    this.handCap = this.nMembers >= 4 ? 8 : 7;
    this.turn = 0;
    this.uidCounter = 1;
    this.selectedEnemyIdx = 0;
    this.status = "playing"; // "playing" | "victory" | "defeat" | "ended"

    this.allyStates = this.members.map((m) => ({
      hp: m.baseHp,
      maxHp: m.baseHp,
      shield: 0,
      moxie: 0,
      eureka: 0,
      buffs: [],
    }));

    this.enemyStates = this.enemies.map((e) => ({
      hp: e.stats?.hp ?? 150000,
      maxHp: e.stats?.hp ?? 150000,
      moxie: 0,
      buffs: [],
      intent: null,
    }));

    // Team passive auras
    this.teamAura = { extraDmg: 0, critDmg: 0 };
    this.toothFairyIdx = -1;
    this.babyTeeth = 3;
    for (let i = 0; i < this.nMembers; i++) {
      const tr = this.members[i].traits || {};
      if (tr.teamExtraDmgAura) {
        this.teamAura.extraDmg += tr.teamExtraDmgAura.extraDmg || 0;
        this.teamAura.critDmg += tr.teamExtraDmgAura.critDmg || 0;
      }
      if (tr.teamCritShredAura) {
        this.toothFairyIdx = i;
        this.babyTeeth = 5;
      }
    }

    this.hand = [];
    this.queue = []; // queued actions for current turn: { type: "card", card } | { type: "move", memberIdx }
    this.tuningEnergy = 50;
    this._history = [];
    this.apLeft = this.apMax;

    // Telemetry accumulators
    this.totalDamage = 0;
    this.killTurn = null;
    this.turnDamage = new Array(this.maxTurns).fill(0);
    this.turnCumulative = new Array(this.maxTurns).fill(0);
    this.perMember = this.members.map((m) => ({
      id: m.id,
      nameZh: m.nameZh,
      nameEn: m.nameEn,
      afflatus: m.afflatus,
      dmgType: m.dmgType,
      thumb: m.thumb,
      totalDmg: 0,
      directDmg: 0,
      genesisDmg: 0,
      extraDmg: 0,
      ultDmg: 0,
      healTotal: 0,
      casts: 0,
      ults: 0,
      crits: 0,
      hits: 0,
    }));
    this.allEvents = [];

    this.startNextTurn();
  }

  getLivingAllyCount() {
    return this.allyStates.filter((a) => a.hp > 0).length;
  }

  getLivingEnemyCount() {
    return this.enemyStates.filter((e) => e.hp > 0).length;
  }

  getTotalEnemyHp() {
    let cur = 0;
    let max = 0;
    for (const e of this.enemyStates) {
      cur += Math.max(0, e.hp);
      max += e.maxHp;
    }
    return { cur, max };
  }

  setSelectedEnemy(idx) {
    if (idx >= 0 && idx < this.enemyStates.length && this.enemyStates[idx].hp > 0) {
      this.selectedEnemyIdx = idx;
    }
  }

  _rollEnemyIntents() {
    for (let i = 0; i < this.enemyStates.length; i++) {
      const es = this.enemyStates[i];
      if (es.hp <= 0) {
        es.intent = null;
        continue;
      }
      const skills = this.enemies[i].skills || [];
      const ult = skills.find((s) => s.slot === "ult");
      const normals = skills.filter((s) => s.slot !== "ult");
      if (es.moxie >= 5 && ult) {
        es.intent = ult;
      } else if (normals.length) {
        es.intent = normals[Math.floor(this.rng() * normals.length)];
      } else {
        es.intent = skills[0] || { slot: "s1", nameZh: "攻击", kind: "attack", target: "single", mult: 1.5 };
      }
    }
  }

  startNextTurn() {
    if (this.status !== "playing" || !this._turnResolved) return;
    if (!this.getLivingAllyCount() || !this.getLivingEnemyCount()) {
      this.status = this.getLivingAllyCount() ? "victory" : "defeat";
      this.turnCumulative.fill(this.totalDamage, this.turn);
      return;
    }
    if (this.turn >= this.maxTurns) {
      this.status = this.getLivingEnemyCount() === 0 ? "victory" : "ended";
      return;
    }
    this._turnResolved = false;
    this.turn += 1;
    this.challenge.beginTurn();
    if (this.challenge.bloodtithe) {
      for (const ally of this.allyStates) ally.hp -= Math.floor(ally.hp * .1);
    }
    this.challenge.prepareBoss(this.enemyStates);
    if (this.challenge.raid && !this.challenge.collector) {
      this.enemyStates[0].buffs.push({
        key: "raid_growth", nameZh: "再造", remaining: 1,
        mods: { dmgRed: this.challenge.regularTurns * 0.05 },
      });
    }
    this.queue = [];
    this._history.length = 0;
    this.apMax = Math.min(4, Math.max(1, this.getLivingAllyCount() >= 4 ? 4 : Math.min(3, this.getLivingAllyCount())));
    this.apLeft = this.apMax;

    // Clear justMerged animation flags
    for (const c of this.hand) c.justMerged = false;

    // 1. Tooth Fairy start-of-turn passive debuff trigger
    if (this.toothFairyIdx >= 0 && this.allyStates[this.toothFairyIdx].hp > 0 && this.babyTeeth >= 5) {
      this.babyTeeth -= 5;
      for (const es of this.enemyStates) {
        if (es.hp > 0) {
          addOrRefreshBuff(es.buffs, {
            key: "tf_baby_teeth",
            nameZh: "乳牙削弱",
            remaining: 2,
            mods: { critResist: -0.15, critDef: -0.15 },
          });
        }
      }
    }

    // 2. Remove cards belonging to KO'd allies
    this.hand = this.hand.filter((c) => this.allyStates[c.memberIdx]?.hp > 0);

    // 3. Spawn ready Ultimates for living allies with 5 Moxie
    for (let i = 0; i < this.nMembers; i++) {
      if (
        this.allyStates[i].hp > 0 &&
        this.allyStates[i].moxie >= 5 &&
        this.members[i].skills.ult &&
        !this.hand.some((c) => c.memberIdx === i && c.isUlt)
      ) {
        this.hand.unshift({
          uid: this.uidCounter++,
          memberIdx: i,
          slot: "ult",
          rank: 1,
          isUlt: true,
        });
      }
    }

    // 4. Draw normal incantations up to handCap from living allies
    const livingAllies = [];
    for (let i = 0; i < this.nMembers; i++) {
      if (this.allyStates[i].hp > 0) livingAllies.push(i);
    }
    if (livingAllies.length) {
      let guard = 0;
      while (this.hand.filter((c) => !c.isUlt).length < this.handCap && guard++ < 40) {
        const mIdx = livingAllies[Math.floor(this.rng() * livingAllies.length)];
        const slot = this.rng() < 0.5 ? "s1" : "s2";
        if (!this.members[mIdx].skills[slot]) continue;
        this.hand.push({
          uid: this.uidCounter++,
          memberIdx: mIdx,
          slot,
          rank: 1,
          isUlt: false,
        });
      }
    }
    autoMergeHand(this.hand, this.allyStates);

    // Ensure target points to a living enemy
    if (!this.enemyStates[this.selectedEnemyIdx] || this.enemyStates[this.selectedEnemyIdx].hp <= 0) {
      const firstAlive = this.enemyStates.findIndex((e) => e.hp > 0);
      if (firstAlive >= 0) this.selectedEnemyIdx = firstAlive;
    }

    this._rollEnemyIntents();
  }

  // Cards are replaced on merge and rank-up. Keeping references here preserves
  // exact card positions and ranks, including both halves of a previous merge.
  _savePlan() {
    return {
      hand: this.hand.slice(),
      queue: this.queue.slice(),
      moxie: this.allyStates.map((a) => a.moxie),
      uidCounter: this.uidCounter,
      tuningEnergy: this.tuningEnergy,
      apLeft: this.apLeft,
    };
  }

  _restorePlan(plan) {
    this.hand = plan.hand.slice();
    this.queue = plan.queue.slice();
    this.allyStates.forEach((a, idx) => { a.moxie = plan.moxie[idx]; });
    this.uidCounter = plan.uidCounter;
    this.tuningEnergy = plan.tuningEnergy;
    this.apLeft = plan.apLeft;
  }

  _rememberPlan(type, card, destUid, seed) {
    if (this._automatic) return;
    this._history.push({ type, card, destUid, seed, before: this._savePlan() });
  }

  queueCard(handIndex) {
    if (this.status !== "playing" || this._turnResolved || this.apLeft <= 0) return false;
    if (!Number.isInteger(handIndex) || !this.hand[handIndex]) return false;
    if (this.allyStates[this.hand[handIndex].memberIdx]?.hp <= 0) return false;
    this._rememberPlan("card", this.hand[handIndex]);
    const [card] = this.hand.splice(handIndex, 1);
    this.queue.push({ type: "card", card });
    this.apLeft -= 1;
    const merged = autoMergeHand(this.hand, this.allyStates);
    this.tuningEnergy = Math.min(100, this.tuningEnergy + (merged ? 20 : 10));
    return true;
  }

  _replayPlanStep({ type, card, destUid, seed }) {
    if (type === "reroll") return this._rerollHand(seed);
    const idx = this.hand.findIndex((c) => c.uid === card.uid && c.rank === card.rank);
    if (idx < 0) return false;
    if (type === "upgrade") return this.rankUpHand(idx);
    if (type === "card") return this.queueCard(idx);
    return this.moveCard(idx, this.hand.findIndex((c) => c.uid === destUid));
  }

  // Replay subsequent selections by card identity. Reject the undo atomically if
  // another selection depends on the removed merge or its tuning energy.
  unqueueCard(queueIndex = this.queue.length - 1) {
    if (this.status !== "playing" || !Number.isInteger(queueIndex) || !this.queue[queueIndex]) return false;
    const history = this._history;
    const at = history.findIndex((step) =>
      (step.type === "card" || step.type === "move") && step.before.queue.length === queueIndex
    );
    if (at < 0) return false;
    const current = this._savePlan();
    this._restorePlan(history[at].before);
    this._history = history.slice(0, at);
    for (const step of history.slice(at + 1)) {
      if (!this._replayPlanStep(step)) {
        this._restorePlan(current);
        this._history = history;
        return false;
      }
    }
    return true;
  }

  /**
   * Manual card move/swap in hand (costs 1 AP, grants +1 Moxie, triggers merge if adjacent match!).
   */
  moveCard(fromIdx, toIdx) {
    if (this.status !== "playing" || this._turnResolved || this.apLeft <= 0) return false;
    if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) || fromIdx === toIdx ||
        !this.hand[fromIdx] || !this.hand[toIdx]) {
      return false;
    }
    if (this.allyStates[this.hand[fromIdx].memberIdx]?.hp <= 0) return false;
    this._rememberPlan("move", this.hand[fromIdx], this.hand[toIdx].uid);
    const [moved] = this.hand.splice(fromIdx, 1);
    this.hand.splice(toIdx, 0, moved);
    this.apLeft -= 1;
    if (this.allyStates[moved.memberIdx]?.hp > 0) {
      this.allyStates[moved.memberIdx].moxie = Math.min(5, this.allyStates[moved.memberIdx].moxie + 1);
    }
    this.queue.push({ type: "move", memberIdx: moved.memberIdx, card: moved });
    autoMergeHand(this.hand, this.allyStates);
    this.tuningEnergy = Math.min(100, this.tuningEnergy + 15);
    return true;
  }

  rerollHand() {
    return this._rerollHand();
  }

  _rerollHand(savedSeed) {
    if (this.status !== "playing" || this._turnResolved || this.tuningEnergy < 25) return false;
    const ults = this.hand.filter((c) => c.isUlt);
    const count = this.hand.length - ults.length;
    if (!count) return false;
    const choices = [];
    this.members.forEach((member, memberIdx) => {
      if (this.allyStates[memberIdx].hp <= 0) return;
      for (const slot of ["s1", "s2"]) {
        if (member.skills[slot]) choices.push({ memberIdx, slot });
      }
    });
    if (!choices.length) return false;
    // One draw from the battle RNG per reroll. Undo can replay this draw without
    // changing future critical rolls, even if a different number of cards remains.
    const seed = savedSeed ?? Math.floor(this.rng() * 4294967296);
    this._rememberPlan("reroll", null, null, seed);
    const rng = mulberry32(seed);
    this.hand = ults;
    for (let i = 0; i < count; i++) {
      const choice = choices[Math.floor(rng() * choices.length)];
      this.hand.push({ ...choice, uid: this.uidCounter + i, rank: 1, isUlt: false });
    }
    this.uidCounter += Math.max(count, this.handCap);
    this.tuningEnergy -= 25;
    autoMergeHand(this.hand, this.allyStates);
    return true;
  }

  rankUpHand(index = this.hand.findIndex((c) => !c.isUlt && c.rank < 3)) {
    if (this.status !== "playing" || this._turnResolved || this.tuningEnergy < 50 || !Number.isInteger(index)) return false;
    const card = this.hand[index];
    if (!card || card.isUlt || card.rank >= 3) return false;
    const owner = this.allyStates[card.memberIdx];
    if (!owner || owner.hp <= 0) return false;
    this._rememberPlan("upgrade", card);
    this.hand[index] = { ...card, rank: card.rank + 1, justMerged: true };
    owner.moxie = Math.min(5, owner.moxie + 1);
    this.tuningEnergy -= 50;
    return true;
  }

  autoFillQueue(policy = this.policy) {
    if (this.status !== "playing" || this._turnResolved) return;
    while (this.apLeft > 0 && this.hand.length > 0) {
      // Optional 1-slot merge move for ult-rush policy
      if (policy === "ult-rush" && this.apLeft >= 2) {
        let didMove = false;
        for (let i = 0; i < this.hand.length - 2; i++) {
          const a = this.hand[i];
          const c = this.hand[i + 2];
          if (!a.isUlt && !c.isUlt && a.memberIdx === c.memberIdx && a.slot === c.slot && a.rank === c.rank && a.rank < 3) {
            didMove = this.moveCard(i, i + 1);
            break;
          }
        }
        if (didMove) continue;
      }

      let bestIdx = 0;
      let bestScore = -1e9;
      for (let i = 0; i < this.hand.length; i++) {
        const sc = scoreCardForAI(this.hand[i], this, policy);
        if (sc > bestScore) {
          bestScore = sc;
          bestIdx = i;
        }
      }
      if (!this.queueCard(bestIdx)) break;
    }
  }

  _applySkillBuffs(actorIdx, rankInfo, targetIdxs, skill) {
    if (!rankInfo.buffs?.length) return [];
    const actor = this.members[actorIdx];
    const appliedNames = [];
    for (const bf of rankInfo.buffs) {
      // Periodic effects already consume one tick on the turn they are cast.
      const ticksOnCast = bf.mods?.poisonAtk || bf.mods?.burnStacks;
      const entry = {
        key: `${actor.id}_${bf.nameZh}`,
        nameZh: bf.nameZh,
        remaining: (bf.duration || 2) + (ticksOnCast ? 0 : 1),
        mods: bf.mods,
        sourceIdx: actorIdx,
        sourceSkillId: rankInfo.skillId ?? skill?.id ?? null,
        sourceTimeline: rankInfo.timeline ?? skill?.timeline ?? "",
        sourceAtk: actor.baseAtk * (1 + actor.staticAtkPct),
      };
      if (bf.side === "allyAll") {
        for (const as of this.allyStates) {
          if (as.hp > 0) addOrRefreshBuff(as.buffs, entry);
        }
      } else if (bf.side === "self") {
        addOrRefreshBuff(this.allyStates[actorIdx].buffs, entry);
      } else if (bf.side === "enemyAll") {
        for (const es of this.enemyStates) {
          if (es.hp > 0) addOrRefreshBuff(es.buffs, entry);
        }
      } else {
        for (const ti of targetIdxs) {
          if (this.enemyStates[ti]?.hp > 0) addOrRefreshBuff(this.enemyStates[ti].buffs, entry);
        }
      }
      if (bf.nameZh) appliedNames.push(bf.nameZh);
    }
    return appliedNames;
  }

  _recordEvent(turnEvents, side, actorIdx, details) {
    const actor = side === "ally" ? this.members[actorIdx] : this.enemies[actorIdx];
    const state = side === "ally" ? this.allyStates[actorIdx] : this.enemyStates[actorIdx];
    const { cur, max } = this.getTotalEnemyHp();
    const ev = {
      side, turn: this.turn, actorIdx,
      actorId: actor.id,
      actorNameZh: actor.nameZh,
      actorNameEn: actor.nameEn,
      actorAfflatus: actor.afflatus,
      actorThumb: actor.thumb,
      skinId: actor.skinId ?? "",
      skillId: null,
      timeline: "",
      skillDescArt: "",
      skillIcon: null,
      rank: 1,
      isExtra: false,
      dmgType: actor.dmgType || "reality",
      healTotal: 0,
      buffs: [],
      enemyHpAfter: cur,
      enemyMaxHp: max,
      cumulativeDamage: this.totalDamage,
      moxieAfter: state.moxie,
      eurekaAfter: state.eureka ?? 0,
      snapshotAllies: this._snapshotAllies(),
      snapshotEnemies: this._snapshotEnemies(),
      ...details,
    };
    turnEvents.push(ev);
    this.allEvents.push(ev);
  }

  _resolveAllyHits(actorIdx, rankInfo, targetIdxs, isUlt, isExtra, record) {
    const actor = this.members[actorIdx];
    const as = this.allyStates[actorIdx];
    const results = record ? [] : null;
    let dmgTotal = 0;
    let directDmg = 0;
    let genesisDmg = 0;
    let crits = 0;
    let affState = "neutral";

    for (const ti of targetIdxs) {
      const res = computeSingleTargetDamage({
        actor,
        actorBuffs: as.buffs,
        teamAura: this.teamAura,
        enemy: this.enemies[ti],
        enemyBuffs: this.challenge.cloud
          ? [...this.enemyStates[ti].buffs,{mods:{dmgRed:.1*this.challenge.cloud}}] : this.enemyStates[ti].buffs,
        rankInfo,
        isUlt,
        isExtra,
        rng: this.rng,
      });
      const target = this.enemyStates[ti];
      this.challenge.adjustHit(ti,actorIdx,as,res,isUlt,rankInfo.target);
      if (this.challenge.hit(ti, target, res, isExtra)) {
        this.maxTurns++;
        this.turnDamage.push(0);
        this.turnCumulative.push(0);
      }
      const hpLoss = this.challenge.damage(ti, target, res.total);
      if (record) {
        results.push({
          targetIdx: ti, damage: res.total, direct: res.direct, genesis: res.genesis,
          isCrit: res.isCrit, affState: res.affState, hpAfter: target.hp, hpLoss,
        });
      }
      dmgTotal += res.total;
      directDmg += res.direct;
      genesisDmg += res.genesis;
      if (res.isCrit) crits += 1;
      affState = res.affState;
    }

    this.totalDamage += dmgTotal;
    this.turnDamage[this.turn - 1] += dmgTotal;
    this.perMember[actorIdx].totalDmg += dmgTotal;
    this.perMember[actorIdx].directDmg += directDmg;
    this.perMember[actorIdx].genesisDmg += genesisDmg;
    if (isExtra) this.perMember[actorIdx].extraDmg += dmgTotal;
    if (isUlt) this.perMember[actorIdx].ultDmg += dmgTotal;
    this.perMember[actorIdx].crits += crits;
    if (dmgTotal > 0) this.perMember[actorIdx].hits += targetIdxs.length;
    return { targetIdxs, results, dmgTotal, directDmg, genesisDmg, isCrit: crits > 0, affState };
  }

  _triggerExtraAction(actorIdx, labelZh, followUp, turnEvents, record) {
    const actor = this.members[actorIdx];
    const as = this.allyStates[actorIdx];
    if (!as || as.hp <= 0) return;
    const targetIdxs = selectLivingEnemyIndices(this.enemyStates, followUp.target, this.selectedEnemyIdx);
    if (!targetIdxs.length) return;
    const hits = this._resolveAllyHits(actorIdx, followUp, targetIdxs, false, true, record);
    if (hits.dmgTotal <= 0) return;

    if (record) {
      this._recordEvent(turnEvents, "ally", actorIdx, {
        ...hits,
        skillSlot: "extra",
        skillId: followUp.skillId ?? followUp.id ?? null,
        timeline: followUp.timeline ?? "",
        skillNameZh: labelZh,
        skillTarget: followUp.target,
        skillIcon: actor.skills.s1?.icon || null,
        isExtra: true,
        kind: "attack",
      });
    }

    if (!this.getLivingEnemyCount()) return;
    // Feed ally Eureka (e.g. 37 gains +1 Eureka whenever another ally performs an extra action!)
    for (let j = 0; j < this.nMembers; j++) {
      if (j === actorIdx || this.allyStates[j].hp <= 0) continue;
      const efu = this.members[j].traits?.eurekaFollowUp;
      if (efu) {
        this.allyStates[j].eureka += 1;
        if (this.allyStates[j].eureka >= efu.threshold) {
          this.allyStates[j].eureka -= efu.threshold;
          this._triggerExtraAction(j, "补充算式", efu, turnEvents, record);
        }
      }
    }
  }

  _snapshotAllies() {
    return this.allyStates.map((a) => ({
      hp: a.hp,
      maxHp: a.maxHp,
      shield: a.shield,
      moxie: a.moxie,
      eureka: a.eureka,
    }));
  }

  _snapshotEnemies() {
    return this.enemyStates.map((e) => ({
      hp: e.hp,
      maxHp: e.maxHp,
      moxie: e.moxie,
      intent: e.intent,
    }));
  }

  /**
   * Execute all queued player actions + DoTs + Enemy Intent counterattacks for the current turn.
   * Returns `turnEvents[]` for step-by-step animation on BattleStage.
   */
  executeTurn(record = true) {
    if (this.status !== "playing" || this._turnResolved) return [];
    this._turnResolved = true;
    const turnEvents = [];

    // 1. Resolve queued player cards
    for (const item of this.queue) {
      if (item.type !== "card") continue;
      const card = item.card;
      const actorIdx = card.memberIdx;
      const actor = this.members[actorIdx];
      const as = this.allyStates[actorIdx];
      if (!as || as.hp <= 0) continue;
      if (this.getLivingEnemyCount() === 0) break;

      const sk = actor.skills[card.slot];
      if (!sk) continue;
      const rankInfo = sk.ranks[Math.min(card.rank - 1, sk.ranks.length - 1)] || sk.ranks[0];

      // Update Moxie
      if (card.isUlt) {
        as.moxie = 0;
        this.perMember[actorIdx].ults += 1;
      } else {
        as.moxie = Math.min(5, as.moxie + 1 + (rankInfo.moxieGain || 0));
      }
      this.perMember[actorIdx].casts += 1;
      if (this.toothFairyIdx >= 0 && this.allyStates[this.toothFairyIdx].hp > 0) this.babyTeeth += 1;

      const targetIdxs = selectLivingEnemyIndices(
        this.enemyStates,
        rankInfo.target || "single",
        this.selectedEnemyIdx
      );

      // Apply buffs/debuffs
      const appliedBuffNames = this._applySkillBuffs(actorIdx, rankInfo, targetIdxs, sk);

      // Apply heal / shield
      let healTotal = 0;
      const effAtk = actor.baseAtk * (1 + actor.staticAtkPct + sumActiveMods(as.buffs).atkPct);
      const supportTargets = rankInfo.target === "self" ? [as] : this.allyStates;
      if ((rankInfo.healAtk || 0) > 0 || sk.kind === "heal") {
        const healScale = (rankInfo.healAtk || 0.8) * (1 + actor.staticHealBonus);
        const healAmt = Math.round(effAtk * healScale);
        for (const allySt of supportTargets) {
          if (allySt.hp > 0) {
            const before = allySt.hp;
            allySt.hp = Math.min(allySt.maxHp, allySt.hp + healAmt);
            healTotal += allySt.hp - before;
          }
        }
        this.perMember[actorIdx].healTotal += healTotal;
      }
      if ((rankInfo.shieldAtk || 0) > 0) {
        const shAmt = Math.round(effAtk * rankInfo.shieldAtk);
        for (const allySt of supportTargets) {
          if (allySt.hp > 0) allySt.shield = Math.max(allySt.shield, shAmt);
        }
      }

      const hits = this._resolveAllyHits(actorIdx, rankInfo, targetIdxs, card.isUlt, false, record);

      // Update Eureka on cast
      const efu = actor.traits?.eurekaFollowUp;
      if (efu) as.eureka += 1 + (rankInfo.eurekaGain || 0);

      if (record) {
        this._recordEvent(turnEvents, "ally", actorIdx, {
          ...hits,
          skillSlot: card.slot,
          skillId: rankInfo.skillId ?? sk.id ?? null,
          timeline: rankInfo.timeline ?? sk.timeline ?? "",
          skillNameZh: sk.nameZh,
          skillDescArt: sk.descArt || "",
          skillTarget: rankInfo.target || "single",
          skillIcon: sk.icon || null,
          rank: card.rank,
          kind: sk.kind,
          healTotal,
          buffs: appliedBuffNames,
        });
      }

      if (!this.getLivingEnemyCount()) {
        this.killTurn = this.turn;
        break;
      }

      // Check Eureka follow-up (37 补充算式)
      if (efu && as.eureka >= efu.threshold) {
        as.eureka -= efu.threshold;
        this._triggerExtraAction(actorIdx, "补充算式", efu, turnEvents, record);
      }

      // Check Ultimate Follow-Up (Lucy 动能守恒)
      if (card.isUlt && actor.traits?.ultFollowUp) {
        const ufu = actor.traits.ultFollowUp;
        this._triggerExtraAction(actorIdx, ufu.nameZh || "追击", ufu, turnEvents, record);
      }

      // Check Follow-Up extra actions (Jiu Niangzi / Nautika / Lilya / etc.)
      if (!card.isUlt && hits.dmgTotal > 0 && actor.traits?.followUp) {
        const fu = actor.traits.followUp;
        if (this.rng() < (fu.chance ?? 0.5)) {
          this._triggerExtraAction(actorIdx, fu.nameZh || "额外行动", fu, turnEvents, record);
        }
      }

      if (this.getLivingEnemyCount() === 0 && this.killTurn === null) {
        this.killTurn = this.turn;
        break;
      }
    }

    // 2. End-of-Player-Phase Poison / Burn Genesis DoT ticks on living enemies
    for (let ti = 0; ti < this.enemyStates.length; ti++) {
      const es = this.enemyStates[ti];
      if (es.hp <= 0) continue;
      for (const eb of es.buffs) {
        let tick = 0;
        if (eb.mods?.poisonAtk) tick += Math.round((eb.sourceAtk || 1100) * eb.mods.poisonAtk);
        if (eb.mods?.burnStacks) tick += Math.round((eb.sourceAtk || 1100) * 0.18);
        if (tick <= 0) continue;
        const owner = eb.sourceIdx ?? 0;
        const hpLoss = this.challenge.damage(ti, es, tick);
        this.totalDamage += tick;
        this.turnDamage[this.turn - 1] += tick;
        this.perMember[owner].totalDmg += tick;
        this.perMember[owner].genesisDmg += tick;
        if (record) {
          this._recordEvent(turnEvents, "ally", owner, {
            kind: "dot",
            skillSlot: "dot",
            skillId: eb.sourceSkillId ?? null,
            timeline: eb.sourceTimeline ?? "",
            skillNameZh: eb.nameZh || "持续伤害",
            skillTarget: "single",
            targetIdxs: [ti],
            results: [{
              targetIdx: ti, damage: tick, direct: 0, genesis: tick,
              isCrit: false, affState: "neutral", hpAfter: es.hp, hpLoss,
            }],
            dmgTotal: tick,
            directDmg: 0,
            genesisDmg: tick,
            isCrit: false,
            affState: "neutral",
          });
        }
        if (!es.hp) {
          if (this.killTurn === null && this.getLivingEnemyCount() === 0) this.killTurn = this.turn;
          break;
        }
      }
    }

    this.turnCumulative[this.turn - 1] = this.totalDamage;

    // 3. ENEMY PHASE — surviving enemies cast their declared Intent skills back at our team!
    if (this.enemyAttacksEnabled && this.getLivingEnemyCount() > 0 && this.getLivingAllyCount() > 0) {
      for (let ei = 0; ei < this.enemyStates.length; ei++) {
        const es = this.enemyStates[ei];
        if (es.hp <= 0 || !es.intent || (ei === 0 && this.challenge.witness)) continue;
        const livingAllies = [];
        for (let ai = 0; ai < this.nMembers; ai++) {
          if (this.allyStates[ai].hp > 0) livingAllies.push(ai);
        }
        if (!livingAllies.length) break;

        const eSkill = es.intent;
        if (eSkill.slot === "ult") es.moxie = 0;
        else es.moxie = Math.min(5, es.moxie + 1);

        let targetAllies = [];
        // A support intent can carry a placeholder damage multiplier in the
        // registry. It must never turn into an attack on a random opponent.
        if (eSkill.kind === "attack" || !eSkill.kind) {
          if (eSkill.target === "aoeAll") targetAllies = livingAllies;
          else if (eSkill.target === "aoe2") targetAllies = livingAllies.slice(0, 2);
          else if (!eSkill.target || eSkill.target === "single") {
            targetAllies = [livingAllies[Math.floor(this.rng() * livingAllies.length)]];
          }
        }

        let totalDealt = 0;
        const results = record ? [] : null;
        for (const ai of targetAllies) {
          const { total, isCrit, affState } = computeEnemyAttackOnAlly(
            this.enemies[ei],
            eSkill,
            this.members[ai],
            this.allyStates[ai].buffs,
            this.rng
          );
          const dmg = this.challenge.raid && !this.challenge.collector && ei === 0
            ? Math.round(total * (1 + 0.05 * this.challenge.regularTurns)) : total;
          const as = this.allyStates[ai];
          const absorbed = Math.min(as.shield, dmg);
          const hpLoss = Math.min(as.hp, dmg - absorbed);
          as.shield -= absorbed;
          as.hp -= hpLoss;
          totalDealt += dmg;
          if (record) {
            results.push({
              targetIdx: ai, damage: dmg, direct: dmg, genesis: 0, isCrit, affState,
              hpAfter: as.hp, absorbed, hpLoss,
            });
          }
        }

        if (record) {
          this._recordEvent(turnEvents, "enemy", ei, {
            skillSlot: eSkill.slot,
            skillId: eSkill.skillId ?? eSkill.id ?? null,
            timeline: eSkill.timeline ?? "",
            skillNameZh: eSkill.nameZh,
            skillIcon: eSkill.icon || null,
            skillTarget: eSkill.target,
            kind: eSkill.kind,
            targetIdxs: targetAllies,
            results,
            dmgTotal: totalDealt,
            directDmg: totalDealt,
            genesisDmg: 0,
            isCrit: results.some((r) => r.isCrit),
            affState: results[0]?.affState || "neutral",
          });
        }
      }
    }

    // 4. Tick buff durations & decay shields
    for (const as of this.allyStates) {
      tickBuffs(as.buffs);
      as.shield = Math.round(as.shield * 0.5);
    }
    for (const es of this.enemyStates) tickBuffs(es.buffs);

    // 5. Check victory / defeat / turn cap
    if (this.getLivingAllyCount() === 0) {
      this.status = "defeat";
      this.turnCumulative.fill(this.totalDamage, this.turn);
    } else if (this.stopOnKill && this.getLivingEnemyCount() === 0) {
      this.status = "victory";
      this.turnCumulative.fill(this.totalDamage, this.turn);
    } else if (this.turn >= this.maxTurns) {
      this.status = this.getLivingEnemyCount() === 0 ? "victory" : "ended";
    }

    this.queue = [];
    this._history.length = 0;
    return turnEvents;
  }

  getSummary() {
    const { cur, max } = this.getTotalEnemyHp();
    return {
      seed: this.seed,
      challenge: this.challenge.summary(this.killTurn),
      totalDamage: this.totalDamage,
      meanDpt: this.totalDamage / this.maxTurns,
      cleared: cur <= 0,
      survived: this.getLivingAllyCount() > 0,
      survivors: this.getLivingAllyCount(),
      killTurn: this.killTurn,
      enemyHpRemaining: cur,
      maxEnemyHp: max,
      turnDamage: this.turnDamage,
      turnCumulative: this.turnCumulative,
      perMember: this.perMember,
      events: this.allEvents,
    };
  }
}

/**
 * Simulate one complete automated battle run using InteractiveBattleSession.
 */
export function runSingleBattle(config, seed = 1999, recordEvents = false) {
  const session = new InteractiveBattleSession(config, seed, { automated: true });
  while (session.status === "playing") {
    session.autoFillQueue(config.policy || "smart");
    session.executeTurn(recordEvents);
    if (session.status === "playing") session.startNextTurn();
  }
  return session.getSummary();
}

/**
 * Asynchronous chunked Monte Carlo batch runner.
 */
export async function runMonteCarloAsync(config, options = {}) {
  const iterations = Math.max(10, Math.min(20000, Number(options.iterations) || 1000));
  const baseSeed = (Number(options.seed) >>> 0) || 1999;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  const turns = Math.trunc(Math.max(3, Math.min(30, Number(config.turns) || 12)));
  const nMembers = config.members.length;

  const totals = new Float64Array(iterations);
  const turnSums = new Array(turns).fill(0);
  const turnCumSums = new Array(turns).fill(0);
  const challenge = {mode: new Challenge(config.scenario).rules.mode, score: 0, bossDamage: 0,
    bonus: 0, witnesses: 0, breaks: 0, stars: 0, fullStars: 0};
  const memberAcc = config.members.map((m) => ({
    id: m.id,
    nameZh: m.nameZh,
    nameEn: m.nameEn,
    afflatus: m.afflatus,
    dmgType: m.dmgType,
    thumb: m.thumb,
    totalDmg: 0,
    directDmg: 0,
    genesisDmg: 0,
    extraDmg: 0,
    ultDmg: 0,
    healTotal: 0,
    casts: 0,
    ults: 0,
    crits: 0,
    hits: 0,
  }));

  let clearedCount = 0;
  let survivedCount = 0;
  let killTurnSum = 0;
  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;

  const CHUNK_SIZE = 160;
  for (let i = 0; i < iterations; i++) {
    const r = runSingleBattle(config, baseSeed + i, false);
    const dmg = r.totalDamage;
    totals[i] = dmg;
    sum += dmg;
    if (dmg < minVal) minVal = dmg;
    if (dmg > maxVal) maxVal = dmg;
    if (r.cleared) {
      clearedCount += 1;
      killTurnSum += r.killTurn || turns;
    }
    if (r.survived) survivedCount += 1;
    for (const key of ["score", "bossDamage", "bonus", "witnesses", "breaks", "stars"]) {
      challenge[key] += r.challenge[key];
    }
    if (r.challenge.stars === 4) challenge.fullStars++;
    for (let t = 0; t < r.turnDamage.length; t++) {
      if (t === turnSums.length) {
        turnSums.push(0);
        turnCumSums.push(sum - dmg);
      }
      turnSums[t] += r.turnDamage[t];
    }
    for (let t = 0; t < turnCumSums.length; t++) {
      turnCumSums[t] += r.turnCumulative[t] ?? dmg;
    }
    for (let m = 0; m < nMembers; m++) {
      const src = r.perMember[m];
      const dst = memberAcc[m];
      dst.totalDmg += src.totalDmg;
      dst.directDmg += src.directDmg;
      dst.genesisDmg += src.genesisDmg;
      dst.extraDmg += src.extraDmg;
      dst.ultDmg += src.ultDmg;
      dst.healTotal += src.healTotal;
      dst.casts += src.casts;
      dst.ults += src.ults;
      dst.crits += src.crits;
      dst.hits += src.hits;
    }

    if ((i + 1) % CHUNK_SIZE === 0 && i + 1 < iterations) {
      if (onProgress) onProgress((i + 1) / iterations);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (onProgress) onProgress(1);

  const mean = sum / iterations;
  for (const key of Object.keys(challenge)) if (key !== "mode") challenge[key] /= iterations;
  challenge.stage = stageFor(config.scenario)?.id;
  let sqDiffSum = 0;
  for (let i = 0; i < iterations; i++) {
    const d = totals[i] - mean;
    sqDiffSum += d * d;
  }
  const stdDev = Math.sqrt(sqDiffSum / iterations);

  const sorted = Float64Array.from(totals).sort();
  const pct = (p) => sorted[Math.min(iterations - 1, Math.max(0, Math.floor(p * (iterations - 1))))];
  const p10 = pct(0.10);
  const p25 = pct(0.25);
  const median = pct(0.50);
  const p75 = pct(0.75);
  const p90 = pct(0.90);

  const binCount = 24;
  const span = Math.max(1, maxVal - minVal);
  const bins = Array.from({ length: binCount }, (_, idx) => ({
    start: minVal + (span * idx) / binCount,
    end: minVal + (span * (idx + 1)) / binCount,
    count: 0,
  }));
  for (let i = 0; i < iterations; i++) {
    const bi = Math.min(binCount - 1, Math.floor(((totals[i] - minVal) / span) * binCount));
    bins[bi].count += 1;
  }

  let bestSeed = baseSeed;
  let bestDist = Infinity;
  const probeCount = Math.min(iterations, 200);
  for (let i = 0; i < probeCount; i++) {
    const dist = Math.abs(totals[i] - median);
    if (dist < bestDist) {
      bestDist = dist;
      bestSeed = baseSeed + i;
    }
  }
  const sampleRun = runSingleBattle(config, bestSeed, true);

  const perMemberAvg = memberAcc.map((m) => ({
    ...m,
    meanDmg: m.totalDmg / iterations,
    share: mean > 0 ? m.totalDmg / iterations / mean : 0,
    meanDirect: m.directDmg / iterations,
    meanGenesis: m.genesisDmg / iterations,
    meanExtra: m.extraDmg / iterations,
    meanUlt: m.ultDmg / iterations,
    meanHeal: m.healTotal / iterations,
    meanCasts: m.casts / iterations,
    meanUlts: m.ults / iterations,
    critRateObserved: m.hits > 0 ? m.crits / m.hits : 0,
  }));

  return {
    iterations,
    challenge,
    turns,
    baseSeed,
    mean,
    meanDpt: mean / (turns + challenge.witnesses),
    median,
    stdDev,
    cv: mean > 0 ? stdDev / mean : 0,
    min: minVal,
    max: maxVal,
    p10,
    p25,
    p75,
    p90,
    clearRate: clearedCount / iterations,
    survivalRate: survivedCount / iterations,
    avgClearTurn: clearedCount > 0 ? killTurnSum / clearedCount : null,
    bins,
    turnAvgDmg: Array.from(turnSums, (v) => v / iterations),
    turnAvgCum: Array.from(turnCumSums, (v) => v / iterations),
    perMember: perMemberAvg,
    sampleRun,
  };
}

/**
 * Best-Squad Monte Carlo Optimizer:
 * Evaluates candidate teams across all 142 characters against the user's chosen enemy formation,
 * honoring locked core characters, Afflatus filters, sustain requirement, and optimization objective.
 */
export async function optimizeBestSquadAsync({
  allCharacters,
  allPsychubes,
  builds = new Map(),
  scenario = null,
  enemyAttacks = true,
  enemies,
  lockedCharIds = [],
  squadSize = 4,
  turns = 12,
  policy = "smart",
  afflatusFilter = "all",
  requireSustain = true,
  goal = "balanced", // "dps" | "balanced" | "clear"
  resonance = 10,
  portray = 0,
  seed = 1999,
  onProgress = null,
}) {
  const psychById = new Map(allPsychubes.map((p) => [p.id, p]));
  const pickPsych = (ch) => {
    for (const rid of ch.recPsychubes || []) {
      if (psychById.has(rid)) return psychById.get(rid);
    }
    return allPsychubes.find((p) => (p.sigChars || []).includes(ch.id)) || allPsychubes[0];
  };

  // Pre-build combatants for all eligible characters
  const primaryEnemy = stageEnemies(enemies,stageFor(scenario))[0];
  const isMultiTarget = enemies.length >= 2;
  const lockedSet = new Set(lockedCharIds.filter(Boolean));

  const built = [];
  for (const ch of allCharacters) {
    if (!lockedSet.has(ch.id) && afflatusFilter !== "all" && ch.afflatus !== afflatusFilter) {
      continue;
    }
    const slot = builds.get(ch.id);
    const psy = psychById.get(slot?.psychubeId) || pickPsych(ch);
    const comb = buildMemberCombatant(
      slot || { resonance, portray, psychubeAmp: 1, insight: ch.stats?.insight ?? 3 },
      ch,
      psy
    );

    // Fast individual screening score
    const affMult = getAfflatusRelation(ch.afflatus, primaryEnemy.afflatus,primaryEnemy.weaknesses).mult;
    let skillEv = 0;
    for (const sk of [comb.skills.s1, comb.skills.s2, comb.skills.ult]) {
      if (!sk) continue;
      const r0 = sk.ranks[0];
      const tMult = r0.target === "aoeAll" ? enemies.length : r0.target === "aoe2" ? Math.min(2, enemies.length) : 1;
      skillEv += ((r0.mult || 0) + (r0.genesisAtk || 0) * 1.4) * tMult;
    }
    const tr = comb.traits || {};
    const fuaBonus = tr.eurekaFollowUp || tr.followUp || tr.ultFollowUp ? 1.25 : 1.0;
    const auraBonus = tr.teamExtraDmgAura || tr.teamCritShredAura ? 1.35 : 1.0;
    const dpsScore =
      (comb.baseAtk / 1100) *
      (1 + comb.staticCritRate * (comb.staticCritDmg - 1)) *
      affMult *
      (skillEv + 1.5) *
      fuaBonus *
      (ch.rarity >= 6 ? 1.15 : 0.92);

    built.push({
      char: ch,
      psych: psy,
      combatant: comb,
      dpsScore,
      supportScore: (comb.hasTeamBuff ? 12 : 0) + auraBonus * 6 + (comb.hasHealOrShield ? 10 : 0) + ch.rarity,
      sustainScore: (comb.hasHealOrShield ? 20 : 0) + (comb.hasTeamBuff ? 6 : 0) + ch.rarity * 2,
      isSustain: comb.hasHealOrShield,
      isSupport: comb.hasTeamBuff || Boolean(tr.teamExtraDmgAura || tr.teamCritShredAura),
      isFua: Boolean(tr.eurekaFollowUp || tr.followUp || tr.ultFollowUp || tr.teamExtraDmgAura),
    });
  }

  const byId = new Map(built.map((b) => [b.char.id, b]));
  const lockedEntries = lockedCharIds.map((id) => byId.get(id)).filter(Boolean).slice(0, squadSize);

  const dpsPool = [...built].sort((a, b) => b.dpsScore - a.dpsScore).slice(0, 14);
  const supPool = [...built].filter((b) => b.isSupport).sort((a, b) => b.supportScore - a.supportScore).slice(0, 8);
  const susPool = [...built].filter((b) => b.isSustain).sort((a, b) => b.sustainScore - a.sustainScore).slice(0, 6);

  // Generate diverse candidate squads
  const candKeySet = new Set();
  const candidates = [];
  const pushSquad = (arr) => {
    const uniq = [];
    for (const item of arr) {
      if (item && !uniq.some((u) => u.char.id === item.char.id)) uniq.push(item);
      if (uniq.length === squadSize) break;
    }
    if (uniq.length < squadSize) return;
    if (requireSustain && !uniq.some((u) => u.isSustain)) return;
    const key = uniq.map((u) => u.char.id).sort().join(",");
    if (candKeySet.has(key)) return;
    candKeySet.add(key);
    candidates.push(uniq);
  };

  // Combinatorial archetype builder: DPS + Sub-DPS/Synergy + Buffer + Sustain
  const slotsNeeded = squadSize - lockedEntries.length;
  if (slotsNeeded === 0) {
    pushSquad(lockedEntries);
  } else {
    for (const d1 of dpsPool.slice(0, 9)) {
      for (const sup of supPool.slice(0, 5)) {
        for (const sus of requireSustain ? susPool.slice(0, 4) : dpsPool.slice(1, 5)) {
          pushSquad([...lockedEntries, d1, sup, sus, dpsPool[0]]);
          if (candidates.length >= 42) break;
        }
        if (candidates.length >= 42) break;
      }
      if (candidates.length >= 42) break;
    }
    // Also seed pure Follow-Up synergy squads if 37 / Flutterpage / Jiu / Lucy exist
    const fuaPool = built.filter((b) => b.isFua).sort((a, b) => b.dpsScore - a.dpsScore);
    for (let i = 0; i < Math.min(4, fuaPool.length); i++) {
      for (let j = i + 1; j < Math.min(6, fuaPool.length); j++) {
        pushSquad([...lockedEntries, fuaPool[i], fuaPool[j], susPool[0], supPool[0]]);
      }
    }
    // Fallback fill if afflatus filter restricted pool size
    if (candidates.length < 6) {
      for (let i = 0; i < Math.min(10, dpsPool.length); i++) {
        pushSquad([...lockedEntries, ...dpsPool.slice(i, i + squadSize)]);
      }
    }
  }

  const objectiveOf = (mc) => {
    if (goal === "scenario" && mc.challenge.mode === "bulletin") return mc.challenge.score;
    if (goal === "scenario" && mc.challenge.mode === "flashback") {
      return mc.challenge.stars * 1e7 + mc.clearRate * 1e6 + mc.mean / 100 - (mc.avgClearTurn || 31) * 1000;
    }
    if (goal === "dps") return mc.mean;
    if (goal === "clear") return mc.clearRate * 1_000_000 + mc.mean * 0.5;
    // Balanced: reward both high mean damage AND team survival
    return mc.mean * (0.55 + 0.45 * mc.survivalRate);
  };

  // Stage 1: Fast 36-trial Monte Carlo screening across all candidates
  const screened = [];
  for (let i = 0; i < candidates.length; i++) {
    const squad = candidates[i];
    const mc = await runMonteCarloAsync(
      {
        members: squad.map((s) => s.combatant),
        enemies,
        turns,
        policy,
        enemyAttacks, scenario,
      },
      { iterations: 36, seed }
    );
    screened.push({ squad, mc, score: objectiveOf(mc) });
    if (onProgress) onProgress(0.05 + 0.55 * ((i + 1) / Math.max(1, candidates.length)));
  }

  screened.sort((a, b) => b.score - a.score);

  // Stage 2: High-precision 150-trial Monte Carlo tournament on Top 7 squads
  const finalists = screened.slice(0, 7);
  const ranked = [];
  for (let i = 0; i < finalists.length; i++) {
    const squad = finalists[i].squad;
    const mc = await runMonteCarloAsync(
      {
        members: squad.map((s) => s.combatant),
        enemies,
        turns,
        policy,
        enemyAttacks, scenario,
      },
      { iterations: 150, seed: seed + 500 }
    );
    const tags = [];
    if (squad.filter((s) => s.isFua).length >= 2) tags.push("追击协同");
    if (squad.some((s) => s.isSustain)) tags.push("含续航");
    if (squad.some((s) => getAfflatusRelation(s.char.afflatus, primaryEnemy.afflatus,primaryEnemy.weaknesses).state === "strong")) {
      tags.push("灵感克制");
    }
    if (isMultiTarget) tags.push("对群适配");

    ranked.push({
      memberIds: squad.map((s) => s.char.id),
      challenge: mc.challenge,
      psychubeIds: squad.map((s) => s.psych?.id || null),
      members: squad.map((s) => ({
        id: s.char.id,
        nameZh: s.char.nameZh,
        nameEn: s.char.nameEn,
        afflatus: s.char.afflatus,
        thumb: s.char.thumb,
      })),
      mean: mc.mean,
      meanDpt: mc.meanDpt,
      p10: mc.p10,
      p90: mc.p90,
      clearRate: mc.clearRate,
      survivalRate: mc.survivalRate,
      score: objectiveOf(mc),
      tags,
    });
    if (onProgress) onProgress(0.60 + 0.40 * ((i + 1) / Math.max(1, finalists.length)));
  }

  ranked.sort((a, b) => b.score - a.score);
  return {
    evaluatedCount: candidates.length,
    topSquads: ranked.slice(0, 5),
  };
}
