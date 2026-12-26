"""Camera and rig layout checks without a GPU, audio pack or browser."""

from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def test_spine_framing():
    script = r"""
import assert from "node:assert/strict";
import { BattleStage } from "./docs/js/sim-stage.js";
import { bodyAnchor, blockActors, shotCamera } from "./docs/js/battle-direction.js";

function formation(w,h) {
  const stage=Object.create(BattleStage.prototype);
  stage.app={screen:{width:w,height:h},stage:{}};
  stage.allyUnits=[{idleWidth:178,idleHeight:290}];
  stage.enemyUnits=[{idleWidth:336,idleHeight:306},{idleWidth:140,idleHeight:165}];
  stage._layoutUnits();
  return stage;
}
const standard=formation(960,540);
const hd=formation(1920,1080);
assert.equal(standard.allyUnits[0].visualX,960*.665);
assert.ok(Math.abs(standard.allyUnits[0].visualHeight/540-.24)<.01);
assert.ok(Math.abs(2*standard.allyUnits[0].visualHeight-hd.allyUnits[0].visualHeight)<=1);
assert.ok(Math.abs(2*standard.enemyUnits[0].visualHeight-hd.enemyUnits[0].visualHeight)<=1);

// Measured on two separate four-person training encounters in landscape.
const party = formation(1304,600);
party.allyUnits = [342,327,252,281].map(idleHeight=>({idleHeight}));
party.enemyUnits.length=1;
party._layoutUnits();
const feet=[[800,397],[889,383],[964,400],[1055,385]];
for(const [i,u] of party.allyUnits.entries()) {
  assert.ok(Math.abs(u.visualX-feet[i][0])<7);
  assert.ok(Math.abs(u.visualY-feet[i][1])<3);
}
assert.ok(Math.abs(party.allyUnits[0].visualHeight-140)<4);
assert.ok(Math.abs(party.enemyUnits[0].visualX-505)<3);
// A four-enemy wave uses the deeper two-line formation from Lucidscape III.
const wave = formation(1304,600);
wave.allyUnits = [342,327,252,281].map(idleHeight=>({idleHeight}));
wave.enemyUnits = [155,200,190,180].map(idleWidth=>({idleWidth,idleHeight:290}));
wave._layoutUnits();
for(const [i,u] of wave.allyUnits.entries())
  assert.ok(Math.abs(u.visualY-[440,416,447,415][i])<3);
for(const [i,u] of wave.enemyUnits.entries()) {
  assert.ok(Math.abs(u.visualX-[177,285,393,501][i])<4);
  assert.ok(u.visualHeight<=165 && u.visualWidth<=139);
}
const shared = {
  caster:party.allyUnits[0], units:party.enemyUnits, squad:party.allyUnits,
  heroId:"3065", kind:"arcane", t:2, end:3, hit:2, launch:1, recover:2.6, facing:-1,
  native:{length:3,masks:[{start:0,end:3,allies:1,opponents:1}],layers:[],animations:[]}
};
for(const [width,height] of [[390,844],[844,390],[960,540],[1920,1080],[2560,900]]) {
  party.app.screen={width,height};
  party._layoutUnits();
  blockActors(shared,width,height);
  const cam=shotCamera(shared);
  let previous=width*.5;
  for(const u of party.allyUnits) {
    assert.ok(u.visualX>previous && u.visualX+u.visualWidth/2<width);
    assert.ok(u.visualHeight>0 && u.visualY-u.visualHeight>0);
    const right=width*.5+(u.visualX+u.visualWidth/2-width*.5)*cam.zoom+cam.x;
    assert.ok(right<=width, "member cropped at "+width+"px");
    previous=u.visualX;
  }
  const solo={...shared,native:{...shared.native,masks:[{start:0,end:3,allies:2,opponents:0}]}};
  blockActors(solo,width,height);
  assert.deepEqual(shotCamera(solo),shotCamera({...solo,squad:undefined}));
}

function frame(w,h,solo) {
  const {allyUnits:[caster],enemyUnits}=formation(w,h);
  const slot=(worldX,worldY,a=1)=>({
    bone:{active:true,worldX,worldY},attachment:{region:{},color:{a}},color:{a:1},
  });
  const drawOrder=[slot(0,0),slot(0,0),slot(0,0),slot(5000,6000),slot(-4000,1500,0)];
  const scale=Math.min(Math.min(w/1380,h/740)*.94,h/1200);
  caster.spine={skeleton:{drawOrder},position:{set(){}},scale:{x:scale,y:scale}};
  caster.idleAnchor=bodyAnchor(caster.spine);
  assert.deepEqual(caster.idleAnchor,{x:0,y:0});
  if (solo) for(const {bone} of drawOrder.slice(0,3)) {
    bone.worldX=-890;bone.worldY=-320;
  }
  const mask=solo ? {allies:2,opponents:0} : {allies:1,opponents:2};
  const s={caster,units:enemyUnits,heroId:"test",ult:solo,kind:"strike",
    t:2.3,end:3,hit:2,launch:1,recover:2.65,facing:-1,
    native:{length:3,masks:[{start:0,end:3,...mask}],layers:[],animations:[]}};
  blockActors(s,w,h);
  const camera=shotCamera(s);
  const x=p=>.5+((p.x-w*.5)*camera.zoom+camera.x)/w;
  const y=p=>.5+((p.y-h*.5)*camera.zoom+camera.y)/h;
  if (solo) {
    assert.ok(Math.abs(x(s.body)-.5)<.1);
    assert.ok(Math.abs(y(s.body)-.5)<.27);
  } else {
    for(const p of [s.body,...s.targets]) {
      assert.ok(x(p)-.5*p.width*camera.zoom/w>=0);
      assert.ok(x(p)+.5*p.width*camera.zoom/w<=1);
    }
  }
}
for(const [w,h] of [[390,844],[844,390],[960,540],[1920,1080]]) {
  frame(w,h,false);
  frame(w,h,true);
}
"""
    result = subprocess.run(
        ["node", "--input-type=module"], input=script, cwd=ROOT, encoding="utf-8", capture_output=True
    )
    assert result.returncode == 0, result.stderr
