// A local-only media pack. Store Blobs, never paths or remote URLs from a manifest.
export const languages = ["zh", "en", "ja", "ko"];
export const effects = ["card", "merge", "hit", "crit", "ult", "heal"];
export const musicKeys = ["preparation", "battle", "result", "story"];
const audioExt = /\.(wav|mp3|ogg|opus|m4a|aac|flac|webm)$/i;
const imageExt = /\.(png|webp|jpeg|jpg)$/i;

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
function track(items = []) {
  requireValue(Array.isArray(items), "Invalid motion track");
  return items.map(({ at, name, end }) => {
    requireValue(typeof name === "string" && name && Number.isFinite(at) && at >= 0 &&
      (end == null || (Number.isFinite(end) && end > at)), "Invalid motion, face or mouth timing");
    return { name, at, end };
  }).sort((a, b) => a.at - b.at);
}
function id(n) {
  requireValue(/^[1-9]\d{0,11}$/.test(String(n)), "Invalid ID: " + n);
  return Number(n);
}
function language(lang) {
  requireValue(languages.includes(lang), "Unknown language: " + lang);
  return lang;
}
function label(v) {
  return typeof v === "string" ? v.trim() : "";
}
function textMap(v) {
  if (typeof v === "string") return v;
  return Object.fromEntries(languages.filter(l => label(v?.[l])).map(l => [l, label(v[l])]));
}
export function localText(v, lang) {
  return typeof v === "string" ? v : (v?.[lang] || v?.zh || v?.en || Object.values(v || {})[0] || "");
}

export async function readPack(files, defaultLang) {
  const media = new Map(), items = new Map(), used = new Set();
  const manifests = [];
  for (const file of files) {
    if (/\.json$/i.test(file.name)) manifests.push(file);
    else if (audioExt.test(file.name) || imageExt.test(file.name)) {
      requireValue(!media.has(file.name), "Duplicate filename: " + file.name);
      media.set(file.name, file);
    }
  }
  function fileFor(name, image = false) {
    const file = media.get(name);
    requireValue(file?.size > 0 && (image ? imageExt : audioExt).test(name), "Missing or unsupported file: " + name);
    used.add(name);
    return file;
  }
  function add(row) {
    requireValue(!items.has(row.key), "Duplicate entry: " + row.key);
    items.set(row.key, row);
  }
  function clip(c) {
    const audio = id(c.audio), lang = language(c.lang || defaultLang);
    const skin = c.skinId == null ? 0 : id(c.skinId);
    const heroId = c.heroId == null ? 0 : id(c.heroId);
    const type = c.type == null ? 0 : id(c.type);
    requireValue(!type || heroId, "A custom event needs heroId");
    add({ key: ["voice",lang,audio,skin].join(":"), audio, lang, skinId:skin, heroId, type,
      file:fileFor(c.file), subtitle:textMap(c.subtitle), motion:track(c.motion), face:track(c.face), mouth:track(c.mouth) });
  }
  function sound(kind, name, file) {
    requireValue((kind === "music" ? musicKeys : effects).includes(name), "Unknown sound: " + name);
    add({key:kind + ":" + name, file:fileFor(file)});
  }
  for (const manifest of manifests) {
    const pack = JSON.parse((await manifest.text()).replace(/^\uFEFF/,""));
    for (const c of pack.clips || []) clip(c);
    for (const kind of ["music","effects"]) {
      for (const [name,file] of Object.entries(pack[kind] || {})) sound(kind,name,file);
    }
    for (const s of pack.stories || []) {
      // Entry IDs and individual script IDs overlap in the catalog.
      requireValue((s.entry != null) !== (s.storyId != null), "Use either entry or storyId");
      const entry = id(s.entry ?? s.storyId);
      requireValue(Array.isArray(s.lines) && s.lines.length, "Missing lines: " + entry);
      const lines = s.lines.map(l => {
        const text = textMap(l.text);
        requireValue(localText(text,"zh") || l.audio != null, "Empty line: " + entry);
        return { speaker: label(l.speaker), heroId: l.heroId ? id(l.heroId) : null,
          skinId:l.skinId ? id(l.skinId) : null, audio:l.audio ? id(l.audio) : null,
          text, delay: Math.max(0, Math.min(30, Number(l.delay) || 0)),
          image:l.image ? fileFor(l.image,true) : null };
      });
      add({key:(s.entry != null ? "story:" : "script:")+entry, entry, lines});
    }
  }
  // Convenient import of a loose collection without any JSON.
  for (const [name] of media) {
    if (used.has(name)) continue;
    const stem = name.replace(audioExt, "");
    const match = /^(\d+)(?:\.(zh|en|ja|ko))?$/i.exec(stem);
    if (match) clip({ audio:match[1], lang:match[2]?.toLowerCase(), file:name });
    else if (stem.startsWith("bgm-")) sound("music",stem.slice(4),name);
    else if (stem.startsWith("sfx-")) sound("effects",stem.slice(4),name);
    else throw new Error("Unlisted file: " + name);
  }
  requireValue(items.size, "No media or story entries");
  return [...items.values()];
}

let opening;
function openLibrary() {
  if (!opening) opening = new Promise((resolve,reject) => {
    const req = indexedDB.open("9pets-media", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("library", {keyPath:"key"});
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}
export async function library(operation, entries) {
  const db = await openLibrary();
  return new Promise((resolve,reject) => {
    const tx = db.transaction("library", operation === "list" ? "readonly" : "readwrite");
    const store = tx.objectStore("library");
    let req;
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = () => reject(tx.error || new Error("Storage failed"));
    try {
      if (operation === "list") req = store.getAll();
      else if (operation === "clear") store.clear();
      else if (operation === "put") for (const entry of entries) store.put(entry);
      else throw new Error("Unknown library operation");
    } catch (err) { tx.abort(); reject(err); }
  });
}
