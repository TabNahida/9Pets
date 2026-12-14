// Local CN records with no playable battle skin yet.
import {translation} from "./reading.js";
import { getLang } from "./i18n.js";
import { audioHub } from "./audio-hub.js";
import { resUrl } from "./reslib.js";

const tr = (zh, en) => getLang() === "zh" ? zh : en;

function add(parent, tag, content, css) {
  const el = document.createElement(tag);
  if (css) el.className = css;
  if (content) el.textContent = content;
  parent.append(el);
  return el;
}

function attributes(parent, rows) {
  const table = add(parent, "table");
  add(table, "caption", tr("基础属性", "Base stats"));
  const headers = add(add(table, "thead"), "tr");
  const columns = [
    ["hp", "生命", "HP"], ["atk", "攻击", "ATK"], ["def", "现实防御", "R.DEF"],
    ["mdef", "精神防御", "M.DEF"], ["technic", "暴击技巧", "Tech"],
  ];
  add(headers, "th", tr("等级", "Level")).scope = "col";
  for (const [, zh, en] of columns) add(headers, "th", tr(zh, en)).scope = "col";
  const body = add(table, "tbody");
  for (const row of rows) {
    const line = add(body, "tr");
    const label = row.insight ? tr("洞悉" + ["","Ⅰ","Ⅱ","Ⅲ"][row.insight], "I" + row.insight) + " " : "";
    add(line, "th", label + "Lv." + row.level).scope = "row";
    for (const [key] of columns) add(line, "td", String(row[key]));
  }
  add(parent, "small", tr("等级表原始值，未计入洞悉加成、共鸣及心相。", "Level table values before Insight bonuses, Resonance and Psychubes."));
}

function spell(parent, ranks, index) {
  const article = add(parent, "article");
  const header = add(article, "header");
  const heading = add(header, "h3");
  const title = index === 2 ? tr("至终的仪式", "Ultimate") : tr("神秘术", "Incantation") + " " + (index + 1);
  add(heading, "small", title);
  add(heading, "span", ranks[0].name);
  const content = add(article, "div");
  content.setAttribute("aria-live", "polite");
  const desc = add(content, "p");
  const quote = add(content, "blockquote");
  const buttons = [];
  function select(i) {
    const rank = ranks[i];
    desc.textContent = rank.desc;
    quote.textContent = rank.quote || "";
    buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
  }
  if (ranks.length > 1) {
    const actions = add(header, "div", "", "profile-ranks");
    actions.setAttribute("role", "group");
    actions.setAttribute("aria-label", title);
    ranks.forEach((rank, i) => {
      const button = add(actions, "button", tr((i + 1) + " 阶", "Rank " + (i + 1)));
      button.type = "button";
      button.onclick = () => select(i);
      buttons.push(button);
    });
  }
  select(0);
}

function details(parent, title, rows) {
  const block = add(parent, "details");
  add(block, "summary", title);
  for (const row of rows) {
    const label = row.level ? tr("塑造 ", "Portray ") + row.level : row.name;
    add(block, "h3", label);
    add(block, "p", row.desc);
  }
}

function track(source, lang) {
  return String(source?.[lang] || "").split("|").flatMap(part => {
    const [name, at, end] = part.split("#");
    if (!name || !Number.isFinite(Number(at))) return [];
    return [{name, at: Number(at), end: end ? Number(end) : undefined}];
  });
}

