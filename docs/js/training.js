import {buildMemberCombatant, levelCap, runMonteCarloAsync} from "./sim-engine.js";
import {boardFor} from "./resonance.js";

// Compare one change at a time. Never write trial builds into the saved roster.
export function trainingOptions(slot, character) {
  const {insight, resonance, psychubeAmp, euphoriaLevel} = slot;
  const cap = levelCap(insight);
  const options = [];
  const offer = (label, patch) => options.push({label, patch});
  if (slot.level < cap) {
    const level = Math.min(cap, slot.level + 10);
    offer(`Lv.${slot.level} → ${level}`, {level});
  } else if (insight < character.stats.insight) {
    offer(`I${insight} → I${insight + 1} Lv.1`, {insight: insight + 1, level: 1});
  }
  if (resonance < Math.min(insight * 5, boardFor(character.id).max)) {
    offer(`R${resonance} → R${resonance + 1}`, {resonance: resonance + 1, resTiles: undefined});
  }
  if (psychubeAmp < 5) offer(`A${psychubeAmp} → A${psychubeAmp + 1}`, {psychubeAmp: psychubeAmp + 1});
  if (insight === 3 && character.euphoria?.levels.some(l => l.level > euphoriaLevel)) {
    offer(`E${euphoriaLevel} → E${euphoriaLevel + 1}`, {euphoriaLevel: euphoriaLevel + 1});
  }
  return options;
}

export async function compareTraining({slots, characters, psychubes, config, seed, iterations = 100, cancelled}) {
  const build = s => buildMemberCombatant(s, characters.get(s.charId), psychubes.get(s.psychubeId));
  const baseline = slots.map(build);
  const simulate = members => runMonteCarloAsync({...config, members}, {iterations, seed});
  const base = await simulate(baseline);
  const rows = [];
  for (const [index, slot] of slots.entries()) {
    for (const option of trainingOptions(slot, characters.get(slot.charId))) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (cancelled?.()) return null;
      const members = baseline.slice();
      members[index] = build({...slot, ...option.patch});
      const trial = await simulate(members);
      const gain = trial.mean - base.mean;
      const stars = trial.challenge.stars - base.challenge.stars;
      const score = trial.challenge.score - base.challenge.score;
      const survival = trial.survivalRate - base.survivalRate;
      const clear = trial.clearRate - base.clearRate;
      const faster = base.avgClearTurn && trial.avgClearTurn ? base.avgClearTurn - trial.avgClearTurn : 0;
      rows.push({...option, index, gain, survival, clear, stars, score, faster});
    }
  }
  const mode = base.challenge.mode;
  rows.sort((a,b) => (mode === "bulletin" ? b.score - a.score : b.stars - a.stars)
    || b.clear - a.clear || b.survival - a.survival || b.faster - a.faster || b.gain - a.gain);
  return {base, rows};
}
