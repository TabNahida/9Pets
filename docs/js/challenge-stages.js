// CN 4.2. The IDs below are the monster_group/monster_template rows in the
// re1999-data CN cache. Combat registry IDs point at skins, so a skin alone
// would give the wrong enemy profile and skills for these encounters.
const profile = (id, hp, atk, def, mdef, critDef, dmgRed, skills) => ({
  id: "m_" + id,
  stats: {hp, atk, def, mdef, critDef, critDmgDef:critDef/2, dmgRed},
  skills: skills.map(([skillId, nameZh, target, mult],i) => ({
    skillId, nameZh, target, mult, slot:["s1","s2","ult"][i], kind:mult ? "attack" : "buff",
  })),
});
const believer = profile(610115,15769650,1600,1300,1400,.30,.40,[
  [116420112,"低沉的吟哦","single",2.5],[116420114,"高亢的歌咏","aoe2",2],[116420116,"虔诚的赞颂","aoeAll",2.8],
]);
const stone = profile(620165,7943607,1400,1200,1200,.30,.40,[
  [116420132,"互为支撑","allyAll",0],[116420134,"一块落石","single",2.5],[116420136,"回声威吓","aoeAll",2],
]);
const follower = profile(630127,75000,1750,650,850,.20,.20,[
  [109410311,"供奉","allyAll",0],[109410312,"朝露之生","single",3],[109410313,"蒲苇如丝","aoeAll",3],
]);

