import {getLang} from "./i18n.js";
import {boardFor} from "./resonance.js";

const KEY = "ninepets-account-roster-v1";
const caps = [30, 40, 50, 60];
const label = (zh, en) => getLang() === "zh" ? zh : en;
const fold = name => String(name).normalize("NFKC").trim().toLowerCase();

// Never pass arbitrary JSON properties to the battle engine or retain account metadata.
export function parseAccountRoster(data, characters, psychubes = []) {
  const rows = Array.isArray(data) ? data : data?.characters ?? data?.slots;
  if (!Array.isArray(rows) || !rows.length) throw Error("empty");
  const lookup = new Map();
  for (const c of characters) {
    for (const name of [c.id, c.nameZh, c.nameEn]) if (name) lookup.set(fold(name), c);
  }
  const seen = new Set();
  return rows.map((row, i) => {
    const fail = key => { throw Error(`#${i + 1} · ${key}`); };
    const id = row?.charId ?? row?.id ?? row?.name;
    const ch = ["string", "number"].includes(typeof id) && lookup.get(fold(id));
    if (!ch) fail("charId");
    const charId = String(ch.id);
    if (seen.has(charId)) fail("duplicate " + charId);
    seen.add(charId);
    const slot = {charId};
    function read(key, min, max) {
      const v = row[key];
      if (v == null) return;
      if (!(Number.isInteger(v) || (typeof v === "string" && /^\d+$/.test(v))) ||
          Number(v) < min || Number(v) > max) fail(key);
      slot[key] = Number(v);
    }
    const maxInsight = ch.stats?.insight ?? 3;
    read("insight", 0, maxInsight);
    read("level", 1, caps[slot.insight ?? maxInsight]);
    read("portray", 0, 5);
    read("resonance", 0, boardFor(charId).max);
    read("euphoriaLevel", 0, 4);
    read("psychubeId", 1, Number.MAX_SAFE_INTEGER);
    if (slot.psychubeId && !psychubes.some(p => p.id === slot.psychubeId)) fail("psychubeId");
    read("psychubeAmp", 1, 5);
    return slot;
  });
}

export function mountAccountRoster(host, {characters, psychubes, onChange}) {
  const index = new Map(characters.map(c => [String(c.id), c]));
  let slots = [], active = false, unavailable = [];
  host.classList.add("account-roster");
  host.innerHTML = `
    <div class="account-controls">
      <button type="button" class="seg-btn" data-import>
        <span lang="zh">导入练度</span><span lang="en">Import roster</span>
      </button>
      <input type="file" accept=".json,application/json" hidden>
      <label hidden><input type="checkbox">
        <span lang="zh">仅用已导入角色</span><span lang="en">Imported only</span>
      </label>
      <button type="button" class="seg-btn" data-clear hidden>
        <span lang="zh">清除导入</span><span lang="en">Clear roster</span>
      </button>
    </div>
    <div data-unavailable hidden></div>
    <details>
      <summary></summary>
      <div class="account-list"></div>
      <p lang="zh">在已授权 ADB 的手机上打开国服「角色」列表，回到顶部并取消筛选。在电脑的项目目录运行 <code>python tools/read_roster.py --adb</code>，导入 <code>.tmp/account-roster.json</code>。工具会截屏并向上滑动列表。</p>
      <p lang="en">Open the unfiltered CN roster at the top on an ADB-authorized phone. Run <code>python tools/read_roster.py --adb</code> in the project directory, then import <code>.tmp/account-roster.json</code>. The tool captures screenshots and scrolls the list.</p>
      <p lang="zh">名单只保存在当前浏览器，重新导入会替换。请核对洞悉 (I)、等级 (Lv.) 和塑造 (P)。列表未显示的共鸣、心相和狂想等项目使用模拟器默认值。</p>
      <p lang="en">Stored in this browser only. New imports replace the list. Review Insight (I), level (Lv.) and Portray (P). Missing fields such as Resonance, Psychube and Euphoria use simulator defaults.</p>
    </details>
    <div role="status"></div>`;
  const find = selector => host.querySelector(selector);
  const file = find('[type="file"]'), check = find('[type="checkbox"]');
  const status = find('[role="status"]');
  const parse = data => parseAccountRoster(data, characters, psychubes);
  function load(data) {
    slots = parse(data);
    unavailable = Array.isArray(data.unavailable) ? data.unavailable
      .filter(row => typeof row?.name === "string")
      .slice(0, 150).map(row => ({name: row.name.slice(0, 50)})) : [];
  }
  function render() {
    check.checked = active;
    find("label").hidden = find("[data-clear]").hidden = !slots.length;
    const excluded = find("[data-unavailable]");
    excluded.hidden = !unavailable.length;
    excluded.textContent = unavailable.length
      ? unavailable.map(row => row.name).join(", ") +
        label(" 暂无战斗数据，已从配队中排除。", " excluded due to missing combat data.")
      : "";
    find("summary").textContent = slots.length
      ? label(`核对 ${slots.length} 位角色`, `Review ${slots.length} arcanists`)
      : label("如何从游戏读取？", "How to scan your roster");
    find(".account-list").replaceChildren(...slots.map(s => {
      const c = index.get(s.charId);
      const el = document.createElement("span");
      el.textContent = [label(c.nameZh, c.nameEn),
        s.insight != null && "I" + s.insight, s.level && "Lv." + s.level,
        s.portray != null && "P" + s.portray, s.resonance != null && "R" + s.resonance,
        s.euphoriaLevel != null && "E" + s.euphoriaLevel].filter(Boolean).join(" · ");
      return el;
    }));
  }
  function apply(save = true) {
    status.textContent = "";
    if (save) {
      try {
        if (slots.length) localStorage.setItem(KEY, JSON.stringify({slots, active, unavailable}));
        else localStorage.removeItem(KEY);
      } catch {
        status.textContent = label("浏览器无法保存变更。", "Browser storage unavailable.");
      }
    }
    render();
    onChange(active ? slots.map(s => ({...s})) : []);
  }
  find("[data-import]").onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    file.value = "";
    try {
      if (f.size > 1024 * 1024) throw Error("> 1 MB");
      load(JSON.parse(await f.text()));
    } catch (err) {
      status.textContent = label("导入失败，请核对文件。", "Import failed. Check the file. ") +
        (err instanceof SyntaxError ? "JSON" : err.message);
      return;
    }
    active = true;
    apply();
  };
  check.onchange = () => { active = check.checked; apply(); };
  find("[data-clear]").onclick = () => { slots = []; unavailable = []; active = false; apply(); };
  window.addEventListener("ninepets-language", render);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) {
      load(saved);
      active = saved.active === true;
    }
  } catch {
    status.textContent = label("无法恢复练度，请重新导入。", "Could not restore roster. Import again.");
  }
  if (active) apply(false);
  else render();
}
