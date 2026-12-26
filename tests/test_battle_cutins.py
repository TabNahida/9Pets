"""Small authored clips, independent of installed model and voice packs."""

from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def check(script):
    imports = """
import assert from "node:assert/strict";
import { anchors, cutTimelines, resolveTimeline } from "./docs/js/native-effects.js";
import { rigKey, mountCutins, syncCutins, removeCutins } from "./docs/js/cutin-rigs.js";
"""
    result = subprocess.run(
        ["node", "--input-type=module"], input=imports + script, cwd=ROOT,
        encoding="utf-8", capture_output=True,
    )
    assert result.returncode == 0, result.stderr


def test_garment_and_split_timelines():
    check("""
const variants={"v2a0_309401_j_z:309402":"v2a0_309402_j_z"};
assert.equal(rigKey("v2a0_[309401]_j_z/hero#1","309402",variants),"v2a0_309402_j_z");
assert.equal(rigKey("v2a0_309401_j_z/hero#1","309402",variants),"v2a0_309401_j_z");
assert.equal(rigKey("v2a0_[309401]_j/hero#1","309402",variants),null);
const pack={timelines:{
  aijiao_312301_unique_pre:[2,[[9,0,2,"start"]]],
  aijiao_312301_unique:[5,[[9,0,5,"attack"],[10,.5,1,"s_42"],[3,4,1,"hit"]]],
  aijiao_312302_skill1:[2,[[9,0,2,"s1"]]],
  aijiao_312301_skill1:[2,[[9,0,2,"s1"]]]
}};
const cuts=cutTimelines(pack,"3123","312302");
assert.ok(cuts.includes("aijiao_312301_unique_pre") && cuts.includes("aijiao_312301_unique"));
assert.ok(!cuts.includes("aijiao_312301_skill1"));
const s=resolveTimeline(pack,{actorId:"3123",skinId:"312302",skillSlot:"ult"});
assert.equal(s.length,7);
assert.deepEqual(s.animations.map(a=>a.start),[0,2]);
assert.deepEqual(s.hits,[6]);
assert.equal(s.sounds.get(2.5).has("42"),true);
const split={timelines:{
  deleike_315801_unique1:[2.4,[[9,0,2.4,"unique1"]]],
  deleike_315801_unique2:[5,[[9,0,5,"unique2"],[3,3,1,"hit"]]]
}};
const d=resolveTimeline(split,{actorId:"3158",skillSlot:"ult",timeline:"deleike_315801_unique1"});
assert.equal(d.length,7.4);
assert.deepEqual(d.hits,[5.4]);
""")


def test_parallel_actors_have_independent_clocks_and_cleanup():
    check("""
const actors=[];
class Actor {
  constructor({skeletonData}) {
    this.skeleton={data:skeletonData};
    this.state={setAnimation:()=>({})};
    this.position={set:(x,y)=>assert.ok(Number.isFinite(x+y))};
    this.scale={set:z=>assert.ok(z>0)};
  }
  update(dt) {assert.equal(dt,0);}
  removeFromParent() {this.removed=true;}
  destroy() {this.destroyed=true;}
}
const pack={timelines:{twins_314901_unique:[6,[
  [9,0,2,"unique"],[11,1,3,"twins_z1#1","idle1","0,0,0"],
  [11,2,3,"twins_z1#2","idle2","0,0,0"]
]]},cutins:new Map([["twins_z1",{findAnimation:()=>true}]])};
const native=resolveTimeline(pack,{actorId:"3149",skillSlot:"ult"});
assert.equal(native.animations.length,1);
assert.equal(native.cutins.length,2);
const s={native,caster:{spine:new Actor({})},camera:{zoom:1.6,x:80,y:-30},
         heroId:"3149",w:1280,h:720,stageScale:55};
mountCutins(s,{addChild:a=>actors.push(a)});
assert.equal(actors.length,2);
s.clock=2.5;syncCutins(s);syncCutins(s);
assert.deepEqual(s.rigs.map(c=>c.entry.trackTime),[1.5,.5]);
s.clock=4;syncCutins(s);
assert.deepEqual(actors.map(a=>a.visible),[false,true]);
s.clock=1;syncCutins(s);
assert.deepEqual(actors.map(a=>a.visible),[true,false]);
removeCutins(s);
assert.ok(actors.every(a=>a.removed && a.destroyed));
const late={...s,rigs:[],cutinsClosed:false};
const cancelled={...s,rigs:[],cutinsClosed:false};
const data=pack.cutins.get("twins_z1");
pack.cutins.clear();
pack.cutinsReady=Promise.resolve().then(()=>pack.cutins.set("twins_z1",data));
mountCutins(late,{addChild:a=>actors.push(a)});
mountCutins(cancelled,{addChild:a=>actors.push(a)});
removeCutins(cancelled);
await pack.cutinsReady;
assert.equal(late.rigs.length,2);
assert.equal(cancelled.rigs.length,0);
removeCutins(late);
""")


def test_37_double_offset_follows_target_group():
    check("""
const key="v2a2_37_qysc/field";
const pack={timelines:{"37_306604_skill2":[2,[[7,0,2,key,"-5.4,0,1"]]]},
            systems:{[key]:[-5.5,-5.4,2].map(x=>[0,1,0,2,x,0])}};
const [layer]=resolveTimeline(pack,{actorId:"3066",skinId:"306604",skillSlot:"s2"}).layers;
assert.equal(layer.fieldCenter,-5.4);
const targets=[110,210].map(x=>({x,feet:250,height:100}));
const [[x,y]]=anchors(layer,{targets,h:400},.4,18);
assert.equal(x+layer.fieldCenter*18,160);
assert.equal(y,250);
""")
