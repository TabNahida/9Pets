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


def test_field_projection_and_flight_alignment():
    script = r"""
import assert from "node:assert/strict";
import {anchors,drawTimeline} from "./docs/js/native-effects.js";
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+" != "+expected);
const row=[0,1,0,1,0,.01,0,9,9,.63,-.26,0,0,1,0,0,[],[],[]];
const orbit={type:7,key:"v2a0_hzsx/hzsx_skill2_02_1",origin:[0,0,1],
  order:0,start:0,dur:1,rows:[row]};
const shot={native:{layers:[orbit],length:1,pack:{sprites:[[0,0,10,10]]}},
  source:{x:700,y:300,feet:360,height:120},
  targets:[{x:700,y:300,feet:360,height:120}],units:[{}],
  stageScale:40,w:960,h:540,t:.45,end:1,seed:7};
const calls=[];
const ctx={save(){},restore(){},translate(x,y){calls.push(["move",x,y])},
  scale(x,y){calls.push(["scale",x,y])},rotate(a){calls.push(["rotate",a])},
  drawImage(...args){calls.push(["image",...args.slice(-2)])},
  createLinearGradient(){return {addColorStop(){}}},fillRect(...args){calls.push(["trail",...args])}};
drawTimeline(ctx,shot,true);
assert.deepEqual(calls.map(c=>c[0]),["move","scale","rotate","image"]);
near(calls[0][1],700);
near(calls[0][2],360-.01*198/9);
near(calls[1][2],.155);
near(calls[3][1],198);
// A second target broadens the same floor decal. Mode 2 is pre-projected.
shot.targets.push({x:910,y:290,feet:350,height:120});
orbit.rows.push(row.map((v,i)=>i===15 ? 2 : v));
calls.length=0;
drawTimeline(ctx,shot,true);
near(calls[0][1],805);
near(calls[3][1],210+.94*120);
assert.equal(calls.filter(c=>c[0]==="scale").length,1);
shot.targets=[{x:170,y:270,feet:350,height:160}];
const bubble={...orbit,key:"v1a5_aizila/aizila_skill1_04",order:50,
  rows:[[0,1,0,1,0,1.76,0,15.4,15.4,0,0,0,0,1,0,0,[],[],[]]]};
shot.native.layers=[bubble];
calls.length=0;
drawTimeline(ctx,shot,true);
near(calls[0][1],170);
near(calls[0][2],270);
near(calls.at(-1)[1],240);
// A single field stays coloured through both hits, then fades away.
ctx.createRadialGradient=()=>({addColorStop(){}});
bubble.dur=1.903;
shot.native.length=shot.end=3.833;
bubble.start=1.93;
for(const t of [1.93,2.7,2.9,3.4]){
  calls.length=0;
  shot.t=t;
  drawTimeline(ctx,shot,false);
  const active=t===2.7 || t===2.9;
  assert.equal(calls.filter(c=>c[0]==="trail").length,active ? 7 : 0);
  if(active){
    near(calls[0][1],170);
    near(calls[0][2],270+1.4*240/15.4);
  }
}
shot.t=.45;
shot.native.length=shot.end=1;
const flight={...orbit,type:6,key:"v1a5_aizila/aizila_skill1_02",origin:[0,0,0],
  mount:"8",flight:{dest:[0,0,0]}};
const [[x,y]]=anchors(flight,shot,1,40);
near(x-.78*40,170);
near(y-1.607*40,270);
const bolt={...flight,key:"v1a9_luxi/luxi_skill1_02",mount:"2",origin:[-3,2.8,0],
  rows:[[0,1,0,1,0,0,0,5,1,0,0,0,0,1,0,0,[],[],[]]]};
shot.native.layers=[bolt];
calls.length=0;
drawTimeline(ctx,shot,false);
const u=.235*shot.source.height;
const start=[700-3*u,360-2.8*u],end=[170,350-.59*160];
assert.deepEqual(anchors(bolt,shot,0,40),[start]);
assert.deepEqual(anchors(bolt,shot,1,40),[end]);
const angle=Math.atan2(start[1]-end[1],start[0]-end[0]);
assert.ok(angle>0 && start[0]>600);
near(calls.filter(c=>c[0]==="rotate").at(-1)[1],angle);
near(calls.find(c=>c[0]==="trail")[3],Math.hypot(start[0]-end[0],start[1]-end[1])*shot.t);
// The flash sprite and projectile share one local frame.
shot.native.layers=[{...bolt,type:5,key:"v1a9_luxi/luxi_skill1_01",mount:"",origin:[0,0,0],
  rows:[[0,1,0,1,-3,2.8,0,1,1,0,0,0,0,1,0,0,[],[],[]]]}];
calls.length=0;
drawTimeline(ctx,shot,false);
assert.deepEqual(calls[0],["move",...start]);
// At close range the aperture must remain between the two actors.
shot.targets[0].x=650;
near(anchors(bolt,shot,0,40)[0][0],682);
"""
    subprocess.run(["node", "--input-type=module"], cwd=ROOT, input=script,
                   encoding="utf-8", check=True, timeout=15)


def test_status_recipients_and_book_halo():
    script = r"""
import assert from "node:assert/strict";
import {drawTimeline} from "./docs/js/native-effects.js";
const actor=x=>({x,y:300,feet:360,height:120});
const native={name:"aergusi_309701_skill2",layers:[],length:3.4,pack:{sprites:[[0,0,10,10]]}};
const shot={native,kind:"debuff",source:actor(850),targets:[actor(180)],
  stageScale:40,w:960,h:540,t:1.95,hit:1.95,end:3.4,seed:7};
const roots=[],images=[];
let depth=0;
const ctx={save(){depth++},restore(){depth--},translate(x,y){if (depth===2) roots.push([x,y])},
  scale(){},rotate(){},fillRect(){},beginPath(){},ellipse(){},stroke(){},
  createRadialGradient(){return {addColorStop(){}}},
  drawImage(...args){images.push(args.slice(-2))}};
shot.t=.5;
drawTimeline(ctx,shot,true);
assert.equal(roots.length,0);
shot.t=shot.hit;
drawTimeline(ctx,shot,true);
assert.deepEqual(roots,[[180,360]]);
native.name="nimengdishi_303901_skill2";
shot.kind="buff";
shot.targets=[actor(610),actor(690),actor(770),shot.source];
for(const behind of [false,true]) {
  roots.length=0;
  drawTimeline(ctx,shot,behind);
  assert.deepEqual(roots,shot.targets.map(p=>[p.x,p.feet]));
}
native.name="makusi_306501_skill2";
native.layers=[{type:7,key:"v1a7_makusi/makusi_skill2_03",order:150,
  origin:[-5.8,1.8,0],start:0,dur:3,rows:[[0,.45,0,3,0,0,0,20,20,0,0,0,0,10,0,0,[],[],[]]]}];
shot.targets=[actor(220)];
shot.kind="arcane";
roots.length=0;
drawTimeline(ctx,shot,true);
assert.deepEqual(roots,[[220,312]]);
assert.equal(images.length,1);
assert.ok(images[0][0]<3*shot.targets[0].height);
assert.equal(depth,0);
"""
    subprocess.run(["node", "--input-type=module"], cwd=ROOT, input=script,
                   encoding="utf-8", check=True, timeout=15)
