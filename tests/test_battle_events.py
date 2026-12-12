"""Node checks for battle resolution using synthetic fixtures and the local registry."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]

FIXTURE = r"""
import assert from "node:assert/strict";
import {
  buildMemberCombatant, InteractiveBattleSession, runSingleBattle
} from "./docs/js/sim-engine.js";

function member(id) {
  return buildMemberCombatant({ resonance: 0, overrides: { critRate: 1 } }, {
    id, nameZh: id, afflatus: "Mineral", dmgType: "reality",
    stats: { atk: 1000, def: 300, mdef: 400, hp: 50000 },
    skins: [{ skinId: id + "-coat" }],
    skills: ["s1", "s2", "ult"].map((slot, i) => ({
      id: 100 + i, nameZh: slot, slot, kind: "attack", timeline: "cast-" + i,
      ranks: [{ mult: 1, genesisAtk: .1, target: "aoeAll" }],
    })),
  });
}

function config() {
  return {
    members: [member("A"), member("B"), member("C")],
    enemies: ["Beast", "Star"].map((afflatus, i) => ({
      id: "enemy-" + i, skinId: 300 + i, afflatus,
      stats: { hp: 100000, atk: 1000, def: 200 + 400 * i, critDef: i * 2 },
      skills: [{ slot: "s1", id: 400 + i, kind: "attack", mult: 1.4, target: "aoeAll" }],
    })),
    turns: 5, enemyAttacks: true,
  };
}
function card(uid, memberIdx, slot = "s1", rank = 1) {
  return { uid, memberIdx, slot, rank, isUlt: slot === "ult" };
}
function session() {
  const s = new InteractiveBattleSession(config(), 546);
  s.hand = [card(1, 0), card(2, 1), card(3, 0), card(4, 2, "s2"), card(5, 2, "ult")];
  s.allyStates.forEach(a => a.moxie = 0);
  return s;
}
function plan(s) {
  return structuredClone([s.hand, s.queue, s.apLeft, s.tuningEnergy, s.allyStates, s.uidCounter]);
}
"""


def _run_js(script: str):
    proc = subprocess.run(
        ["node", "--input-type=module"],
        cwd=ROOT,
        input=FIXTURE + script,
        encoding="utf-8",
        capture_output=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr


def test_battle_camera_timing_and_recovery():
    _run_js(r"""
import { actionTiming, createShot, blockActors, shotCamera, shotTime } from "./docs/js/battle-direction.js";
const ev = { actorId: "3066", skillSlot: "s1", side: "ally", results: [{damage: 125}], dmgType: "mental" };
const cue = { launchMs: 320, impactMs: 900, durationMs: 1700 };
assert.equal(actionTiming(ev, 2).launchMs, 880);
assert.equal(actionTiming(ev, 2).impactMs, 1220);
for (const speed of [1, 1.5, 2]) {
  const time = actionTiming(ev, 2, speed, cue);
  assert.equal(time.impactMs, 900 / speed);
  assert.equal(time.totalMs, Math.round(1700 / speed));
  for (const w of [390, 1280]) {
    const unit = x => ({visualHeight: 178, visualY: 490, visualX: w * x});
    const shot = createShot(ev, unit(.8), [unit(.12), unit(.37)], {}, time, speed, false);
    shot.started = 0;
    const held = shotTime(shot, (shot.freezeAt + .013) * 1000 / speed);
    assert.equal(held, shot.freezeAt);
    assert.equal(shotTime(shot, time.totalMs + 2), shot.end);
    shot.t = shot.hit;
    blockActors(shot, w, 720);
    const camera = shotCamera(shot);
    assert(camera.zoom > 1);
    for (const target of shot.targets) {
      const x = (target.x - w / 2) * camera.zoom + w / 2 + camera.x;
      assert(x > 0 && x < w);
    }
    shot.t = shot.end;
    blockActors(shot, w, 720);
    const home = shotCamera(shot);
    assert(Math.abs(home.zoom - 1) < .001 && Math.hypot(home.x, home.y) < .01);
    const reduced = createShot(ev, unit(.8), [unit(.12)], {}, time, speed, true);
    reduced.t = reduced.hit;
    blockActors(reduced, w, 720);
    assert.deepEqual(shotCamera(reduced), { zoom: 1, x: 0, y: 0 });
    assert.equal(reduced.stop, 0);
  }
}
for (const kind of ["heal", "buff", "debuff"]) {
  const shot = createShot({...ev, kind, results: []}, null, [], {}, actionTiming(ev, 2), 1, false);
  assert.equal(shot.kind, kind);
  assert.equal(shot.support, kind !== "debuff");
  assert.equal(shot.stop, 0);
}
""")


def test_per_target_results_for_cards_followups_and_counterattacks():
    _run_js(r"""
