"""Check every published level and the persisted editor format with the simulation engine."""
from pathlib import Path
import subprocess


def test_resonance_inventories_and_combat():
    root = Path(__file__).resolve().parents[1]
    subprocess.run(["node", "--input-type=module"], cwd=root, check=True, text=True, input=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {rules} from './docs/js/resonance-data.js';
import {boardFor, inspect, resonanceStats, shape} from './docs/js/resonance.js';
import {buildMemberCombatant} from './docs/js/sim-engine.js';
for (const id of Object.keys(rules.heroes)) {
  const max=rules.heroes[id][2].length;
  assert.equal(boardFor(id,99).level,max);
  for(let level=1;level<=max;level++){
    const b=boardFor(id,level);
    const result=inspect(b,b.preset);
    assert.ok(result,id+" R"+level);
    assert.equal(result.used[b.core],1);
    for (const k of Object.keys(b.bag)) assert.ok(rules.attributes[k+"/"+b.bag[k][1]]);
  }
}
const board=boardFor("3066",10);
assert.equal(board.width,7);
assert.equal(board.height,7);
assert.deepEqual(shape(10,1).length,4);
assert.equal(inspect(board,[[62,0,6,6]]),null);
assert.equal(inspect(board,[[62,0,0,0],[62,1,4,4]]),null);
assert.equal(inspect(board,[[62,0,0,0],[19,0,1,1]]),null);
assert.equal(inspect(board,[[19,4,0,0]]),null);
assert.equal(inspect(board,[[19,0,0.5,0]]),null);
assert.equal(inspect(board,[[19,0,0,0],[20,0,0,0]]),null);
assert.deepEqual(resonanceStats("3066",10,[]),{});
assert.equal(resonanceStats("3066",10).atk,.24);
const chars=JSON.parse(fs.readFileSync("docs/registry/v1/combat/characters.json")).characters;
const c=chars.find(c=>c.id==="3066");
const empty=buildMemberCombatant({resonance:10,resTiles:[]},c,null);
const full=buildMemberCombatant({resonance:10},c,null);
assert.ok(full.baseAtk>empty.baseAtk && full.baseHp>empty.baseHp && full.staticCritRate>empty.staticCritRate);
assert.equal(full.baseAtk,buildMemberCombatant({resonance:10,resTiles:[[999,0,0,0]]},c,null).baseAtk);
""")