export const stages42 = [
  {
    id:"era", mode:"bulletin", name:["时代遗留物","Remains of the Era"], weak:["Mineral","Spirit"],
    enemies:[profile(670412,100000000,1980,1260,1260,.15,.25,[
      [109420001,"残损勘察","single",3],[109420002,"修筑加固","self",0],[109420003,"往日，驻留于此","aoeAll",4],
    ])],
    team:["3144","3145","3146","3149"],
    tip:["用珐琅眼的「指法深造」打单体。首领开反击时让血量充足的队员先攻，留回声谣的「明日所期盼」抬血。首领防护结构达到 5 层时，提防仪式追击。",
      "Use Coppélia’s single-target skill. Have a healthy ally take the first counter. Save a team heal for the follow-up at five defense stacks."],
  },
  {
    id:"myth", mode:"bulletin", name:["神话的遗闻","Eidolon of Avanice"], weak:["Star","Plant"],
    enemies:[profile(670410,100000000,1920,1150,1190,.15,.25,[
      [109410101,"林中密语","single",5],[109410102,"倒影之声","aoeAll",3],[109410103,"安睡于黄金湖底","aoeAll",2],
    ]),profile(690126,100000,1750,500,650,.2,.2,[
      [109410111,"但请聆听","single",2],[109410112,"虬结的血脉","self",0],[109410113,"继以传颂","aoeAll",8],
    ]),profile(690113,50000,1750,500,650,.2,.2,[[109410121,"骨血所献","self",0]])],
    team:["3155","3066","3159","3146"],
    tip:["开局启动「眼镜蛇机动」，主目标选首领。等尘烟弥漫消退后再放群攻仪式。佩施塔留「生命之果」解控和治疗。",
      "Start the engine and target the boss. Hold mass ultimates until the smoke clears. Save a cleanse for control effects."],
  },
  {
    id:"hunger", mode:"bulletin", name:["生命的饥馑","Coveter of Eternity"], weak:["Mineral","Spirit"],
    enemies:[profile(620409,100000000,1900,1140,1140,.15,.2,[
      [109410301,"红梅一笔","aoe2",2],[109410302,"摄生养性","self",0],[109410303,"命无期度，枯荣难知","aoeAll",1],
    ]),follower,follower],
    team:["3144","3145","3095","3149"],
    tip:["同回合用两次攻击型仪式打首领削云翳，再让双生舞伶收尾。查看当前调查阶段，强化后可能需要三次。首领开大前把全员血量拉过一半。",
      "Land two damaging ultimates on the boss in one turn to strip cloud stacks, then burst. Later phases can require three. Heal above half before its ultimate."],
  },
  {
    id:"trauma1", mode:"flashback", name:["心理创伤 I","Trauma I"], weak:["Spirit","Mineral"],
    enemies:[believer,believer,believer],team:["3120","3088","3126","3125"],
    tip:["场地选灵血交易。塞梅尔维斯用「好手段」给诺谛卡，玛丽安娜先「偿罪」再「长夜守望」，保留野树莓的治疗。注意信徒满激情的群攻。",
      "Choose the Bloodtithe buff. Buff Nautika, build Bloodtithe before channeling and keep a heal ready for enemy ultimates."],
  },
  {
    id:"trauma2", mode:"flashback", name:["心理创伤 II","Trauma II"], weak:["Plant","Star"],
    enemies:[profile(620232,20230040,1600,1400,1400,.4,.5,[
      [116420122,"硬碰硬","self",0],[116420124,"坠石","aoeAll",1.5],[116420126,"坍塌之刻","single",2.5],
    ]),stone,stone],team:["3141","3039","3053","3117"],
    tip:["场地选微光同频。先用「百合灵水」「观气运」铺增益，保留灵光给鹭鸶剪的仪式。优先清掉补坚固的回声石，在主目标易碎时集中输出。",
      "Set up team buffs and bank Eureka for the ultimate. Clear the supporting stones first and burst when the main target is Brittle."],
  },
  {
    id:"trauma3", mode:"flashback", name:["心理创伤 III","Trauma III"], weak:["Star","Beast"],
    enemies:[profile(620166,14105700,1600,1200,1300,.3,.5,[
      [119391032,"鱼尾的重击","single",2.5],[119391034,"马蹄的杰作","allyAll",0],[119391036,"海兽的生活哲学","allyAll",0],
    ]),profile(620169,16106880,1600,1200,1300,.3,.5,[
      [116400121,"比深渊更深沉","single",2.5],[116400123,"比漩涡更眩目","aoeAll",2],[116400125,"一切归于巨口","aoeAll",3],
    ])],team:["3155","3066","3159","3081"],
    tip:["场地选洞知递生。潮汐加护会减半群攻伤害，优先用「眼镜蛇机动」接「极限俯冲」，先打会治疗、嘲讽的马头鱼尾兽。佩施塔留牌驱散中毒。",
      "Pick the Insight buff. Tidal protection halves mass damage. Use Huntsworn Lilya’s stance then single-target dive on the healing Hippocampus. Keep a cleanse for poison."],
  },
];

const enemyNames = {
  m_690126:["传颂者","Herald"], m_690113:["指引者","Guide"], m_630127:["长生信徒","Devotee"],
  m_610115:["虔诚的追随者","Devout Follower"], m_620232:["失控的模型","Unruly Model"],
  m_620165:["共振回声石","Resonating Stone"], m_620166:["马头鱼尾兽","Hippocampus"], m_620169:["卡律布狄斯","Charybdis"],
};

export function stageFor(input) {
  return stages42.find(stage => stage.mode === input?.mode && stage.id === input?.stage);
}

export function stageEnemies(enemies, stage) {
  if (!stage) return enemies;
  return enemies.map((enemy,index) => {
    const row = stage.enemies[index];
    if (!row || row.id !== enemy.id) return enemy;
    const [nameZh,nameEn] = enemyNames[row.id] || stage.name;
    return {...enemy, dmgType:stage.id === "trauma3" ? "reality" : "mental",
      skills:row.skills, stats:index ? row.stats : enemy.stats,
      weaknesses:stage.weak, afflatus:"Neutral",
      nameZh,nameEn};
  });
}

export function matchesWeakness(afflatus, weak) {
  return (afflatus || "").toLowerCase().split(/\s*&\s*/).some(part => weak.some(w=>w.toLowerCase()===part));
}
