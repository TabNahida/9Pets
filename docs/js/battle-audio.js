// IDs in the installed fight_audio and role_audio tables. Some timelines
// provide only a skill effect. A card selection line (types 3–5) is a
// different recording from the actual cast (fightingvoc_29).
const castVoices = new Map([
  ["4303931", "1303929"], // 泥鯭的士
  ["4306331", "1306329"], // 皮克勒斯
  // 37's 306604 extra track contains the effect only. The short exertion
  // take is byte-identical in the original and garment banks (both locales).
  ["430660441", "4306641"],
]);

// Glyndŵr's nonverbal calls are language-neutral voice events. They must
// neither play on the effects bus nor trigger a second spoken fallback.
export const sharedBattleVoice = id => ["431360312","431360322","431360332"].includes(String(id));

// In the 4.2 character_voice table, standard five-line outfits contain two
// lines per spell, then the ultimate. Mixed Wwise pools also include a short
// grunt shared with follow-ups. Keep full spell lines for the active cast.
// Special layouts and user-provided clips keep the original event choices.
function spellIds(event, roles) {
  if (!roles || !event || event.isExtra) return [];
  const start = {s1:0, s2:2, ult:4}[event.skillSlot];
  if (start==null) return [];
  const lines = roles[event.actorId]?.filter(([,type,skins]) =>
    type===18 && (!skins.length || skins.includes(Number(event.skinId))));
  return lines?.length===5 ? lines.slice(start,start+2).map(([id])=>id) : [];
}

export function spellTakes(group, event, roles, events, lang) {
  if (group.length<2) return group;
  const selected = spellIds(event,roles).flatMap(id=>events[id]?.[lang] || []);
  const matching = group.filter(path=>selected.includes(path));
  return matching.length ? matching : group;
}

export function missingCastVoice(event, hub, lang = hub.lang) {
  const ids = spellIds(event,hub.roleLines).filter(id=>hub.hasEvent(id,"voice",lang));
  return ids.length ? hub.pickPath(ids,"cast:"+lang,event) : null;
}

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
