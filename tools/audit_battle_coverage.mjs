// Run after building models, audio events, effects and videos.
// Pass --reels to execute the practice session for every garment as well.
// Uses the same timeline/skin resolver as the browser. Counts selected
// resources, not frames actually drawn by a browser or Unity's full shaders.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { combatRoster } from "../docs/js/combat-roster.js";
import {actionTiming, createShot, blockActors, shotCamera} from "../docs/js/battle-direction.js";
import { effectActor, resolveTimeline, anchors, applyPlacement, cutTimelines } from "../docs/js/native-effects.js";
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
const cutins = new Set(present(media,"cutins/index.json") ? json(media,"cutins/index.json") : []);
const cutinsBySkin=present(media,"cutins/skins.json") ? json(media,"cutins/skins.json") : {};
const variants=new Set(Object.values(cutinsBySkin));
for (const key of variants) cutins.add(key);
const usedCutins=new Set(), missingCutins=new Set();
const hasPose=scene=>scene.animations.length || scene.cutins.some(c=>cutins.has(c.key));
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
// Sample actual timeline tracks on two aspect ratios with neutral actor bounds.
// A projection audit catches bad transforms. It cannot judge the rendered art.
const tracks = runReels ? json(media,"scenery/staging.json") : null;
const placement = runReels ? json(media,"scenery/placement.json") : null;
let projections=0;
function checkGeometry(event,scene) {
  for (const [w,h] of [[1280,720],[390,844]]) {
    const height=Math.min(h*.28,w*.22);
    const actor=f=>({visualX:w*f,visualY:h*.67,visualWidth:height*.65,visualHeight:height,
      anims:scene.animations.map(a=>a.name)});
    const caster=actor(.73);
    const targets=event.skillTarget==="self" ? [caster] : [actor(.22),actor(.36)];
    const timing=actionTiming(event,0,1,scene.cue);
    const s=createShot(event,caster,targets,{style:""},timing,1,false);
    s.native=scene;
    s.beats=scene.hits;
    const samples = new Set([.1,.3,.46,.56,.72,.86,.94,s.hit/s.end]);
    const prism = scene.name==="37_306605_unique" && !scene.video;
    if (prism) for (const time of [.3,1,6.7,6.82,6.95]) samples.add(time/scene.length);
    for (const t of samples) {
      s.t=t*s.end;
      blockActors(s,w,h);
      const camera=s.camera=shotCamera(s);
      const all=[camera.x,camera.y,camera.zoom,s.source.x,s.source.y];
      if (prism) {
        all.push(s.prismLift);
        if ((s.clock<6.7 && s.prismLift!==0) || (s.clock>6.94 && s.prismLift!==1)) {
          reelErrors.push([event.skinId,event.skillSlot,w,t,"prism cut outside its cue"]);
          return;
        }
      }
      for (const layer of scene.layers) {
        const age=s.clock-layer.start;
        if(age>=0 && age<layer.dur) all.push(...anchors(layer,s,age,s.stageScale).flat());
      }
      projections++;
      if (!all.every(Number.isFinite) || camera.zoom<=0) {
        reelErrors.push([event.skinId,event.skillSlot,w,t,"invalid geometry"]);
        return;
      }
    }
  }
}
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
  const prepared=pack ? cutTimelines(pack,effectActor(ch.id),skin.skinId) : [];
  for (const event of turns) {
    const scene = resolveTimeline(pack, event);
    if (event.actorId !== ch.id || event.skinId !== skin.skinId || !scene?.sounds.size) {
      reelErrors.push([ch.id, skin.skinId, event.skillSlot, event.actorId, event.skinId]);
    } else {
      if (!prepared.includes(scene.name)) reelErrors.push([ch.id,skin.skinId,"unprepared",scene.name]);
      checkGeometry(event,scene); reelCount++;
    }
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
    for (const file of variants) if (!present(media,"audio",file)) check("assets/audio-extracted/" + file);
  }
}
function tally(summary, scene) {
  summary.slots++;
  if (!scene) return;
  summary.timelines++;
  for (const {key} of scene.cutins) {
    if (key==="caster") continue;
    if (!cutins.has(key)) {missingCutins.add(key); continue;}
    for (const ext of [variants.has(key)?".skel.gz":".skel",".atlas",".webp"]) check("dist/reslib/cutins/"+key+ext);
    usedCutins.add(key);
  }
  if (hasPose(scene)) summary.poses++;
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
  const pack = effects.has(id) ? { ...json(fx, id + ".json"), cues, cutinsBySkin } : null;
  if (pack && runReels) {pack.tracks=tracks;applyPlacement(pack,placement[id]);}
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
      if (!scene || (!scene.video && (!hasPose(scene) || !scene.layers.some(l => l.rows?.length)))) {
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
  secondaryRigs:usedCutins.size, missingSecondaryRigs:[...missingCutins],
  unusedVideoCues: Object.entries(cues.videos).filter(([, [id]]) => !movies.has(id)).map(([name, [id]]) => [name, id]),
  ...(runReels ? {reelEvents: reelCount, projections, reelErrors: reelErrors.length, reelSample: reelErrors.slice(0, 5)} : {}),
  distinctSoundIds: soundIds.size,
  noParticleTrack: [...noParticles],
  noPoseTrack: [...noPose],
  unmappedSoundIds: [...unmapped],
  unresolved: [...unresolved],
  missingFiles: missing.size, missingSample: [...missing].slice(0, 10),
}, null, 2));
if (unresolved.size || missing.size || missingCutins.size || unmapped.size || !base.slots || all.audio !== all.slots ||
    (runReels && (reelErrors.length || reelCount !== all.slots))) process.exitCode = 1;