const s = session();
s.members[1].traits.followUp = { target: "aoeAll", mult: .5, chance: 1, skillId: 1010, timeline: "follow" };
s.allyStates[0].shield = 10000;
s.rng = () => 0;
assert(s.queueCard(1));
const events = s.executeTurn();
const [normal, extra, counter] = events;
assert.deepEqual([normal.skillId, normal.timeline, normal.skinId], [100, "cast-0", "B-coat"]);
assert.deepEqual([extra.skillSlot, extra.skillId, extra.timeline], ["extra", 1010, "follow"]);
assert.equal(counter.side, "enemy");
assert.equal(counter.skillId, 400);
assert.equal(counter.skinId, 300);
assert(counter.results[0].absorbed > 0 && counter.results[0].hpLoss === 0);
assert(counter.results[1].hpLoss > 0 && counter.results[1].isCrit);
for (const ev of [normal, extra]) {
  assert.deepEqual(ev.results.map(r => r.isCrit), [true, false]);
  assert.deepEqual(ev.results.map(r => r.affState), ["strong", "weak"]);
  assert(ev.results[0].damage > ev.results[1].damage);
}
let total = 0;
for (const ev of events) {
  const targets = ev.side === "ally" ? ev.snapshotEnemies : ev.snapshotAllies;
  assert.deepEqual(ev.results.map(r => r.targetIdx), ev.targetIdxs);
  for (const r of ev.results) {
    assert.equal(r.damage, r.direct + r.genesis);
    assert.equal(r.hpAfter, targets[r.targetIdx].hp);
  }
  assert.equal(ev.results.reduce((n, r) => n + r.damage, 0), ev.dmgTotal);
  if (ev.side === "ally") total += ev.dmgTotal;
  assert.equal(ev.cumulativeDamage, total);
}
assert.equal(s.totalDamage, total);
assert.equal(s.perMember[1].extraDmg, extra.dmgTotal);
""")


def test_separate_periodic_damage_uses_original_source_and_stops_at_death():
    _run_js(r"""
const s = session();
s.stopOnKill = true;
for (const enemy of s.enemyStates) enemy.hp = 220;
for (const [idx, mods] of [[0, { poisonAtk: .1 }], [1, { burnStacks: 1 }]]) {
  s.members[idx].skills.s1.ranks[0] = {
    target: "aoeAll", mult: 0, buffs: [{ nameZh: "status-" + idx, side: "enemyAll", mods }]
  };
}
assert(s.queueCard(0));
assert(s.queueCard(0));
assert(s.queueCard(0));
const events = s.executeTurn();
const ticks = events.filter(ev => ev.kind === "dot");
assert.equal(ticks.length, 4);
assert.deepEqual(ticks.map(ev => ev.actorId), ["A", "B", "A", "B"]);
assert.deepEqual(ticks.map(ev => ev.results[0].hpLoss), [100, 120, 100, 120]);
for (const tick of ticks) {
  assert.equal(tick.side, "ally");
  assert.equal(tick.skillSlot, "dot");
  assert.equal(tick.results[0].genesis, tick.dmgTotal);
  assert.equal(tick.skillId, 100);
  assert.equal(tick.timeline, "cast-0");
}
assert.equal(s.perMember[0].genesisDmg, 200);
assert.equal(s.perMember[1].genesisDmg, 360);
assert.equal(events.at(-1).enemyHpAfter, 0);
assert.equal(events.at(-1).cumulativeDamage, s.totalDamage);
assert.equal(s.killTurn, 1);
assert.equal(s.status, "victory");
""")


def test_undo_reverses_merges_moves_energy_and_preserves_independent_actions():
    _run_js(r"""
const s = session();
const initial = plan(s);
assert(s.queueCard(1));
assert.equal(s.hand[0].rank, 2);
assert.equal(s.allyStates[0].moxie, 1);
assert.equal(s.tuningEnergy, 70);
assert(s.unqueueCard(0));
assert.deepEqual(plan(s), initial);
assert(s.moveCard(0, 1));
assert.equal(s.allyStates[0].moxie, 2);
assert.equal(s.tuningEnergy, 65);
assert(s.unqueueCard());
assert.deepEqual(plan(s), initial);

