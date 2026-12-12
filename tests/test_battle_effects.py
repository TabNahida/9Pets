"""Battle cue regressions, using small fixtures without a local release pack."""
from pathlib import Path
import subprocess


def test_battle_cues():
    script = r"""
import assert from "node:assert/strict";
import { resolveTimeline, damageParts, effectActor } from "./docs/js/native-effects.js";

const pack = {
  timelines: {
    a_310101_unique: [9.7, [[10,1.7,8,"123"],[10,1.7,8,"124"],[30,1.7,8,"rig"]]],
    a_310103_unique: [7.4, [[9,0,2,"unique"],[10,0,7.4,"125"]]],
    ndk_312002_unique_1ex: [3, [[9,0,2,"charge"]]],
    ndk_312002_unique_2: [8, [[9,0,2,"release"],[3,6,.25,"hit"]]],
  },
  systems: {},
  cues: {
    cameras: {rig:{1:[[0,0,0,0],[2,3,1,0]]}},
    damage: {a_310101_unique:[[5,.2],[6,.2],[7,.6]]},
    videos: {a_310103_unique:["cinematic",1.25,5.1], ndk_312002_unique_2:["stage2",.5,4]},
  }
};
const event = {actorId:"3101",timeline:"a_310101_unique",skillSlot:"ult",side:"ally"};
const base = resolveTimeline(pack,event);
assert.ok(Math.abs(base.length-8)<1e-8);
assert.equal(base.cue.impactMs,5300);
assert.equal(base.cameras.length,1);
assert.deepEqual([...base.sounds.get(0)],["123","124"]);
assert.deepEqual(damageParts(base,65),[13,13,39]);
for (let i=1;i<=120;i++) assert.equal(damageParts(base,i).reduce((n,x)=>n+x),i);
const alternate=resolveTimeline(pack,{...event,skinId:"310103"});
assert.equal(alternate.video.key,"cinematic");
assert.equal(alternate.video.start,1.25);
assert.equal(alternate.length,7.4);
assert.equal(damageParts(alternate,20),null);
const chain = resolveTimeline(pack,{...event,actorId:"3120",timeline:"ndk_312002_unique_1ex"});
assert.equal(chain.video.start,3.5);
assert.equal(chain.cue.impactMs,9000);
assert.equal(chain.length,11);
assert.equal(effectActor("3999"),"3028");
assert.equal(resolveTimeline(null,event),null);
assert.equal(resolveTimeline(pack,{...event,kind:"dot"}),null);
assert.equal(resolveTimeline(pack,{...event,side:"enemy"}),null);
"""
    subprocess.run(
        ["node", "--input-type=module"], cwd=Path(__file__).resolve().parents[1],
        encoding="utf-8", input=script, check=True, timeout=15,
    )
