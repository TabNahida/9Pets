"""Flashback I camera, timing and preview routing. No installed media required."""

from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def check(script):
    imports = """
import assert from "node:assert/strict";
import { previewRoster } from "./docs/js/aisling-preview.js";
import { loadEffects, resolveTimeline } from "./docs/js/native-effects.js";
import { actionTiming, createShot, blockActors, shotCamera } from "./docs/js/battle-direction.js";
"""
    result = subprocess.run(
        ["node", "--input-type=module"], input=imports + script, cwd=ROOT,
        encoding="utf-8", capture_output=True,
    )
    assert result.returncode == 0, result.stderr


def test_aisling_reels():
    check("""
import { buildMemberCombatant } from "./docs/js/sim-engine.js";
import { readFileSync } from "node:fs";
const combat=[];
const roles=previewRoster(combat);
assert.equal(combat.length,0);
assert.equal(previewRoster(roles),roles);
const role=roles[0];
const enemies=JSON.parse(readFileSync("docs/registry/v1/combat/enemies.json")).enemies;
for (const skin of ["316101","316102"]) {
  globalThis.location=new URL("https://example.invalid/battle.html?mode=skills&hero=3161&skin="+skin);
  const {practiceConfig,skillEvents}=await import("./docs/js/skill-reel.js?"+skin);
  const cfg=practiceConfig(new Map([[role.id,role]]));
  const actor=buildMemberCombatant(cfg.slots[0],role,null);
  assert.equal(actor.skinId,skin);
  assert.equal(actor.skinFightSpine.skel,skin+"_asl_fight.skel");
  const config={members:[actor],enemies:cfg.enemySlots.map(id=>enemies.find(e=>e.id===id)),
    turns:3,policy:"smart"};
  const events=skillEvents(config,cfg.seed);
  assert.deepEqual(events.map(e=>e.skillSlot),["s1","s2","ult"]);
  const pack=await loadEffects("3161",skin);
  const shots=events.map(ev=>resolveTimeline(pack,ev));
  assert.ok(shots.every(s=>s.preview && !s.video));
  assert.deepEqual(shots.map(s=>s.length),[3.68,3.4,13.87]);
  assert.deepEqual(shots[2].animations.map(a=>a.name),["unique","unique2","unique3"]);
  for (const [i,s] of shots.entries()) {
    assert.deepEqual([...s.sounds.get(0)],["4316101"+(i+1)+"1","4316101"+(i+1)+"2"]);
    assert.ok(s.hits.length===1 && s.hits[0]<s.length);
  }
}
""")


def test_nautika_charge_and_release():
    check("""
const prefix="ndk_312003_";
const pack={timelines:{
  ndk_312003_unique_1ex:[2.767,[
    [9,0,1.367,"unique_1"],[11,2.333,.433,"v3a7_312003_ndk_z/312003_ndk_z","change","-12,-8,-9"]]],
  ndk_312003_cq_11:[1,[[9,0,.933,"unique1"],[3,.167,.833,"hit"]]],
  ndk_312003_unique_2:[13.7,[[9,.433,1.067,"unique4"],[3,11.633,.166,"hit"]]]
},cues:{videos:{ndk_312003_unique_2:["v3a7_ndk_unique",1.267,9.567]}}};
const event={actorId:"3120",skinId:"312003",timeline:prefix+"unique_1ex",skillSlot:"ult",
  side:"ally",results:[{damage:100}]};
const scene=resolveTimeline(pack,event);
assert.deepEqual(scene.cutins.map(c=>c.name),["change","unique1"]);
const hand=scene.cutins.at(-1);
assert.ok(Math.abs(hand.start+hand.dur-scene.video.start)<.0001);
assert.equal(scene.hits.length,1);
assert.ok(Math.abs(scene.hits[0]-14.4)<.0001);
for(const [w,h] of [[390,844],[1568,720],[1280,720]]) {
  const make=x=>({visualX:x*w,visualY:h*.64,visualHeight:Math.min(w*.18,h*.28)});
  const s=createShot(event,make(.72),[make(.17),make(.26),make(.33)],{},actionTiming(event,0,1,scene.cue),1,false);
  s.native=scene;
  for (s.t of [2.8,3.4,13.65,14.43,15.26]) {
    blockActors(s,w,h);
    const cam=shotCamera(s);
    assert.deepEqual(s.mask,{allies:0,opponents:2});
    for (const p of s.targets) {
      const x=.5+((p.x-w*.5)*cam.zoom+cam.x)/w;
      const y=.5+((p.feet-h*.5)*cam.zoom+cam.y)/h;
      assert.ok(x>.29 && x<.74 && y>.5 && y<.91);
    }
  }
}
""")
