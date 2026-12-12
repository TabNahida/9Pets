// Local text in, plain records out. No HTML parsing, URL resolution or storage.
const timestamp = /^(?:\d{1,3}:)?[0-5]\d:[0-5]\d[.,]\d{3}\s*-->\s*(?:\d{1,3}:)?[0-5]\d:[0-5]\d[.,]\d{3}(?:\s+.*)?$/;
const normalize = (s) => String(s || "").normalize("NFKC").trim().toLowerCase();

function id(value) {
  return (typeof value === "number" || typeof value === "string") &&
    /^[1-9]\d{0,11}$/.test(String(value)) ? Number(value) : undefined;
}

function label(value) {
  if (Array.isArray(value)) value = value.find((v) => typeof v === "string" && v.trim());
  if (value && typeof value === "object") value = value.zh || value.en || value.ja || value.ko;
  return typeof value === "string" ? value.trim() : "";
}

function catalogLookup(characters) {
  const names = new Map();
  const heroes = new Map();
  for (const row of characters) {
    const hero = id(row.charId);
    if (!hero) continue;
    heroes.set(hero, row);
    for (const name of [row.nameZh, row.nameEn]) {
      const key = normalize(name);
      if (!key || /^[?？]+$/.test(key)) continue;
      names.set(key, names.has(key) && names.get(key) !== hero ? null : hero);
    }
  }
  return (line, row) => {
    const icon = label(row.head_icon).match(/(?:^|[\\/])(\d{4})\d{2}\.(?:png|webp)$/i);
    const inferred = icon && heroes.get(Number(icon[1]));
    const hero = id(row.heroId) || names.get(normalize(line.speaker)) ||
      (inferred && id(inferred.charId));
    if (hero) line.heroId = hero;
    if (!line.speaker && inferred) line.speaker = inferred.nameZh || inferred.nameEn;
    if (id(row.skinId)) line.skinId = id(row.skinId);
    return line;
  };
}

function jsonRows(raw) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("JSON 格式错误，请检查括号、引号和逗号。");
  }
  if (value?.stories) {
    if (!Array.isArray(value.stories) || value.stories.length !== 1) {
      throw new Error("请一次只粘贴一个故事。");
    }
    value = value.stories[0];
  }
  const rows = Array.isArray(value) ? value :
    value?.lines ?? value?.rows ?? value?.data?.rows ?? value?.data;
  if (!Array.isArray(rows)) throw new Error("未找到 lines、rows 或 data 数组。");
  return rows;
}

function subtitleRows(raw) {
  const rows = [];
  for (const block of raw.split(/\n[ \t]*\n+/)) {
    const lines = block.trim().split("\n");
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue;
    const index = lines.findIndex((line) => timestamp.test(line.trim()));
    if (index < 0) continue;
    const cue = lines.slice(index + 1).join("\n").trim();
    const speaker = cue.match(/^<v(?:\.[^\s>]+)?\s+([^>]+)>/i)?.[1];
    const text = cue.replace(/<[^>\n]+>/g, "").trim();
    if (text) rows.push(speaker ? { speaker, text } : text);
  }
  return rows;
}

/** Parse a single story. Throw before the caller saves anything if there are no usable rows. */
export function parseStoryInput(rawText, characters = []) {
  if (typeof rawText !== "string" || !rawText.trim()) throw new Error("请先粘贴剧本或字幕。");
  const raw = rawText.trim().replace(/\r\n?/g, "\n");
  const json = /^(?:\{|\[)/.test(raw) && !/^\[\d+\]/.test(raw);
  const captions = /^WEBVTT(?:\s|$)/.test(raw) || /^\s*\d+:\d+.*-->/m.test(raw);
  const rows = json ? jsonRows(raw) : captions ? subtitleRows(raw) : raw.split("\n");
  const identify = catalogLookup(characters);
  const lines = [];
  for (const value of rows) {
    const plain = typeof value === "string";
    if (!plain && (!value || typeof value !== "object" || Array.isArray(value))) continue;
    const row = plain ? {} : value;
    if (/^(?:bgm|sfx|music|camera|background|effect|choice|jump|label|wait|animation)$/i.test(row.type)) continue;
    let text = label(plain ? value : row.text);
    if (!text && !("speaker" in row)) continue;
    let speaker = label(row.speaker) || label(row.name);
    const audio = new Set();
    const rawAudio = Array.isArray(row.audio) ? row.audio[0] : row.audio;
    if (rawAudio && rawAudio !== "0") {
      const number = id(String(rawAudio).trim());
      if (!number) throw new Error("无效的音频编号。");
      audio.add(number);
    }
    const marker = (_, digits) => {
      const number = id(digits);
      if (!number) throw new Error("无效的音频编号。");
      audio.add(number);
      return "";
    };
    text = text.replace(/^\[(\d+)\]/, marker).replace(/\[(\d+)\]$/, marker).trim();
    if (plain) {
      const match = text.match(/^([^：:\n]{1,60})[：:](?!\/\/)([\s\S]*)$/);
      if (match && !/^\d{1,2}:\d{2}/.test(text)) {
        speaker = match[1].trim();
        text = match[2].trim().replace(/^\[(\d+)\]/, marker).trim();
      }
    }
    if (audio.size > 1) throw new Error("同一句中出现多个音频编号。");
    if (!text && !(audio.size && "speaker" in row)) continue;
    const line = identify({ speaker, text }, row);
    if (audio.size) line.audio = [...audio][0];
    lines.push(line);
  }
  if (!lines.length) throw new Error("没有识别到有效对白。");
  return lines;
}
