// IDs in the installed fight_audio and role_audio tables. Some timelines
// provide only a skill effect. A card selection line (types 3–5) is a
// different recording from the actual cast (fightingvoc_29).
const castVoices = new Map([
  ["4303931", "1303929"], // 泥鯭的士
  ["4306331", "1306329"], // 皮克勒斯
]);

// Glyndŵr's nonverbal calls are language-neutral voice events. They must
// neither play on the effects bus nor trigger a second spoken fallback.
export const sharedBattleVoice = id => ["431360312","431360322","431360332"].includes(String(id));

export function battleCues(native, event, hub, lang = hub.lang) {
  const cues = [];
  for (const [time, group] of native?.sounds || []) {
    const ids = [...group];
    if (ids.includes("430790523")) {
      // 6's 307905 timeline names the voice only. Both spell-2 variants
      // are in this garment's skill bank. Select one, never stack them.
      const pair = ["430790521", "430790522"].filter(id => hub.hasEvent(id, "sfx"));
      if (pair.length) ids.push(hub.pickPath(pair, "6:skill2", event));
    }
    const effects = ids.filter(id => !sharedBattleVoice(id) && hub.hasEvent(id, "sfx", lang));
    const voices = ids.concat(ids.map(id => castVoices.get(id)).filter(Boolean));
    const voice = voices.find(id => hub.hasEvent(id, "voice", lang));
    cues.push({time, effects, voice});
  }
  return cues;
}
