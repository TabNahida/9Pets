// Reverse: 1999 Combat Theorycraft & Monte Carlo Engine (Pure Vanilla ES Module)
// Zero TypeScript, zero bundler. Deterministic via seeded mulberry32 PRNG.

export const AFFLATUS_LIST = ["Mineral", "Star", "Plant", "Beast", "Spirit", "Intellect"];

// Reverse: 1999 official Afflatus advantage cycle (+30% / -30%)
const ADVANTAGE_MAP = {
  Mineral: "Beast",
  Beast: "Plant",
  Plant: "Star",
  Star: "Mineral",
  Spirit: "Intellect",
  Intellect: "Spirit",
};

// Resonance profile bonuses at Resonance Lv10 (scales cleanly 0..15)
const RESONANCE_PROFILES = {
  crit: { atkPct: 0.20, hpPct: 0.16, critRate: 0.24, critDmg: 0.26, dmgBonus: 0.10 },
  atk: { atkPct: 0.28, hpPct: 0.16, critRate: 0.14, critDmg: 0.16, dmgBonus: 0.14 },
  balanced: { atkPct: 0.22, hpPct: 0.22, critRate: 0.18, critDmg: 0.20, dmgBonus: 0.10 },
};

// Portray multiplier uplift (P0..P5 approximate standard scaling)
const PORTRAY_MULT_SCALE = [1.0, 1.07, 1.14, 1.21, 1.28, 1.38];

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

export function getAfflatusRelation(attackerAff, defenderAff) {
  if (!attackerAff || !defenderAff || defenderAff === "Neutral") {
    return { mult: 1.0, state: "neutral" };
  }
  if (ADVANTAGE_MAP[attackerAff] === defenderAff) {
    return { mult: 1.3, state: "strong" };
  }
  // Spirit <-> Intellect are mutually strong; the 4 main cycle has weak reverse
  if (ADVANTAGE_MAP[defenderAff] === attackerAff) {
    return { mult: 0.7, state: "weak" };
  }
  return { mult: 1.0, state: "neutral" };
}