export async function mountProfileDialogue(state) {
  const { char, stage } = state;
  if (!char.profileVoices) return;
  const response = await fetch(resUrl(char.profileVoices));
  if (!response.ok) return;
  const lines = await response.json();
  await Promise.all([audioHub.ready, audioHub.loadResAudio()]);
  const panel = add(document.querySelector(".side-stack"), "section", "", "panel profile-dialogue");
  const header = add(panel, "div", "", "voice-heading");
  const title = add(header, "h2");
  audioHub.mount(add(header, "div"));
  const list = add(panel, "div", "", "voice-list");
  const notice = add(panel, "div", "", "voice-notice");
  const update = () => {
    title.textContent = tr("第十四章 · 剧情录音", "Chapter 14 · Dialogue");
    list.replaceChildren();
    notice.replaceChildren();
    const ready = lines.filter(row => audioHub.getClip({ audio:row.audio, heroId:char.charId }));
    if (!ready.length) {
      notice.textContent = tr("当前语言暂无录音，可在音频设置中切换中文或英文。", "Select Chinese or English in Audio settings to listen.");
    }
    for (const row of ready) {
      const btn = add(list, "button", "", "voice-row");
      btn.dataset.audio = row.audio;
      add(btn, "span", row.text);
      btn.setAttribute("aria-pressed", String(audioHub.current?.audio === row.audio));
      btn.onclick = async () => {
        if (audioHub.current?.audio === row.audio) return audioHub.stopVoice();
        const ok = await audioHub.cue({audio: row.audio, heroId: char.charId, inline:true});
        if (!ok && !audioHub.current) notice.textContent = tr("播放失败，请检查音量和网络后重试。", "Check your volume and connection and try again.");
      };
    }
  };
  audioHub.on("change", update);
  audioHub.on("voice", event => {
    const row = lines.find(line => line.audio === event.audio);
    if (!row) return;
    notice.textContent = "";
    list.querySelector('[data-audio="'+event.audio+'"]')?.setAttribute("aria-pressed","true");
    const [mouth, body] = row.tracks || [];
    const clip = {...event.clip, motion:track(body, audioHub.lang), mouth:track(mouth, audioHub.lang)};
    stage.followVoice({...event, clip}, state.currentControls);
  });
  audioHub.on("stop", () => {
    stage.stopVoice();
    list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed","false");
  });
  window.addEventListener("pagehide", () => audioHub.stopVoice());
  update();
  return update;
}

export function renderProfile(ch, bio) {
  const sidebar = document.getElementById("profileStats");
  const main = document.getElementById("profileSkills");
  sidebar.replaceChildren();
  main.replaceChildren();
  main.hidden = sidebar.hidden = false;
  const data = ch.battleProfile;
  const damage = ch.damage === "mental" ? tr("精神创伤", "Mental DMG") : tr("现实创伤", "Reality DMG");
  add(document.getElementById("dossierTags"), "span", damage, "dossier-pill");
  const english=translation(ch.charId);
  add(sidebar, "p", tr(ch.intro,english.intro||ch.intro), "profile-intro");
  if (ch.skins?.length) {
    main.hidden = !data && !bio?.lines?.length;
  } else if (ch.profileModel) {
    add(sidebar, "small", tr("可查看剧情立绘和剧情录音。尚无战斗模型与技能配音。", "Story portrait and dialogue only. No battle rig or skill voices."));
  } else {
    add(sidebar, "small", tr("当前资源包未收录该角色的模型和录音。", "This pack has no model or recordings for this character."));
  }
  if (data) {
    attributes(sidebar, data.stats);
    for (const [i, ranks] of data.skills.entries()) spell(main, ranks, i);
    details(main, tr("传承", "Inheritance"), data.passives);
    details(main, tr("塑造", "Portrays"), data.portrays);
  } else {
    add(sidebar, "p", tr("当前版本的技能与属性仍是占位数据，暂不展示。", "The available skills and stats are placeholders and have been omitted."));
    if (bio?.lines?.length) {
      add(main, "h2", tr("生日故事", "Birthday stories"));
      for (const text of tr(bio.lines,english.lines||bio.lines)) add(main, "p", text);
      if(getLang()==="en"&&english.lines)add(main,"small","Unofficial English translation");
    }
  }
  if (bio?.lines?.length) {
    const link = add(sidebar, "a", tr("阅读生日故事 →", "Read birthday stories →"));
    link.href = "stories.html?birthday=" + encodeURIComponent(ch.charId);
  }
}
