// Names, skill IDs and timelines from the local skill table. This associates
// known extra attacks with the action already resolved by the simulator. It
// does not alter damage, targeting, triggers, or random rolls.
const actions = {
  3004: [30040151, "侧风起飞", "hongnujian_300401_skill3"],
  3066: [30660181, "补充算式", "37_306601_skill1_1"],
  3083: [30830171, "酒浆追击", "quniang_308301_skill1_1"],
  3086: [30860141, "动能守恒", "luxi_308601_skill3"],
  3088: [30880171, "真实显露", "smews_308801_skill1_1"],
  3097: [30970171, "落葬枪声", "aergusi_309701_skill3"],
  3105: [31050151, "白鸟的问候", "zhixinquaner_310501_skill3"],
  3120: [31200191, "地母之口", "ndk_312002_skill2_1"],
  3126: [31260171, "偿罪", "malianna_312601_skill1_1"],
  3128: [31280151, "后悔日", "karong_312801_skill3"],
  3132: [31320151, "暴力缝合", "gsn_313201_skill3_1"],
  3135: [31350151, "终点结价", "hdl_313501_skill2_ex"],
  3140: [31400131, "复盘反馈", "dianjishi_314001_counter"],
  3143: [31430181, "闭环规律", "yami_314301_skill3"],
  3154: [31540151, "洛伦兹追踪法", "yzxcqe_315401_skill3"],
};

export function followUpCue(actorId, action, label) {
  const id = action.skillId ?? action.id;
  const row = actions[actorId];
  if (action.timeline || (id != null && Number(id)!==row?.[0])) {
    return {skillId:id ?? null, timeline:action.timeline || "", skillNameZh:label};
  }
  if (row) return {skillId:row[0], skillNameZh:row[1], timeline:row[2]};
  // The simplified trait parser gives an entire archetype the same label.
  // Do not attribute Nautika's or Lucy's attack to another party member.
  const shared = label === "地母之口" || label === "动能守恒";
  return {skillId:null, timeline:"", skillNameZh:shared ? "额外行动" : label};
}
