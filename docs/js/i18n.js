// Lightweight ZH / EN i18n helper (Pure Vanilla ES Module)

const DICT = {
  zh: {
    brandSub: "重返未来：1999 模型档案库",
    navCatalog: "神秘学家档案",
    navSimulator: "配队模拟",
    navGuides: "软件导入指南",
    navApi: "开放 API",
    heroEyebrow: "ST. PAVLOV ARCHIVE",
    heroEyebrowSub: "MODEL REPOSITORY",
    heroTitle: "神秘学家标准化模型档案库",
    heroDesc: "提取并自动清洗《重返未来：1999》官方 Live2D 立绘、早期立绘 Spine 与局内荒原/战斗小人 Spine，修复贴图索引与动作分组，适配各类桌宠与展示软件。",
    statChars: "神秘学家",
    statSkins: "收录衣着",
    statLive2d: "Live2D 立绘",
    statSpine: "Spine 模型",
    searchPlaceholder: "搜索神秘学家中/英文名、衣着名或档案编号...",
    filterAll: "全部角色",
    filterLive2d: "Live2D 立绘",
    filterStanding: "Spine 立绘",
    filterChibi: "局内小人 Spine",
    filterCodex: "Codex 桌宠",
    sortName: "按名称排序",
    sortVersion: "按最新版本",
    sortRarity: "按星级排序",
    sortSkins: "按衣着数排序",
    sortId: "按编号排序",
    affAll: "全部灵感",
    affMineral: "岩",
    affStar: "星",
    affPlant: "木",
    affBeast: "兽",
    affSpirit: "灵",
    affIntellect: "智",
    rarityAll: "全部星级",
    wikiLink: "灰机 Wiki 资料 →",
    showingCount: (shown, total) => `ARCHIVE INDEX // 共显示 ${shown} / ${total} 位神秘学家`,
    skinsBadge: (n) => `${n} 衣着`,
    emptySearch: "未找到匹配的神秘学家或衣着，请尝试其他关键词。",
    backToCatalog: "返回神秘学家档案库",
    modeLive2d: "Live2D 立绘",
    modeStanding: "Spine 立绘",
    modeRoom: "局内小人 · 荒原",
    modeFight: "局内小人 · 战斗",
    resetView: "重置视角",
    snapshot: "透明截图",
    copyObs: "OBS 链接",
    bgChecker: "透明",
    bgDark: "暗房",
    bgLight: "羊皮纸",
    bgGreen: "绿幕",
    motionsLabel: "动作序列 (Motions / Animations)",
    expressionsLabel: "表情预设 (Expressions)",
    skinsTitle: "衣着档案",
    downloadsTitle: "多软件模型包（GitHub Releases）",
    techTitle: "技术参数与质检报告",
    downloadBtn: "下载 ZIP",
    copied: "已复制到剪贴板",
    loadingModel: "正在唤醒 WebGL 模型舞台...",
    stageHint: "滚轮缩放 · 拖拽移动 · 点击下方动作播放",
    noPreview: "当前衣着暂无可在线预览的动态模型",
    fmtLive2dTitle: "Live2D 立绘标准包",
    fmtLive2dTargets: "Live2DViewerEX / Wallpaper Engine / VTube Studio / OBS / Web",
    fmtStandingTitle: "Spine 立绘标准包（全比例立绘）",
    fmtStandingTargets: "Spine Viewer / PixiJS / Unity / Godot / 桌面宠物",
    fmtChibiTitle: "局内小人 Spine 包（荒原 Room + 战斗 Fight）",
    fmtChibiTargets: "局内 2D 纸片小人 · 适配 Spine Viewer / 桌宠 / Unity / Godot",
    fmtCodexNormalTitle: "Codex Pet 桌宠包（立绘版）",
    fmtCodexNormalTargets: "Codex 桌宠直接导入",
    fmtCodexCuteTitle: "Codex Pet 桌宠包（局内小人版）",
    fmtCodexCuteTargets: "Codex 桌宠直接导入",
    noDownloads: "此衣着暂未生成可下载压缩包，请切换其他衣着。",
    footerNote: "非商业同人模型提取与兼容归档，角色与美术版权归深蓝互动（Bluepoch）所有。",
    guideTitle: "多软件导入与开发者 API 指南",
    guideDesc: "所有模型包均已保留贴图槽位清洗、补齐表情与动作分组，并标明立绘与局内小人分类，解压即可使用。",
    simEyebrow: "ST. PAVLOV TACTICAL LAB",
    simEyebrowSub: "MONTE CARLO SIMULATOR",
    simTitle: "配队研究与蒙特卡洛战斗模拟",
    simDesc: "基于《重返未来：1999》官方角色面板、技能倍率、心相与怪物配置表，结合蒙特卡洛随机抽牌/暴击模拟与真实 Spine 战斗小人/Boss 舞台演示，量化验证配队输出期望与波动区间。",
    simPresetsLabel: "热门体系预设",
    simStageTitle: "实时 Spine 战斗演示舞台",
    simPlayDemo: "播放演示",
    simPauseDemo: "暂停",
    simStepDemo: "单步演示",
    simResetDemo: "重置",
    simSquadTitle: "出战阵容配置",
    simAddSlot4: "4人队 (4 AP)",
    simUseSlot3: "3人队 (3 AP)",
    simEnemyTitle: "敌方首领与环境参数",
    simControlsTitle: "蒙特卡洛模拟参数",
    simIterations: "模拟次数 (Trials)",
    simTurns: "战斗回合数",
    simPolicy: "出牌策略",
    simPolicySmart: "智能最优 (Smart)",
    simPolicyUlt: "仪式优先 (Ult Rush)",
    simPolicyCarry: "主C倾斜 (Hypercarry)",
    simPolicyRandom: "纯随机基准 (Random)",
    simSeed: "随机种子",
    simRunBtn: "运行蒙特卡洛模拟",
    simRunningBtn: "正在计算模拟...",
    simPinBtn: "锁定对比基准",
    simUnpinBtn: "清除基准",
    simKpiMean: "平均总伤害",
    simKpiDpt: "回合均伤 (DPT)",
    simKpiRange: "P10 – P90 区间",
    simKpiClear: "斩杀率 / 均回合",
    simChartHist: "伤害分布直方图（蒙特卡洛概率密度）",
    simChartTurn: "分回合输出与累计伤害曲线",
    simBreakdownTitle: "角色输出占比与伤害构成",
    simLogTitle: "代表对局行动明细（点击条目可触发舞台演示）",
    simFormulaTitle: "战斗公式与数据来源说明",
    simDmgReality: "现实创伤",
    simDmgMental: "精神创伤",
    simAdvStrong: "克制 +30%",
    simAdvWeak: "被克 -30%",
    simAdvNeutral: "中性 100%",
    simResonance: "共鸣",
    simPortray: "塑造",
    simPsychube: "心相",
    simAmp: "增幅",
    simSkillsInspect: "查看技能 / 自定义倍率",
    simEnemyCount: "敌方数量",
    simEnemyHp: "单体生命",
    simEnemyDef: "现实防御",
    simEnemyMdef: "精神防御",
    simEnemyCritDef: "暴击防御 %",
    simEnemyDmgRed: "受创减免 %",
    simStopOnKill: "击杀后停止计数",
  },
  en: {
    brandSub: "Reverse: 1999 Model Archive",
    navCatalog: "Archive",
    navSimulator: "Simulator",
    navGuides: "Guides",
    navApi: "Registry JSON",
    heroEyebrow: "ST. PAVLOV ARCHIVE",
    heroEyebrowSub: "MODEL REPOSITORY",
    heroTitle: "Arcanist Standardized Model Archive",
    heroDesc: "Extracted and sanitized Reverse: 1999 Live2D portraits, standing Spine portraits, and in-game SD Spine models (Room & Fight) ready for desktop pets, viewers, and OBS.",
    statChars: "Arcanists",
    statSkins: "Garments",
    statLive2d: "Live2D Portraits",
    statSpine: "Spine Models",
    searchPlaceholder: "Search arcanist (EN/ZH), garment name, or ID...",
    filterAll: "All",
    filterLive2d: "Live2D Portrait",
    filterStanding: "Spine Portrait",
    filterChibi: "In-Game SD Spine",
    filterCodex: "Codex Pet",
    sortName: "Sort: Name",
    sortVersion: "Sort: Latest Version",
    sortRarity: "Sort: Rarity",
    sortSkins: "Sort: Garments",
    sortId: "Sort: Archive ID",
    affAll: "All Afflatus",
    affMineral: "Mineral",
    affStar: "Star",
    affPlant: "Plant",
    affBeast: "Beast",
    affSpirit: "Spirit",
    affIntellect: "Intellect",
    rarityAll: "All Rarities",
    wikiLink: "Huiji Wiki →",
    showingCount: (shown, total) => `ARCHIVE INDEX // SHOWING ${shown} OF ${total} ARCANISTS`,
    skinsBadge: (n) => `${n} ${n === 1 ? "SKIN" : "SKINS"}`,
    emptySearch: "No arcanists or garments match your query.",
    backToCatalog: "Back to Arcanist Archive",
    modeLive2d: "Live2D Portrait",
    modeStanding: "Spine Portrait",
    modeRoom: "In-Game SD · Room",
    modeFight: "In-Game SD · Fight",
    resetView: "Reset View",
    snapshot: "PNG Snapshot",
    copyObs: "OBS URL",
    bgChecker: "Transparent",
    bgDark: "Darkroom",
    bgLight: "Parchment",
    bgGreen: "Green",
    motionsLabel: "Motions / Animations",
    expressionsLabel: "Expressions",
    skinsTitle: "Garments",
    downloadsTitle: "Multi-Software Packs (GitHub Releases)",
    techTitle: "Technical Details & QA",
    downloadBtn: "Download ZIP",
    copied: "Copied to clipboard",
    loadingModel: "Loading live WebGL stage...",
    stageHint: "Scroll to zoom · Drag to pan · Pick motions below",
    noPreview: "No interactive WebGL model available for this garment.",
    fmtLive2dTitle: "Live2D Portrait Standard Pack",
    fmtLive2dTargets: "Live2DViewerEX / Wallpaper Engine / VTube Studio / OBS / Web",
    fmtStandingTitle: "Spine Portrait Standard Pack (Full-Body)",
    fmtStandingTargets: "Spine Viewer / PixiJS / Unity / Godot / Desktop Pets",
    fmtChibiTitle: "In-Game SD Spine Pack (Room + Fight)",
    fmtChibiTargets: "In-game 2D SD sprites · Spine Viewer / Desktop Pets / Unity / Godot",
    fmtCodexNormalTitle: "Codex Pet Package (Portrait)",
    fmtCodexNormalTargets: "Ready for Codex Pet import",
    fmtCodexCuteTitle: "Codex Pet Package (In-Game SD)",
    fmtCodexCuteTargets: "Ready for Codex Pet import",
    noDownloads: "No downloadable archives staged for this garment yet.",
    footerNote: "Non-commercial fan archive. Reverse: 1999 characters and artwork belong to Bluepoch.",
    guideTitle: "Software Import Guides & Developer Registry API",
    guideDesc: "All model packages are sanitized with index-safe textures, repaired motions, and clear Portrait vs In-Game SD labels.",
    simEyebrow: "ST. PAVLOV TACTICAL LAB",
    simEyebrowSub: "MONTE CARLO SIMULATOR",
    simTitle: "Squad Theorycraft & Monte Carlo Combat Simulator",
    simDesc: "Powered by official Reverse: 1999 character stats, skill multipliers, Psychubes, and monster Spine models. Quantify expected DPS, variance (P10–P90), and replay battles live on a WebGL Spine stage.",
    simPresetsLabel: "Meta Squad Presets",
    simStageTitle: "Live Spine WebGL Battle Stage",
    simPlayDemo: "Play Demo",
    simPauseDemo: "Pause",
    simStepDemo: "Step",
    simResetDemo: "Reset",
    simSquadTitle: "Squad Configuration",
    simAddSlot4: "4-Unit (4 AP)",
    simUseSlot3: "3-Unit (3 AP)",
    simEnemyTitle: "Enemy Boss & Encounter",
    simControlsTitle: "Monte Carlo Settings",
    simIterations: "Trials",
    simTurns: "Turns",
    simPolicy: "Card AI Policy",
    simPolicySmart: "Smart Priority",
    simPolicyUlt: "Ultimate Rush",
    simPolicyCarry: "Hypercarry Focus",
    simPolicyRandom: "Uniform Random",
    simSeed: "Seed",
    simRunBtn: "Run Monte Carlo",
    simRunningBtn: "Simulating...",
    simPinBtn: "Pin A/B Baseline",
    simUnpinBtn: "Clear Baseline",
    simKpiMean: "Mean Total DMG",
    simKpiDpt: "Mean DPT",
    simKpiRange: "P10 – P90 Spread",
    simKpiClear: "Clear Rate / Turn",
    simChartHist: "Damage Distribution Histogram (Monte Carlo PDF)",
    simChartTurn: "Per-Turn & Cumulative Damage Curve",
    simBreakdownTitle: "Character Damage Share & Composition",
    simLogTitle: "Representative Battle Trace (Click any row to animate)",
    simFormulaTitle: "Combat Formula & Official Data Sources",
    simDmgReality: "Reality",
    simDmgMental: "Mental",
    simAdvStrong: "Strong +30%",
    simAdvWeak: "Weak -30%",
    simAdvNeutral: "Neutral 100%",
    simResonance: "Resonance",
    simPortray: "Portray",
    simPsychube: "Psychube",
    simAmp: "Amp",
    simSkillsInspect: "Skills & Custom Multipliers",
    simEnemyCount: "Targets",
    simEnemyHp: "HP / Unit",
    simEnemyDef: "Reality DEF",
    simEnemyMdef: "Mental DEF",
    simEnemyCritDef: "Crit DEF %",
    simEnemyDmgRed: "DMG Red %",
    simStopOnKill: "Stop on Boss Kill",
  },
};