export function computeResonanceBonus(level = 10, profile = "crit") {
  const lv = Math.max(0, Math.min(15, Number(level) || 0));
  const base = RESONANCE_PROFILES[profile] || RESONANCE_PROFILES.crit;
  // R10 = 1.0x reference; R15 = ~1.28x; R0 = 0
  const factor = lv <= 10 ? lv / 10 : 1 + (lv - 10) * 0.056;
  return {
    atkPct: base.atkPct * factor,
    hpPct: base.hpPct * factor,
    critRate: base.critRate * factor,
    critDmg: base.critDmg * factor,
    dmgBonus: base.dmgBonus * factor,
  };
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

export function buildMemberCombatant(slotCfg, charData, psychubeData) {
  const res = computeResonanceBonus(slotCfg.resonance ?? 10, slotCfg.resProfile || "crit");
  const portray = Math.max(0, Math.min(5, Number(slotCfg.portray) || 0));
  const portrayScale = PORTRAY_MULT_SCALE[portray] || 1.0;

  const pStats = psychubeData?.stats || { atk: 0, hp: 0, def: 0, mdef: 0 };
  const pBreak = psychubeData?.breakMods || {};
  const pAmp = interpolatePsychubeAmp(psychubeData, slotCfg.psychubeAmp ?? 1);
  const passiveMods = charData.passives?.mods || {};
  const traits = charData.passives?.traits || {};
  const custom = slotCfg.overrides || {};

  const baseAtk = (charData.stats?.atk || 1000) + (pStats.atk || 0) + (Number(custom.flatAtk) || 0);
  const baseHp = (charData.stats?.hp || 5000) + (pStats.hp || 0);

  const staticAtkPct =
    res.atkPct +
    (pBreak.atkPct || 0) +
    (pAmp.atkPct || 0) +
    (passiveMods.atkPct || 0) +
    (Number(custom.atkPct) || 0);

  const staticCritRate =
    (charData.stats?.critRate || 0.12) +
    res.critRate +
    (pBreak.critRate || 0) +
    (pAmp.critRate || 0) +
    (passiveMods.critRate || 0) +
    (Number(custom.critRate) || 0);

  const staticCritDmg =
    (charData.stats?.critDmg || 1.45) +
    res.critDmg +
    (pBreak.critDmg || 0) +
    (pAmp.critDmg || 0) +
    (passiveMods.critDmg || 0) +
    (Number(custom.critDmg) || 0);

  const staticDmgBonus =
    res.dmgBonus +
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
  const staticExtraDmg = pAmp.extraDmg || 0;

  const s1 = charData.skills?.find((s) => s.slot === "s1") || null;
  const s2 = charData.skills?.find((s) => s.slot === "s2") || null;
  const ult = charData.skills?.find((s) => s.slot === "ult") || null;

  return {
    id: charData.id,
    nameZh: charData.nameZh,
    nameEn: charData.nameEn,
    afflatus: charData.afflatus,
    dmgType: charData.dmgType,
    rarity: charData.rarity,
    thumb: charData.thumb,
    fightSpine: charData.fightSpine,
    psychubeId: psychubeData?.id || null,
    psychubeNameZh: psychubeData?.nameZh || "",
    psychubeNameEn: psychubeData?.nameEn || "",
    resonance: slotCfg.resonance ?? 10,
    portray,
    portrayScale,
    multOverride: Number(custom.multScale) || 1.0,
    baseAtk,
    baseHp,
    staticAtkPct,
    staticCritRate,
    staticCritDmg,
    staticDmgBonus,
    staticIncantMight,
    staticUltMight,
    staticPenetration,
    staticExtraDmg,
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
  // Stack poison/burn; refresh named stat buffs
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

function resolveHitCount(targetType, enemyCount) {
  if (targetType === "aoeAll") return Math.max(1, enemyCount);
  if (targetType === "aoe2") return Math.min(2, Math.max(1, enemyCount));
  if (targetType === "single") return 1;
  return 0;
}

/**
 * Exact Reverse: 1999 damage resolution for one skill execution.
 */
export function computeSkillDamage({
  actor,
  actorBuffs,
  teamAura,
  enemy,
  enemyBuffs,
  enemyCount,
  rankInfo,
  isUlt,
  isExtra,
  rng,
}) {
  const hitCount = resolveHitCount(rankInfo.target || "single", enemyCount);
  const mult = (Number(rankInfo.mult) || 0) * actor.portrayScale * actor.multOverride;
  const condMult = (Number(rankInfo.condMult) || 0) * 0.5 * actor.portrayScale * actor.multOverride;
  const genesisAtk = (Number(rankInfo.genesisAtk) || 0) * actor.portrayScale * actor.multOverride;

  if (hitCount === 0 || (mult <= 0 && condMult <= 0 && genesisAtk <= 0)) {
    return {
      total: 0,
      direct: 0,
      genesis: 0,
      crits: 0,
      hits: 0,
      affState: "neutral",
    };
  }

  const aMods = sumActiveMods(actorBuffs);
  const eMods = sumActiveMods(enemyBuffs);

  const effAtk = actor.baseAtk * Math.max(0.4, 1 + actor.staticAtkPct + aMods.atkPct);

  const rawEnemyDef = actor.dmgType === "reality" ? enemy.stats.def : enemy.stats.mdef;
  const defModKey = actor.dmgType === "reality" ? "defPct" : "mdefPct";
  const defPctDelta = eMods[defModKey] + eMods.allDefPct;
  const totalPen = Math.min(0.85, actor.staticPenetration + aMods.penetration + (rankInfo.penetration || 0));
  const effDef = Math.max(0, rawEnemyDef * Math.max(0.2, 1 + defPctDelta) * (1 - totalPen));

  // Reverse: 1999 minimum damage protection floor (~10% of Effective ATK)
  const basePool = Math.max(effAtk * 0.10, effAtk - effDef);

  // DMG Bonus & Enemy DMG Reduction bucket
  const totalDmgBonus =
    actor.staticDmgBonus + aMods.dmgBonus + aMods.finalDmgBonus + (rankInfo.bonusDmg || 0);
  const effEnemyDmgRed = Math.max(-0.6, (enemy.stats.dmgRed || 0) + eMods.dmgRed);
  const dmgBucket = Math.max(0.30, 1 + totalDmgBonus - effEnemyDmgRed);

  // Incantation Might / Ultimate Might / Extra Action bucket
  const mightBucket = isUlt
    ? 1 + actor.staticUltMight + aMods.ultMight
    : 1 +
      actor.staticIncantMight +
      aMods.incantMight +
      (isExtra ? actor.staticExtraDmg + (teamAura.extraDmg || 0) : 0);

  // Afflatus advantage
  const aff = getAfflatusRelation(actor.afflatus, enemy.afflatus);

  // Critical hit stats
  const enemyCritResist = Math.max(0, (enemy.stats.critDef || 0) + eMods.critResist + eMods.critDef);
  const rawCritRate =
    actor.staticCritRate +
    aMods.critRate +
    (rankInfo.bonusCritRate || 0) -
    enemyCritResist;
  const critRate = Math.max(0, Math.min(1, rawCritRate));

  const overflowCritDmg =
    actor.traits?.critOverflowToDmg && rawCritRate > 1 ? rawCritRate - 1 : 0;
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

  let totalDirect = 0;
  let totalGenesis = 0;
  let critCount = 0;

  for (let h = 0; h < hitCount; h++) {
    const isCrit = rng() < critRate;
    if (isCrit) critCount += 1;
    const cMult = isCrit ? critDmgMult : 1.0;

    if (mult + condMult > 0) {
      const hitDmg = basePool * dmgBucket * mightBucket * (mult + condMult) * aff.mult * cMult;
      totalDirect += Math.round(hitDmg);
    }
    if (genesisAtk > 0) {
      const gCrit = genesisCanCrit ? (isCrit ? critDmgMult : 1.0) : 1.0;
      totalGenesis += Math.round(effAtk * genesisAtk * gCrit);
    }
  }

  return {
    total: totalDirect + totalGenesis,
    direct: totalDirect,
    genesis: totalGenesis,
    crits: critCount,
    hits: hitCount,
    affState: aff.state,
  };
}

function autoMergeHand(hand, moxieArr) {
  let mergedAny = true;
  let merges = 0;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < hand.length - 1; i++) {
      const a = hand[i];
      const b = hand[i + 1];
      if (!a.isUlt && !b.isUlt && a.memberIdx === b.memberIdx && a.slot === b.slot && a.rank === b.rank && a.rank < 3) {
        hand.splice(i, 2, {
          memberIdx: a.memberIdx,
          slot: a.slot,
          rank: a.rank + 1,
          isUlt: false,
        });
        moxieArr[a.memberIdx] = Math.min(5, moxieArr[a.memberIdx] + 1);
        merges += 1;
        mergedAny = true;
        break;
      }
    }
  }
  return merges;
}

function estimateCardScore(card, members, enemy, enemyCount, actorBuffs, enemyBuffs, policy, moxieArr) {
  const m = members[card.memberIdx];
  const sk = m.skills[card.slot];
  if (!sk) return -1;
  const rInfo = sk.ranks[Math.min(card.rank - 1, sk.ranks.length - 1)] || sk.ranks[0];
  const hitCount = resolveHitCount(rInfo.target || "single", enemyCount);
  const rawMult = ((rInfo.mult || 0) + (rInfo.genesisAtk || 0) * 1.15) * Math.max(1, hitCount);

  if (policy === "random") return 1;

  // Support buffs / debuffs value when not already active on team/enemy
  let utilityScore = 0;
  if (rInfo.buffs && rInfo.buffs.length) {
    for (const bf of rInfo.buffs) {
      const key = `${m.id}_${bf.nameZh}`;
      const targetPool = bf.good ? actorBuffs[0] : enemyBuffs;
      const alreadyUp = targetPool.some((x) => x.key === key && x.remaining >= 1);
      if (!alreadyUp) {
        utilityScore += bf.side === "allyAll" || bf.side === "enemyAll" ? 4.2 : 2.1;
      }
    }
  }

  let score = rawMult * (m.baseAtk / 1100) + utilityScore;

  if (card.isUlt) {
    // Cast Ultimates with high priority; buff/debuff Ults go BEFORE attack Ults!
    score += rInfo.mult > 0 ? 12.0 : 14.5;
    if (policy === "ult-rush") score += 6.0;
  } else {
    // Prefer higher rank incantations
    score += (card.rank - 1) * 1.4;
    // Slight preference to push a 4-moxie unit to 5 moxie for next turn Ult
    if (moxieArr[card.memberIdx] === 4) score += 2.2;
    if (rInfo.moxieGain) score += rInfo.moxieGain * (policy === "ult-rush" ? 2.8 : 1.1);
  }

  if (policy === "dps-carry" && card.memberIdx === 0) {
    score *= 1.55;
  }
  return score;
}

/**
 * Simulate one complete battle run (fixed turns or until boss HP reaches 0).
 */
export function runSingleBattle(config, seed = 1999, recordEvents = false) {
  const rng = mulberry32(seed);
  const { members, enemy, turns = 12, policy = "smart", stopOnKill = false } = config;
  const nMembers = members.length;
  const apPerTurn = nMembers >= 4 ? 4 : 3;
  const handCap = nMembers >= 4 ? 8 : 7;
  const enemyCount = Math.max(1, Number(enemy.count) || 1);

  const maxEnemyHp = (enemy.stats?.hp || 500000) * enemyCount;
  let enemyHp = maxEnemyHp;
  let killTurn = null;

  const moxie = new Array(nMembers).fill(0);
  const eureka = new Array(nMembers).fill(0);
  const memberBuffs = Array.from({ length: nMembers }, () => []);
  const enemyBuffs = [];

  // Team passive auras (e.g., Flutterpage Wind Speed aura, Tooth Fairy Baby Teeth counter)
  const teamAura = { extraDmg: 0, critDmg: 0 };
  let toothFairyIdx = -1;
  let babyTeeth = 3;
  for (let i = 0; i < nMembers; i++) {
    const tr = members[i].traits || {};
    if (tr.teamExtraDmgAura) {
      teamAura.extraDmg += tr.teamExtraDmgAura.extraDmg || 0;
      teamAura.critDmg += tr.teamExtraDmgAura.critDmg || 0;
    }
    if (tr.teamCritShredAura) {
      toothFairyIdx = i;
      babyTeeth = 5; // Insight III starts with 5 teeth!
    }
  }

  // Per-member stats
  const perMember = members.map((m) => ({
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
    casts: 0,
    ults: 0,
    crits: 0,
    hits: 0,
  }));

  const turnDamage = new Array(turns).fill(0);
  const turnCumulative = new Array(turns).fill(0);
  const events = recordEvents ? [] : null;
  const hand = [];
  let totalDamage = 0;

  function applySkillBuffs(actorIdx, rankInfo) {
    if (!rankInfo.buffs || !rankInfo.buffs.length) return [];
    const actor = members[actorIdx];
    const appliedNames = [];
    for (const bf of rankInfo.buffs) {
      const entry = {
        key: `${actor.id}_${bf.nameZh}`,
        nameZh: bf.nameZh,
        remaining: (bf.duration || 2) + 1,
        mods: bf.mods,
        sourceAtk: actor.baseAtk * (1 + actor.staticAtkPct),
      };
      if (bf.side === "allyAll") {
        for (let j = 0; j < nMembers; j++) addOrRefreshBuff(memberBuffs[j], entry);
      } else if (bf.side === "self") {
        addOrRefreshBuff(memberBuffs[actorIdx], entry);
      } else {
        addOrRefreshBuff(enemyBuffs, entry);
      }
      if (bf.nameZh) appliedNames.push(bf.nameZh);
    }
    return appliedNames;
  }

  function triggerExtraAction(actorIdx, labelZh, mult, genesisAtk, targetType, turnNum) {
    const actor = members[actorIdx];
    const res = computeSkillDamage({
      actor,
      actorBuffs: memberBuffs[actorIdx],
      teamAura,
      enemy,
      enemyBuffs,
      enemyCount,
      rankInfo: { mult, genesisAtk, target: targetType },
      isUlt: false,
      isExtra: true,
      rng,
    });
    if (res.total <= 0) return;

    enemyHp = Math.max(0, enemyHp - res.total);
    totalDamage += res.total;
    turnDamage[turnNum - 1] += res.total;
    perMember[actorIdx].totalDmg += res.total;
    perMember[actorIdx].directDmg += res.direct;
    perMember[actorIdx].genesisDmg += res.genesis;
    perMember[actorIdx].extraDmg += res.total;
    perMember[actorIdx].crits += res.crits;
    perMember[actorIdx].hits += res.hits;

    if (recordEvents) {
      events.push({
        turn: turnNum,
        actorIdx,
        actorId: actor.id,
        actorNameZh: actor.nameZh,
        actorNameEn: actor.nameEn,
        skillSlot: "extra",
        skillNameZh: labelZh,
        skillIcon: actor.skills.s1?.icon || null,
        rank: 1,
        isExtra: true,
        kind: "attack",
        dmgType: actor.dmgType,
        dmgTotal: res.total,
        directDmg: res.direct,
        genesisDmg: res.genesis,
        isCrit: res.crits > 0,
        affState: res.affState,
        enemyHpAfter: enemyHp,
        enemyMaxHp: maxEnemyHp,
        moxieAfter: moxie[actorIdx],
        eurekaAfter: eureka[actorIdx],
        buffs: [],
      });
    }

    // Feed ally Eureka (e.g., 37 gains +1 Eureka whenever another ally performs an extra action!)
    for (let j = 0; j < nMembers; j++) {
      if (j === actorIdx) continue;
      const efu = members[j].traits?.eurekaFollowUp;
      if (efu) {
        eureka[j] += 1;
        if (eureka[j] >= efu.threshold) {
          eureka[j] -= efu.threshold;
          triggerExtraAction(j, "补充算式", efu.mult, efu.genesisAtk, efu.target, turnNum);
        }
      }
    }
  }

  for (let turn = 1; turn <= turns; turn++) {
    // 1. Tooth Fairy start-of-turn passive debuff trigger
    if (toothFairyIdx >= 0 && babyTeeth >= 5) {
      babyTeeth -= 5;
      addOrRefreshBuff(enemyBuffs, {
        key: "tf_baby_teeth",
        nameZh: "乳牙削弱",
        remaining: 2,
        mods: { critResist: -0.15, critDef: -0.15 },
      });
    }

    // 2. Generate ready Ultimate cards for members at 5 Moxie
    for (let i = 0; i < nMembers; i++) {
      if (moxie[i] >= 5 && members[i].skills.ult && !hand.some((c) => c.memberIdx === i && c.isUlt)) {
        hand.unshift({ memberIdx: i, slot: "ult", rank: 1, isUlt: true });
      }
    }

    // 3. Draw normal incantations up to handCap
    while (hand.filter((c) => !c.isUlt).length < handCap) {
      const mIdx = Math.floor(rng() * nMembers);
      const slot = rng() < 0.5 ? "s1" : "s2";
      if (!members[mIdx].skills[slot]) continue;
      hand.push({ memberIdx: mIdx, slot, rank: 1, isUlt: false });
    }
    autoMergeHand(hand, moxie);

    // 4. Spend AP for this turn
    let apLeft = apPerTurn;
    while (apLeft > 0 && hand.length > 0) {
      if (stopOnKill && enemyHp <= 0) break;

      // Optional smart merge move: if 2 non-adjacent Rank 1 DPS cards are 1 slot apart & policy allows
      let didMerge = false;
      if (policy === "ult-rush" && apLeft >= 2) {
        for (let i = 0; i < hand.length - 2; i++) {
          const a = hand[i];
          const c = hand[i + 2];
          if (!a.isUlt && !c.isUlt && a.memberIdx === c.memberIdx && a.slot === c.slot && a.rank === c.rank && a.rank < 3) {
            // Move card i next to i+2
            const [moved] = hand.splice(i, 1);
            hand.splice(i + 1, 0, moved);
            moxie[moved.memberIdx] = Math.min(5, moxie[moved.memberIdx] + 1);
            autoMergeHand(hand, moxie);
            apLeft -= 1;
            didMerge = true;
            break;
          }
        }
      }
      if (didMerge) continue;

      // Pick best card according to policy
      let bestIdx = 0;
      if (policy === "random") {
        bestIdx = Math.floor(rng() * hand.length);
      } else {
        let bestScore = -1e9;
        for (let i = 0; i < hand.length; i++) {
          const sc = estimateCardScore(
            hand[i],
            members,
            enemy,
            enemyCount,
            memberBuffs,
            enemyBuffs,
            policy,
            moxie
          );
          if (sc > bestScore) {
            bestScore = sc;
            bestIdx = i;
          }
        }
      }

      const card = hand.splice(bestIdx, 1)[0];
      apLeft -= 1;

      const actorIdx = card.memberIdx;
      const actor = members[actorIdx];
      const sk = actor.skills[card.slot];
      if (!sk) continue;
      const rankInfo = sk.ranks[Math.min(card.rank - 1, sk.ranks.length - 1)] || sk.ranks[0];

      // Update Moxie
      if (card.isUlt) {
        moxie[actorIdx] = 0;
        perMember[actorIdx].ults += 1;
      } else {
        moxie[actorIdx] = Math.min(5, moxie[actorIdx] + 1 + (rankInfo.moxieGain || 0));
      }
      perMember[actorIdx].casts += 1;
      if (toothFairyIdx >= 0) babyTeeth += 1;

      // Apply skill buffs BEFORE damage if buff-type, or alongside attack
      const appliedBuffNames = applySkillBuffs(actorIdx, rankInfo);

      // Compute skill damage
      const res = computeSkillDamage({
        actor,
        actorBuffs: memberBuffs[actorIdx],
        teamAura,
        enemy,
        enemyBuffs,
        enemyCount,
        rankInfo,
        isUlt: card.isUlt,
        isExtra: false,
        rng,
      });

      enemyHp = Math.max(0, enemyHp - res.total);
      totalDamage += res.total;
      turnDamage[turn - 1] += res.total;
      perMember[actorIdx].totalDmg += res.total;
      perMember[actorIdx].directDmg += res.direct;
      perMember[actorIdx].genesisDmg += res.genesis;
      if (card.isUlt) perMember[actorIdx].ultDmg += res.total;
      perMember[actorIdx].crits += res.crits;
      perMember[actorIdx].hits += res.hits;

      // Update Eureka on cast
      const efu = actor.traits?.eurekaFollowUp;
      if (efu) {
        eureka[actorIdx] += 1 + (rankInfo.eurekaGain || 0);
      }

      if (recordEvents) {
        events.push({
          turn,
          actorIdx,
          actorId: actor.id,
          actorNameZh: actor.nameZh,
          actorNameEn: actor.nameEn,
          skillSlot: card.slot,
          skillNameZh: sk.nameZh,
          skillIcon: sk.icon || null,
          rank: card.rank,
          isExtra: false,
          kind: sk.kind,
          dmgType: actor.dmgType,
          dmgTotal: res.total,
          directDmg: res.direct,
          genesisDmg: res.genesis,
          isCrit: res.crits > 0,
          affState: res.affState,
          enemyHpAfter: enemyHp,
          enemyMaxHp: maxEnemyHp,
          moxieAfter: moxie[actorIdx],
          eurekaAfter: eureka[actorIdx],
          buffs: appliedBuffNames,
        });
      }

      // Check Eureka follow-up (e.g., 37 补充算式)
      if (efu && eureka[actorIdx] >= efu.threshold) {
        eureka[actorIdx] -= efu.threshold;
        triggerExtraAction(actorIdx, "补充算式", efu.mult, efu.genesisAtk, efu.target, turn);
      }

      // Check Ultimate Follow-Up (e.g., Lucy 动能守恒)
      if (card.isUlt && actor.traits?.ultFollowUp) {
        const ufu = actor.traits.ultFollowUp;
        triggerExtraAction(actorIdx, ufu.nameZh || "追击", ufu.mult, 0, ufu.target, turn);
      }

      // Check Standard Follow-Up / Extra Action (e.g., Jiu Niangzi, Lilya, Nautika)
      if (!card.isUlt && res.total > 0 && actor.traits?.followUp) {
        const fu = actor.traits.followUp;
        if (rng() < (fu.chance || 0.5)) {
          triggerExtraAction(actorIdx, fu.nameZh || "额外行动", fu.mult, 0, fu.target, turn);
        }
      }

      // Re-merge any newly adjacent cards after removal!
      autoMergeHand(hand, moxie);

      if (enemyHp <= 0 && killTurn === null) {
        killTurn = turn;
        if (stopOnKill) break;
      }
    }

    // 5. End of Turn: Poison / Burn Genesis DoT ticks on enemy!
    let dotTotal = 0;
    for (const eb of enemyBuffs) {
      if (eb.mods?.poisonAtk) {
        dotTotal += Math.round((eb.sourceAtk || 1100) * eb.mods.poisonAtk) * enemyCount;
      }
      if (eb.mods?.burnStacks) {
        dotTotal += Math.round((eb.sourceAtk || 1100) * 0.18) * enemyCount;
      }
    }
    if (dotTotal > 0) {
      enemyHp = Math.max(0, enemyHp - dotTotal);
      totalDamage += dotTotal;
      turnDamage[turn - 1] += dotTotal;
      // Attribute DoT to poison/burn core unit or slot 0
      const dotOwner = Math.max(
        0,
        members.findIndex((m) => m.traits?.poisonCore || m.traits?.burnCore)
      );
      perMember[dotOwner].totalDmg += dotTotal;
      perMember[dotOwner].genesisDmg += dotTotal;
      if (enemyHp <= 0 && killTurn === null) killTurn = turn;
    }

    turnCumulative[turn - 1] = totalDamage;

    // 6. Tick buff durations
    for (let i = 0; i < nMembers; i++) tickBuffs(memberBuffs[i]);
    tickBuffs(enemyBuffs);

    if (stopOnKill && enemyHp <= 0) {
      for (let rest = turn; rest < turns; rest++) {
        turnCumulative[rest] = totalDamage;
      }
      break;
    }
  }

  return {
    seed,
    totalDamage,
    meanDpt: totalDamage / turns,
    cleared: enemyHp <= 0,
    killTurn,
    enemyHpRemaining: enemyHp,
    maxEnemyHp,
    turnDamage,
    turnCumulative,
    perMember,
    events,
  };
}

/**
 * Asynchronous chunked Monte Carlo batch runner (keeps UI 60fps responsive).
 */
export async function runMonteCarloAsync(config, options = {}) {
  const iterations = Math.max(10, Math.min(20000, Number(options.iterations) || 1000));
  const baseSeed = (Number(options.seed) >>> 0) || 1999;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  const turns = config.turns || 12;
  const nMembers = config.members.length;

  const totals = new Float64Array(iterations);
  const turnSums = new Float64Array(turns);
  const turnCumSums = new Float64Array(turns);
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
    casts: 0,
    ults: 0,
    crits: 0,
    hits: 0,
  }));

  let clearedCount = 0;
  let killTurnSum = 0;
  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;

  const CHUNK_SIZE = 200;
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
    for (let t = 0; t < turns; t++) {
      turnSums[t] += r.turnDamage[t];
      turnCumSums[t] += r.turnCumulative[t];
    }
    for (let m = 0; m < nMembers; m++) {
      const src = r.perMember[m];
      const dst = memberAcc[m];
      dst.totalDmg += src.totalDmg;
      dst.directDmg += src.directDmg;
      dst.genesisDmg += src.genesisDmg;
      dst.extraDmg += src.extraDmg;
      dst.ultDmg += src.ultDmg;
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

  // Build 24-bin histogram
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

  // Pick a clean representative run closest to median for Battle Stage replay!
  let bestSeed = baseSeed;
  let bestDist = Infinity;
  const probeCount = Math.min(iterations, 250);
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
    meanCasts: m.casts / iterations,
    meanUlts: m.ults / iterations,
    critRateObserved: m.hits > 0 ? m.crits / m.hits : 0,
  }));

  return {
    iterations,
    turns,
    baseSeed,
    mean,
    meanDpt: mean / turns,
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
    avgClearTurn: clearedCount > 0 ? killTurnSum / clearedCount : null,
    bins,
    turnAvgDmg: Array.from(turnSums, (v) => v / iterations),
    turnAvgCum: Array.from(turnCumSums, (v) => v / iterations),
    perMember: perMemberAvg,
    sampleRun,
  };
}