assert(s.queueCard(1));
assert(s.queueCard(0));
const dependent = plan(s);
assert(!s.unqueueCard(0));
assert.deepEqual(plan(s), dependent);
assert(s.unqueueCard(1));
assert(s.queueCard(1));
assert(s.unqueueCard(0));
const direct = session();
assert(direct.queueCard(3));
assert.deepEqual(plan(s), plan(direct));
assert(s.unqueueCard());
assert.deepEqual(plan(s), initial);
""")


def test_tuning_determinism_and_recording_are_independent():
    _run_js(r"""
const s = session(), other = session();
assert(s.queueCard(1));
assert(s.rerollHand());
assert(s.unqueueCard(0));
assert(other.rerollHand());
assert.deepEqual(plan(s), plan(other));
assert.equal(s.rng(), other.rng());
assert.equal(s.tuningEnergy, 25);
assert.deepEqual(s.hand.filter(c => c.isUlt), [card(5, 2, "ult")]);
assert(!s.rankUpHand());
const upgrade = session();
assert(!upgrade.rankUpHand(4));
assert(upgrade.rankUpHand());
assert.equal(upgrade.hand[0].rank, 2);
assert.equal(upgrade.allyStates[0].moxie, 1);
assert.equal(upgrade.tuningEnergy, 0);
assert(!upgrade.rerollHand());

const cfg = config();
cfg.members[1].skills.s1.ranks[0].buffs = [{ side: "enemyAll", mods: { poisonAtk: .1 } }];
cfg.members[0].traits.followUp = { chance: .5, target: "aoe2", mult: .55 };
for (const policy of ["random", "smart", "ult-rush"]) {
  cfg.policy = policy;
  const recorded = runSingleBattle(cfg, 3456, true);
  const silent = runSingleBattle(cfg, 3456, false);
  assert(recorded.events.length);
  assert.deepEqual({ ...recorded, events: [] }, silent);
  assert.deepEqual(recorded, runSingleBattle(cfg, 3456, true));
}
""")


def test_early_victory_and_defeat_preserve_cumulative_totals_and_end_actions():
    _run_js(r"""
const s = session();
s.enemyStates.forEach(enemy => { enemy.hp = 1; });
assert(s.queueCard(0));
assert(s.queueCard(0));
const [win, ...later] = s.executeTurn();
assert.equal(s.status, "victory");
assert.equal(s.killTurn, 1);
assert.equal(later.length, 0);
assert.equal(s.perMember[1].casts, 0);
assert.deepEqual(s.turnCumulative, Array(5).fill(win.dmgTotal));
assert.deepEqual(s.executeTurn(), []);
assert(!s.queueCard(0));

const cfg = config();
cfg.members.forEach(m => { m.baseHp = 1; });
const loss = runSingleBattle(cfg, 54, true);
assert(!loss.survived);
assert.equal(loss.events.filter(e => e.side === "enemy").length, 1);
assert(loss.totalDamage > 0);
assert.deepEqual(loss.turnCumulative, Array(5).fill(loss.totalDamage));
assert.deepEqual(loss.turnDamage, [loss.totalDamage, 0, 0, 0, 0]);

cfg.members.forEach(m => { m.baseHp = 10000; });
cfg.enemies.forEach(e => { e.stats.hp = 1; });
for (const stopOnKill of [false, true]) {
  const run = runSingleBattle({ ...cfg, stopOnKill }, 55, true);
  assert.equal(run.events.length, 1);
  assert.equal(run.totalDamage, run.events[0].dmgTotal);
  assert.deepEqual(run.turnCumulative, Array(5).fill(run.totalDamage));
}
""")


def test_periodic_duration_targets_and_turn_resolution_are_independent():
    _run_js(r"""
const s = session();
s.enemyAttacksEnabled = false;
s.members[0].skills.s1.ranks[0] = {
  target: "aoeAll", mult: 0,
  buffs: [{ nameZh: "toxin", side: "enemyAll", duration: 2, mods: { poisonAtk: .1 } }]
};
assert(s.queueCard(0));
s.startNextTurn();
assert.equal(s.turn, 1);
assert.equal(s.executeTurn().filter(e => e.kind === "dot").length, 2);
const [a, b] = s.enemyStates;
assert.notEqual(a.buffs[0], b.buffs[0]);
assert.equal(a.buffs[0].remaining, 1);
assert.equal(b.buffs[0].remaining, 1);
assert.deepEqual(s.executeTurn(), []);
assert(!s.queueCard(0));
assert(!s.rerollHand());
s.startNextTurn();
assert.equal(s.executeTurn().filter(e => e.kind === "dot").length, 2);
s.startNextTurn();
assert.deepEqual(s.executeTurn(), []);
assert.equal(s.totalDamage, 400);
""")


def test_self_support_never_hits_opponents_and_dead_actors_cannot_cast():
    _run_js(r"""
