// Pass a deployed/assembled reslib/events.json to check the hosted set, or
// omit the argument to check the full local catalogue. No media is fetched.
import {readFileSync, existsSync} from "node:fs";
import {battleCues, sharedBattleVoice, spellTakes} from "../docs/js/battle-audio.js";
import {followUpCue} from "../docs/js/follow-up.js";
import {previewRoster, aislingPreview} from "../docs/js/aisling-preview.js";
import {effectActor, resolveTimeline} from "../docs/js/native-effects.js";
import {combatRoster} from "../docs/js/combat-roster.js";

globalThis.window = new EventTarget();
const {audioHub} = await import("../docs/js/audio-hub.js");
const read = path => JSON.parse(readFileSync(path));
const media = "dist/reslib/";
const catalogue = read(process.argv[2] || media+"events.json");
audioHub.events = catalogue.events;
audioHub.roleLines = read("docs/registry/v1/media/voices.json").characters;
audioHub.hosted = catalogue.hosted ? new Set(catalogue.hosted) : null;
audioHub.settings.lang = "zh";
const characters = combatRoster(read("docs/registry/v1/combat/characters.json").characters);
const cues = read(media+"video/cues.json");
const summary = {heroes:characters.length, skins:0, actions:0, effects:0, calls:0, zh:0, en:0, ja:0, ko:0};
const preview = {actions:0,effects:0,zh:0,en:0,ja:0,ko:0};
const extras = {actions:0,effects:0,zh:0,en:0,ja:0,ko:0,triggered:0,replayOnly:0,unmappedActors:[]};
const filteredPools = {zh:0,en:0,ja:0,ko:0};
const files = new Set(), failures = [];
function inspect(id, channel, lang) {
  for (const group of audioHub.eventFiles(id,channel,lang)) {
    for (const file of group) files.add(file);
  }
}
for (const ch of previewRoster(characters)) {
  const practice = ch.id==="3161";
  const pack = practice ? aislingPreview() : {...read(media+"effects/"+effectActor(ch.id)+".json"), cues};
  const actions = [...ch.skills];
  const follow = followUpCue(ch.id,{},"");
  const trait = ch.passives?.traits;
  const triggered = trait?.eurekaFollowUp || trait?.ultFollowUp || trait?.followUp;
  if (follow.timeline) {
    actions.push({...follow,slot:"extra",kind:"attack"});
    extras[triggered ? "triggered" : "replayOnly"]+=ch.skins.length;
  } else if (triggered) extras.unmappedActors.push(ch.id);
  for (const skin of ch.skins) {
    if (!practice) summary.skins++;
    for (const skill of actions) {
      const isExtra = skill.slot==="extra";
      const counts = isExtra ? extras : practice ? preview : summary;
      const ev = {actorId:ch.id, skinId:skin.skinId, skillSlot:skill.slot, timeline:skill.timeline,isExtra,
        kind:skill.kind, side:"ally", targetIdxs:[0]};
      const native = resolveTimeline(pack,ev);
      counts.actions++;
      for (const lang of ["zh","en","ja","ko"]) {
        const plan = battleCues(native,ev,audioHub,lang);
        const voices = plan.filter(c=>c.voice);
        if (lang==="zh") {
          if (plan.some(c=>c.effects.length)) counts.effects++;
          else failures.push([skin.skinId,skill.slot,"sfx"]);
          for (const c of plan) for (const id of c.effects) inspect(id,"sfx",lang);
          if (voices.some(c=>sharedBattleVoice(c.voice))) summary.calls++;
        }
        if (voices.some(c=>!sharedBattleVoice(c.voice))) counts[lang]++;
        if (!voices.length && !isExtra && (lang==="zh" || lang==="en")) failures.push([skin.skinId,skill.slot,lang]);
        for (const c of voices) {
          inspect(c.voice,"voice",lang);
          const [group] = audioHub.eventFiles(c.voice,"voice",lang);
          if (spellTakes(group,ev,audioHub.roleLines,audioHub.events,lang).length<group.length) filteredPools[lang]++;
        }
      }
    }
  }
}
for (const file of files) if (!existsSync(media+"audio/"+file) && !existsSync("assets/audio-extracted/"+file)) {
  failures.push([file,"missing source"]);
}
console.log(JSON.stringify({hosted:!!audioHub.hosted,...summary,preview,extras,filteredPools,failures:failures.length,sample:failures.slice(0,12)},null,2));
if (failures.length || !summary.actions) process.exitCode=1;
