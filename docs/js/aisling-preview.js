// Preview-only until the 4.2 combat registry includes Aisling's mechanics.
// The IDs, base stats and first-rank multipliers come from the local 4.2
// character_level, skill and skill_effect tables. None of these entries are
// inserted in the team builder, saved formations or optimizer.
const skins=[
  ["316101","初始衣着","Default"],
  ["316102","在不定的风里","In the Rising Winds"]
].map(([skinId,nameZh,nameEn])=>({
  skinId,nameZh,nameEn,thumb:"reslib/cubism42/"+skinId+"/portrait.webp",
  fightSpine:{resourceDir:"reslib/rigs42/"+skinId+"/",
    skel:skinId+"_asl_fight.skel",atlas:skinId+"_asl.atlas"}
}));

const attacks=[
  ["s1",31610111,"“一，二，三”","skill1",2],
  ["s2",31610121,"“请勿回头”","skill2",0],
  ["ult",31610131,"扑捉夜色的生灵","unique",5]
];

export function previewRoster(combat) {
  if (combat.some(c=>c.id==="3161")) return combat;
  return [{
    id:"3161",nameZh:"爱丝琳",nameEn:"Aisling",rarity:6,releaseVersion:"4.2",
    afflatus:"Spirit",dmgType:"reality",thumb:skins[0].thumb,skins,
    stats:{insight:3,hp:7808,atk:1001,def:400,mdef:400,technic:327},
    skills:attacks.map(([slot,id,nameZh,key,mult])=>({
      slot,id,nameZh,timeline:"aisilin_316101_"+key,kind:mult?"attack":"buff",
      ranks:[{mult,target:mult?"single":"self"}]
    }))
  },...combat];
}

// Both fight rigs contain skill1 (2.90 s), skill2 (2 s), unique (2.10 s),
// unique2 (3 s) and unique3 (1.03 s). The mid-shot and impact timings below
// follow the recorded third turn of Flashback I, not a bundled Unity Timeline.
export function aislingPreview() {
  const cast=(id,name,duration,impact,poses=[])=>[duration,[
    [9,0,duration,name],[10,0,1,"4"+id+"1"],[10,0,1,"4"+id+"2"],
    ...poses,[3,impact,.12,"hit"]
  ]];
  return {preview:true,systems:{},timelines:{
    aisilin_316101_skill1:cast(3161011,"skill1",3.68,1.86),
    aisilin_316101_skill2:cast(3161012,"skill2",3.4,1.04),
    aisilin_316101_unique:cast(3161013,"unique",13.87,12.14,
      [[9,4.45,3,"unique2"],[9,9.47,1.033,"unique3"]])
  }};
}
