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
assert.ok(Math.abs(2*standard.allyUnits[0].visualHeight-hd.allyUnits[0].visualHeight)<=1);
assert.ok(Math.abs(2*standard.enemyUnits[0].visualHeight-hd.enemyUnits[0].visualHeight)<=1);

function frame(w,h,solo) {
  const {allyUnits:[caster],enemyUnits}=formation(w,h);
  const slot=(worldX,worldY,a=1)=>({
    bone:{active:true,worldX,worldY},attachment:{region:{},color:{a}},color:{a:1},
  });
  const drawOrder=[slot(0,0),slot(0,0),slot(0,0),slot(5000,6000),slot(-4000,1500,0)];
  const scale=Math.min(w/1380,h/740)*.94;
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
