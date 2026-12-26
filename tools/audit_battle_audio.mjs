// Pass a deployed/assembled reslib/events.json to check the hosted set, or
// omit the argument to check the full local catalogue. No media is fetched.
import {readFileSync, existsSync} from "node:fs";
import {battleCues, sharedBattleVoice} from "../docs/js/battle-audio.js";
import {effectActor, resolveTimeline} from "../docs/js/native-effects.js";
import {combatRoster} from "../docs/js/combat-roster.js";

globalThis.window = new EventTarget();
const {audioHub} = await import("../docs/js/audio-hub.js");
const read = path => JSON.parse(readFileSync(path));
const media = "dist/reslib/";
const catalogue = read(process.argv[2] || media+"events.json");
audioHub.events = catalogue.events;
audioHub.hosted = catalogue.hosted ? new Set(catalogue.hosted) : null;
audioHub.settings.lang = "zh";
const characters = combatRoster(read("docs/registry/v1/combat/characters.json").characters);
const cues = read(media+"video/cues.json");
const summary = {heroes:characters.length, skins:0, actions:0, effects:0, calls:0, zh:0, en:0, ja:0, ko:0};
const files = new Set(), failures = [];
function inspect(id, channel, lang) {
  for (const group of audioHub.eventFiles(id,channel,lang)) {
    for (const file of group) files.add(file);
  }
}
for (const ch of characters) {
  const pack = {...read(media+"effects/"+effectActor(ch.id)+".json"), cues};
  for (const skin of ch.skins) {
    summary.skins++;
    for (const skill of ch.skills) {
      const ev = {actorId:ch.id, skinId:skin.skinId, skillSlot:skill.slot, timeline:skill.timeline,
        kind:skill.kind, side:"ally", targetIdxs:[0]};
      const native = resolveTimeline(pack,ev);
      summary.actions++;
      for (const lang of ["zh","en","ja","ko"]) {
        const plan = battleCues(native,ev,audioHub,lang);
        const voices = plan.filter(c=>c.voice);
        if (lang==="zh") {
          if (plan.some(c=>c.effects.length)) summary.effects++;
          else failures.push([skin.skinId,skill.slot,"sfx"]);
          for (const c of plan) for (const id of c.effects) inspect(id,"sfx",lang);
          if (voices.some(c=>sharedBattleVoice(c.voice))) summary.calls++;
        }
        if (voices.some(c=>!sharedBattleVoice(c.voice))) summary[lang]++;
        if (!voices.length && (lang==="zh" || lang==="en")) failures.push([skin.skinId,skill.slot,lang]);
        for (const c of voices) inspect(c.voice,"voice",lang);
      }
    }
  }
}
for (const file of files) if (!existsSync(media+"audio/"+file) && !existsSync("assets/audio-extracted/"+file)) {
  failures.push([file,"missing source"]);
}
console.log(JSON.stringify({hosted:!!audioHub.hosted,...summary,failures:failures.length,sample:failures.slice(0,12)},null,2));
if (failures.length || !summary.actions) process.exitCode=1;
