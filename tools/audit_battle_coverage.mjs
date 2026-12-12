// Run after building models, audio events, effects and videos.
// Pass --reels to execute the practice session for every garment as well.
// Uses the same timeline/skin resolver as the browser. Counts selected
// resources, not frames actually drawn by a browser or Unity's full shaders.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { combatRoster } from "../docs/js/combat-roster.js";
import { effectActor, resolveTimeline } from "../docs/js/native-effects.js";
import { buildMemberCombatant } from "../docs/js/sim-engine.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const registry = join(root, "docs", "registry", "v1");
const media = join(root, "dist", "reslib");
const fx = join(media, "effects");
const json = (...parts) => JSON.parse(readFileSync(join(...parts), "utf8"));
const present = (...parts) => statSync(join(...parts), { throwIfNoEntry: false })?.size > 0;
const catalog = json(registry, "index.json").characters;
const characters = combatRoster(json(registry, "combat/characters.json").characters);
const runReels = process.argv.includes("--reels");
const byId = new Map(characters.map(c => [c.id, c]));
const enemies = json(registry, "combat/enemies.json").enemies;
const reelErrors = [];
let reelCount = 0;
const { events } = json(media, "events.json");
const cues = json(media, "video/cues.json");
const effects = new Set(readdirSync(fx).filter(f => /^\d+\.json$/.test(f)).map(f => f.slice(0, -5)));
const playable = new Set(characters.map(c => c.id));
const packs = new Set(characters.map(c => effectActor(c.id)));
const unresolved = new Set(), missing = new Set(), soundIds = new Set(), unmapped = new Set();
const noParticles = new Set(), noPose = new Set(), movies = new Set();
const count = () => ({
  slots: 0, timelines: 0, audio: 0, zh: 0, common: 0, poses: 0, particles: 0, cameras: 0, video: 0, damageSplits: 0,
});
const base = count(), all = count();
const check = (path) => {
  if (!present(root, path)) missing.add(path);
};
async function checkReel(ch, skin, pack) {
  // skill-reel reads the page query on import. Create an isolated instance
  // for each URL just as navigating to that skin would in the browser.
  const query = new URLSearchParams({mode:"skills", hero:ch.id, skin:skin.skinId});
  globalThis.location = new URL("https://example.invalid/battle.html?" + query);
  const { practiceConfig, skillEvents } = await import("../docs/js/skill-reel.js?" + query);
  const cfg = practiceConfig(byId);
  if(cfg.slots.length!==1)reelErrors.push([ch.id,skin.skinId,"non-solo preview"]);
  const members = cfg.slots.map(slot => buildMemberCombatant(slot, byId.get(slot.charId), null));
  const targets = cfg.enemySlots.map(id => {
    const base = enemies.find(row => row.id === id);
    return {...base, count:1, stats:{...base.stats}};
  });
  const turns = skillEvents({members, enemies:targets, turns:cfg.turns, policy:"smart"}, cfg.seed);
  if (turns.map(e => e.skillSlot).join(",") !== "s1,s2,ult") {
    reelErrors.push([ch.id, skin.skinId, "unexpected sequence", turns.map(e => e.skillSlot)]);
    return;
  }
  for (const event of turns) {
    const scene = resolveTimeline(pack, event);
    if (event.actorId !== ch.id || event.skinId !== skin.skinId || !scene?.sounds.size) {
      reelErrors.push([ch.id, skin.skinId, event.skillSlot, event.actorId, event.skinId]);
    } else reelCount++;
  }
}
function verifySound(id) {
  if (soundIds.has(id)) return;
  soundIds.add(id);
  const event = events[id];
  if (!event) {
    unmapped.add(id);
    return;
  }
  for (const lang of ["common", "zh", "en"]) {
    const variants = [event[lang] || [], event.layers?.[lang] || []].flat(Infinity);
    for (const file of variants) check("assets/audio-extracted/" + file);
  }
}
function tally(summary, scene) {
  summary.slots++;
  if (!scene) return;
  summary.timelines++;
  if (scene.animations.length) summary.poses++;
  else noPose.add(scene.name);
  if (scene.layers.some(l => l.rows?.length)) summary.particles++;
  else noParticles.add(scene.name);
  if (scene.cameras.length) summary.cameras++;
  if (scene.damage?.length > 1) summary.damageSplits++;
  if (scene.video) {
    summary.video++;
    movies.add(scene.video.key);
    check("dist/reslib/video/" + scene.video.key + ".webm");
  }
  const ids = [...scene.sounds.values()].flatMap(group => [...group]);
  ids.forEach(verifySound);
  if (ids.some(id => events[id])) summary.audio++;
  if (ids.some(id => events[id]?.zh)) summary.zh++;
  if (ids.some(id => events[id]?.common)) summary.common++;
}
for (const ch of characters) {
  const id = effectActor(ch.id);
  const pack = effects.has(id) ? { ...json(fx, id + ".json"), cues } : null;
  check("dist/reslib/effects/" + id + ".webp");
  if (!pack || !ch.skins.length || ch.skills.length !== 3) unresolved.add(ch.id);
  for (const [i, skin] of ch.skins.entries()) {
    if (runReels) await checkReel(ch, skin, pack);
    for (const field of ["localSkel", "localAtlas"]) {
      const path = skin.fightSpine?.[field];
      if (path) check(path.replace(/^models\//, "dist/canonical/"));
      else missing.add(skin.skinId + "/" + field);
    }
    for (const skill of ch.skills) {
      const scene = resolveTimeline(pack, {
        side: "ally", actorId: ch.id, skinId: skin.skinId, skillSlot: skill.slot,
        kind: skill.kind, timeline: skill.timeline, targetIdxs: [0],
      });
      if (!scene || (!scene.video && (!scene.animations.length || !scene.layers.some(l => l.rows?.length)))) {
        unresolved.add(ch.id + "/" + skin.skinId + "/" + skill.slot);
      }
      if (i === 0) tally(base, scene);
      tally(all, scene);
    }
  }
}
const profileOnly = catalog.filter(c => c.profileOnly);
for (const c of profileOnly) if (c.profileImage) check("dist/reslib/" + c.profileImage);
console.log(JSON.stringify({
  catalog: catalog.length,
  hasModel: catalog.filter(c => c.hasChibiSpine).length,
  profileOnly: profileOnly.map(c => c.charId),
  modelOutsideCombat: catalog.filter(c => c.hasChibiSpine && !playable.has(c.charId)).map(c => c.charId),
  combatIds: playable.size,
  combatSkins: characters.reduce((sum, c) => sum + c.skins.length, 0),
  distinctActors: packs.size,
  sharedActors: characters.filter(c => c.id !== effectActor(c.id)).map(c => [c.id, effectActor(c.id)]),
  effects: effects.size,
  unusedEffects: [...effects].filter(id => !packs.has(id)),
  defaultSkin: base, allSkins: all,
  distinctVideos: movies.size,
  unusedVideoCues: Object.entries(cues.videos).filter(([, [id]]) => !movies.has(id)).map(([name, [id]]) => [name, id]),
  ...(runReels ? {reelEvents: reelCount, reelErrors: reelErrors.length, reelSample: reelErrors.slice(0, 5)} : {}),
  distinctSoundIds: soundIds.size,
  noParticleTrack: [...noParticles],
  noPoseTrack: [...noPose],
  unmappedSoundIds: [...unmapped],
  unresolved: [...unresolved],
  missingFiles: missing.size, missingSample: [...missing].slice(0, 10),
}, null, 2));
if (unresolved.size || missing.size || unmapped.size || !base.slots || all.audio !== all.slots ||
    (runReels && (reelErrors.length || reelCount !== all.slots))) process.exitCode = 1;