const s = session();
s.allyStates.forEach(a => { a.hp -= 1000; });
s.members[0].skills.s1.ranks[0] = { target: "self", healAtk: .5, shieldAtk: .25, mult: 0 };
s.enemyStates[0].intent = { slot: "ult", kind: "buff", target: "self", mult: 2.8 };
s.enemyStates[1].intent = { slot: "s1", kind: "buff", target: "allyAll", mult: 2 };
assert(s.queueCard(0));
assert(s.queueCard(0));
s.allyStates[1].hp = 0;
const events = s.executeTurn();
assert.equal(events[0].healTotal, 500);
assert.equal(events[0].snapshotAllies[0].shield, 250);
assert.equal(events[0].snapshotAllies[2].shield, 0);
assert.equal(s.perMember[1].casts, 0);
assert.equal(s.allyStates[1].hp, 0);
assert.equal(s.allyStates[2].hp, 49000);
for (const ev of events.filter(e => e.side === "enemy")) {
  assert.deepEqual(ev.results, []);
  assert.equal(ev.dmgTotal, 0);
}
s.startNextTurn();
assert(s.hand.every(c => c.memberIdx !== 1));
assert.equal(s.apMax, 2);
""")


def test_noncritical_genesis_does_not_inflate_critical_or_followup_stats():
    _run_js(r"""
const s = session();
s.enemyAttacksEnabled = false;
s.rng = () => 0;
s.members[0].skills.s1.ranks[0] = { target: "single", genesisAtk: .4, genesisCanCrit: false };
s.members[0].traits.followUp = { target: "single", mult: .5, chance: 0 };
assert(s.queueCard(0));
const events = s.executeTurn();
assert.equal(events.length, 1);
assert.equal(events[0].results[0].isCrit, false);
assert.equal(s.perMember[0].crits, 0);
assert.equal(s.totalDamage, 400);
""")


def test_registry_battles_reconcile_event_team_and_turn_totals():
    _run_js(r"""
import fs from "node:fs";
const load = name => JSON.parse(fs.readFileSync("docs/registry/v1/combat/" + name + ".json", "utf8"))[name];
const heroes = load("characters"), enemies = load("enemies"), equipment = load("psychubes");
for (const [i, enemy] of enemies.entries()) {
  const members = Array.from({length: 3 + i % 2}, (_, j) => buildMemberCombatant(
    { portray: i % 6, euphoriaLevel: i % 5 }, heroes[(i + j * 31) % heroes.length],
    equipment[(i + j) % equipment.length]
  ));
  const cfg = {
    members, enemies: [enemy, enemies[(i + 211) % enemies.length]], turns: 10,
    policy: ["smart", "random", "ult-rush"][i % 3], stopOnKill: Boolean(i % 2)
  };
  const run = runSingleBattle(cfg, 4711 + i, true);
  assert.deepEqual({ ...run, events: [] }, runSingleBattle(cfg, 4711 + i, false));
  assert(Number.isFinite(run.totalDamage));
  assert.equal(run.totalDamage, run.turnCumulative.at(-1));
  assert.equal(run.totalDamage, run.turnDamage.reduce((a, b) => a + b));
  assert.equal(run.totalDamage, run.perMember.reduce((n, m) => n + m.totalDmg, 0));
  assert.equal(run.totalDamage, run.perMember.reduce((n, m) => n + m.directDmg + m.genesisDmg, 0));
  assert.equal(run.totalDamage, run.events.reduce((n, ev) => n + (ev.side === "ally" ? ev.dmgTotal : 0), 0));
  for (const ev of run.events) {
    assert.equal(ev.results.reduce((n, r) => n + r.damage, 0), ev.dmgTotal);
    assert.equal(ev.results.length, ev.targetIdxs.length);
    assert(ev.results.every(r => r.hpLoss >= 0 && r.damage >= r.hpLoss && r.damage === r.direct + r.genesis));
  }
}
""")
