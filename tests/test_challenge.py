"""Exercise the browser-independent challenge and training modules."""
from pathlib import Path
import subprocess


def test_challenge_engine():
    subprocess.run(
        ["node", "--input-type=module", "-e", """
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Challenge, scenarioRules, starsFor} from "./docs/js/challenge.js";
import {stages42,stageEnemies} from "./docs/js/challenge-stages.js";
import {buildMemberCombatant, runSingleBattle, runMonteCarloAsync, optimizeBestSquadAsync} from "./docs/js/sim-engine.js";
import {compareTraining} from "./docs/js/training.js";
const load = name => JSON.parse(readFileSync("docs/registry/v1/combat/"+name+".json"))[name];
const chars = load("characters"), psychs = load("psychubes"), enemies = load("enemies");
const characters = new Map(chars.map(c => [c.id, c]));
const psychubes = new Map(psychs.map(p => [p.id,p]));
const slots = load("presets")[0].memberIds.map(charId => ({charId, level: 20,
  insight: 3, portray: 1, psychubeId: psychs[0].id, resonance: 8, psychubeAmp: 2, euphoriaLevel: 0}));
const backup = structuredClone(slots);
const members = slots.map(s => buildMemberCombatant(s,characters.get(s.charId),psychs[0]));
const character = characters.get(slots[0].charId);
const stat = level => buildMemberCombatant({...slots[0],level},character,psychs[0]).baseAtk;
assert.ok(stat(1) < stat(20) && stat(20) < stat(60));
assert.equal(stat(60),stat(undefined));
const rules = scenarioRules({mode:"flashback",star2:10,star1:15,breakPercent:0});
assert.equal(rules.breakPercent,0);
assert.deepEqual([null,6,7,10,11,15,16].map(t=>starsFor(t,rules.thresholds)),[0,4,3,3,2,2,1]);
const flash = new Challenge({mode:"flashback",breakHits:2,breakPercent:20});
const target = {hp:900,maxHp:1000};
for (const [index,affState,expected] of [[0,"strong",10],[1,"strong",10],[0,"weak",10],[0,"strong",210]]) {
  const result = {total:10,genesis:0,affState};
  flash.hit(index,target,result,false);
  assert.equal(result.total,expected);
}
const raid = new Challenge({mode:"bulletin"});
raid.beginTurn();
for (let i=0; i<10; i++) raid.hit(0,target,{total:1,affState:"strong"},true);
assert.equal(raid.remaining,100-2*5-3*2-3*6);
raid.damage(0, target, 2400);
assert.equal(target.hp,600);
const enemy = {...enemies[0], stats:{...enemies[0].stats,hp:100,atk:1}};
const config = {members,enemies:[enemy],turns:6,scenario:{mode:"bulletin",concealment:1}};
const result = runSingleBattle(config,1999,true);
assert.equal(result.challenge.witnesses,6);
assert.equal(result.challenge.bonus,2000000);
assert.equal(result.challenge.bossDamage,result.totalDamage);
assert.equal(result.turnDamage.length,12);
assert.ok(result.events.some(e=>e.side==="enemy"));
assert.ok(result.events.every(e=>e.side!=="enemy" || e.turn%2===1));
assert.equal(result.cleared,false);
const mixed = await runMonteCarloAsync({...config,scenario:{mode:"bulletin",concealment:17}},{iterations:20});
assert.equal(mixed.turnAvgCum.at(-1),mixed.mean);
const quick = await runMonteCarloAsync({...config,scenario:{mode:"flashback"}},{iterations:20});
assert.equal(quick.challenge.fullStars,1);
const training = await compareTraining({slots,characters,psychubes,config,seed:1999,iterations:10});
assert.ok(training.rows.some(row=>row.patch.level===30));
assert.ok(training.rows.every((r,i)=>!i || r.score<=training.rows[i-1].score));
assert.deepEqual(slots,backup);
const pool = slots.map(s=>characters.get(s.charId));
const opts = await optimizeBestSquadAsync({...config,allCharacters:pool,allPsychubes:psychs,
  builds:new Map(slots.map(s=>[s.charId,s])),goal:"scenario",requireSustain:false,seed:1999});
const best = opts.topSquads[0];
const team = best.memberIds.map(id=>members.find(m=>m.id===id));
const check = await runMonteCarloAsync({...config,members:team},{iterations:150,seed:2499});
assert.equal(best.score,check.challenge.score);
assert.equal(best.mean,check.mean);
// 4.2 Collector's Edition and the three distinct flashback stages.
assert.equal(stages42.length,6);
assert.equal(new Set(stages42.filter(s=>s.mode==="flashback").flatMap(s=>s.team)).size,12);
for (const stage of stages42) {
  const scenario = {mode:stage.mode,stage:stage.id,concealment:1};
  const wave = stageEnemies(stage.enemies.map(r=>({...enemies.find(e=>e.id===r.id),stats:r.stats})),stage);
  assert.ok(wave.every(e=>e.id && e.weaknesses.length===2));
  const squad = stage.team.map(id=>buildMemberCombatant({},characters.get(id),psychs[0]));
  const run = runSingleBattle({scenario,enemies:wave,members:squad,turns:6,enemyAttacks:false},1999,true);
  assert.equal(run.challenge.bonus,0);
  assert.equal(run.challenge.witnesses,0);
  assert.ok(Number.isFinite(run.totalDamage) && run.totalDamage>0);
  if (stage.id==="trauma3") {
    assert.equal(wave[0].stats.hp,14105700);
    const tide = new Challenge(scenario);
    tide.beginTurn();
    const hit = {direct:100,genesis:0,total:100};
    tide.adjustHit(0,0,{},hit,false,"aoeAll");
    assert.equal(hit.total,35);
  }
}
"""],
        cwd=Path(__file__).resolve().parents[1],
        check=True,
    )
