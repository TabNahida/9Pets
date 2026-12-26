import {stageFor, matchesWeakness} from "./challenge-stages.js";

// Scenario state belongs to a single run. Never mutate registry entries or the
// reusable combatants shared by Monte Carlo trials and the squad optimizer.
export function scenarioRules(input) {
  const number = (key, fallback, min, max) =>
    Math.min(max, Math.max(min, Math.trunc(Number.isFinite(input[key]) ? input[key] : fallback)));
  if (input?.mode === "bulletin") return {
    mode: "bulletin",
    stage:stageFor(input)?.id,
    concealment: number("concealment", 100, 1, 999),
    bonus: number("bonus", 500000, 0, 5000000),
  };
  if (input?.mode === "flashback") return {
    mode: "flashback",
    stage:stageFor(input)?.id,
    thresholds: [6, 10, 15].map((n, i) => number("star" + i, n, 1, 30)).sort((a,b) => a-b),
    breakHits: number("breakHits", 10, 1, 100),
    breakPercent: number("breakPercent", 10, 0, 100),
  };
  return { mode: "standard" };
}

export function starsFor(turn, thresholds) {
  return turn ? 1 + thresholds.filter(limit => turn <= limit).length : 0;
}

export class Challenge {
  constructor(input) {
    this.rules = scenarioRules(input);
    this.raid = this.rules.mode === "bulletin";
    this.flash = this.rules.mode === "flashback";
    this.stage = stageFor(input);
    this.collector = !!this.stage && this.raid;
    this.cloud = 0;
    this.remaining = this.rules.concealment;
    this.bossDamage = this.witnesses = this.breaks = this.regularTurns = 0;
    this.weakHits = [];
  }
  beginTurn() {
    this.witness = this.raid && this.remaining === 0;
    if (this.witness) {
      this.witnesses++;
      this.remaining = this.rules.concealment;
    } else this.regularTurns++;
    this.attacks = this.strong = this.extra = 0;
    this.ultHits = 0;
    if (this.stage?.id === "era") this.attacked = new Set();
  }
  // 109420021/22, 109410131 and 109410341/42. Only the modeled portions
  // of the stage rules apply. Do not grant concealment rewards in 4.2.
  prepareTeam(members) {
    // Activity 14230, optional skills 1004 and 1007.
    if (this.stage?.id === "trauma1" && matchesWeakness(members[0].afflatus, ["Spirit"])) {
      this.bloodtithe = true;
      return members.map(m => ({...m,baseHp:Math.round(m.baseHp*1.05)}));
    }
    if (this.stage?.id === "trauma2") {
      const count = members.filter(m=>matchesWeakness(m.afflatus,this.stage.weak)).length;
      const buff = count >= 4 ? .6 : count >= 2 ? .2 : 0;
      return members.map(m => ({...m, staticDmgBonus:m.staticDmgBonus+buff}));
    }
    if (!this.collector) return members;
    return members.map(member => {
      const factor = matchesWeakness(member.afflatus, this.stage.weak) ? 1.2 : 1;
      return {...member, baseAtk:Math.round(member.baseAtk*factor), baseHp:Math.round(member.baseHp*factor),
        baseDef:Math.round(member.baseDef*factor), baseMdef:Math.round(member.baseMdef*factor),
        staticHealBonus:member.staticHealBonus + (this.stage.id === "era" ? .4 : 0)};
    });
  }
  prepareBoss(enemies) {
    if (this.stage?.id === "hunger" && enemies.slice(1).some(e=>e.hp>0)) {
      this.cloud = Math.min(5,this.cloud+1);
    }
    if (this.stage?.id === "myth") {
      const smoke = 2 - (this.regularTurns-1)%3;
      enemies[0].buffs.push({key:"smoke",remaining:1,mods:{dmgRed:smoke*.25}});
    }
  }
  adjustHit(index, actorIndex, ally, result, isUlt, targetType) {
    if (this.flash && this.stage) {
      const scale = this.regularTurns <= 4 ? .7 : this.regularTurns >= 15 ? 1.3 : this.regularTurns >= 10 ? 1.15 : 1;
      const tide = this.stage.id === "trauma3" && ["aoe2","aoeAll"].includes(targetType) ? .5 : 1;
      result.direct = Math.round(result.direct * scale * tide);
      result.genesis = Math.round(result.genesis * scale * tide);
      result.total = result.direct + result.genesis;
    }
    if (!this.collector || !result.total) return;
    const stage = this.stage.id;
    if (stage === "era" && !this.attacked.has(actorIndex)) {
      ally.hp -= Math.floor(ally.hp*.10);
      this.attacked.add(actorIndex);
    }
    const scale = 1 - .025*this.regularTurns;
    const smoke = stage === "myth" && index === 0 ? 2 - (this.regularTurns-1)%3 : 0;
    result.direct = Math.round(result.direct * scale);
    result.genesis = Math.round(result.genesis * scale * (1 - .15*smoke));
    result.total = result.direct + result.genesis;
    if (stage === "hunger" && index === 0 && isUlt && ++this.ultHits === 2) {
      this.cloud = Math.max(0,this.cloud-3);
    }
  }
  // 3.7 The Cocooned Lament. Count a damaging cast once per boss hit,
  // including an extra action. The registry doesn't encode control reliably.
  hit(index, target, result, extra) {
    if (!result.total) return;
    if (this.flash && result.affState === "strong") {
      this.weakHits[index] = (this.weakHits[index] || 0) + 1;
      if (this.weakHits[index] === this.rules.breakHits) {
        this.weakHits[index] = 0;
        this.breaks++;
        const damage = Math.max(0, Math.min(target.hp - result.total,
          Math.round(target.maxHp * this.rules.breakPercent / 100)));
        result.genesis += damage;
        result.total += damage;
      }
    }
    if (!this.raid || this.collector || index || this.witness || !this.remaining) return;
    const loss = (this.attacks++ < 5 ? 2 : 0)
      + (result.affState === "strong" && this.strong++ < 2 ? 3 : 0)
      + (extra && this.extra++ < 6 ? 3 : 0);
    this.remaining = Math.max(0, this.remaining - loss);
    return this.remaining === 0;
  }
  damage(index, target, amount) {
    if (this.raid && index === 0) {
      this.bossDamage += amount;
      target.hp = target.maxHp - this.bossDamage % target.maxHp;
      return amount;
    }
    const loss = Math.min(target.hp, amount);
    target.hp -= loss;
    return loss;
  }
  summary(killTurn) {
    const bonus = this.raid ? Math.min(4, this.witnesses + Number(this.remaining === 0)) * this.rules.bonus : 0;
    return {
      mode: this.rules.mode, stage:this.stage?.id, score: this.bossDamage + bonus, bossDamage: this.bossDamage,
      witnesses: this.witnesses, bonus, breaks: this.breaks,
      stars: this.flash ? starsFor(killTurn, this.rules.thresholds) : 0,
    };
  }
}
