"""Checks for local prefab projection, v1 delivery and the Web skill stage."""
from math import sqrt
from pathlib import Path
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[1]


def test_prefab_world_rotation(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    monkeypatch.syspath_prepend(str(ROOT / ".deps/bundle-audio"))
    pytest.importorskip("UnityPy")
    from build_battle_effects import compose_transform, particle_transform, IDENTITY

    def node(q, position, scale=(1,1,1)):
        return {"m_LocalRotation": dict(zip("xyzw", q)),
                "m_LocalPosition": dict(zip("xyz", position)),
                "m_LocalScale": dict(zip("xyz", scale))}

    # A 90° X rotation maps the second skill's authored depth to height.
    q = sqrt(.5)
    root = compose_transform(IDENTITY, node((q,0,0,q), (0,0,0)))
    m = compose_transform(root, node((0,0,0,1), (.73,-2.98,-1.59)))
    assert particle_transform(m) == pytest.approx((.73,1.59,-2.98,1,1,0))
    mirror = compose_transform(IDENTITY, node((0,0,0,1), (1,0,0), (-2,3,1)))
    child = compose_transform(mirror, node((0,0,0,1), (2,1,0)))
    assert particle_transform(child)[:5] == pytest.approx((-3,3,0,2,3))


def test_skill_stage_geometry():
    script = r"""
import assert from "node:assert/strict";
import {anchors,applyPlacement,drawTimeline,resolveTimeline} from "./docs/js/native-effects.js";
const id="test_306601_skill1";
const row=[0,1,0,1,0,0,0,2,2,0,0,0,0,1,0,0,[],[],[]];
const pack={systems:{a:[row]},sprites:[[0,0,10,10]],timelines:{[id]:[1,[
  [5,0,1,"a","special2","0,0"],[6,0,1,"a","2","0"],
  [7,0,1,"a","-6,0,0","100"],[8,0,1,"a","","3"]
]]}};
const patch={systems:{a:[[0,.73,1.59,-2.98,1,1,0]]},timelines:{
  [id]:[[1,"0,2","0,0","Linear","",""],[3,"-0.5,1","140"]]
}};
applyPlacement(pack,null);
assert.equal(row[5],0);
applyPlacement(pack,patch);
assert.deepEqual(row.slice(4,10),[.73,1.59,-2.98,1,1,0]);
assert.equal(pack.timelines[id][1][1].length,11);
applyPlacement(pack,{systems:{a:[[0,0,0,0,0,0,0]]}});
assert.equal(row[5],1.59);
const native=resolveTimeline(pack,{actorId:"3066",skillSlot:"s1",timeline:id});
const caster={spine:{x:730,y:360,scale:{x:.5,y:.5},skeleton:{findBone:n=>
  n==="special2"?{worldX:-120,worldY:-160}:null}}};
const shot={native,caster,source:{x:730,y:270,feet:360,height:180},
  targets:[{x:230,y:240,feet:340,height:200}],units:[{visualX:230,visualY:340}],
  stageScale:40,groupX:230,w:960,h:540,t:.5,end:1};
const [mounted,fly,field,impact]=native.layers;
const sample=layer=>anchors(layer,shot,.5,shot.stageScale);
assert.deepEqual(sample(mounted),[[670,280]]);
assert.deepEqual(sample(fly),[[480,260]]);
assert.deepEqual(sample(field),[[230,340]]);
assert.deepEqual(sample(impact),[[210,300]]);
shot.source.x=350;
assert.deepEqual(sample(field),[[230,340]]);
const sizes=[];
const ctx={save(){},restore(){},translate(){},rotate(){},drawImage(...args){sizes.push(args.slice(-2))}};
drawTimeline(ctx,shot,false);
shot.source.height=340;
drawTimeline(ctx,shot,false);
assert.equal(sizes.length,8);
assert.ok(sizes.every(([w,h])=>w===40 && h===40));
"""
    subprocess.run(["node", "--input-type=module"], cwd=ROOT, input=script,
                   encoding="utf-8", check=True, timeout=15)