export function getLang() {
  const saved = localStorage.getItem("ninepets-lang");
  if (saved === "zh" || saved === "en") return saved;
  return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function setLang(lang) {
  localStorage.setItem("ninepets-lang", lang);
}

export function t(key, ...args) {
  const lang = getLang();
  const table = DICT[lang] || DICT.en;
  const val = table[key] ?? DICT.en[key] ?? key;
  return typeof val === "function" ? val(...args) : val;
}

export function applyStaticI18n() {
  document.documentElement.lang = getLang() === "zh" ? "zh-CN" : "en";
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const key = el.getAttribute("data-i18n");
    el.textContent = t(key);
  }
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) {
    const key = el.getAttribute("data-i18n-placeholder");
    el.setAttribute("placeholder", t(key));
  }
  const btn = document.getElementById("langToggle");
  if (btn) {
    btn.textContent = getLang() === "zh" ? "EN" : "中文";
  }
}

export function bindLangToggle(onChange) {
  const btn = document.getElementById("langToggle");
  if (!btn) return;
  btn.addEventListener("click", () => {
    setLang(getLang() === "zh" ? "en" : "zh");
    applyStaticI18n();
    if (typeof onChange === "function") onChange();
  });
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function showToast(msg) {
  let el = document.getElementById("ninepets-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "ninepets-toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove("show"), 2000);
}
