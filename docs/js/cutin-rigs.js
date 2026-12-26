import { clamp, ramp } from "./battle-direction.js";
import { resUrl } from "./reslib.js";

// Track 11 can replay the caster, or reference a completely different
// skeleton. Brackets denote a skin substitution and #n a prefab instance.
export function rigKey(path,skinId,skins) {
  const key=path.split(/[\/#]/,1)[0].replace(/[\[\]]/g,"");
  const selected=(path.includes("[") && skins?.[key+":"+skinId]) || key;
  return /^[a-z0-9_]+_z\d*$/.test(selected) ? selected : null;
}

let library;
export async function prepareCutins(pack,names,skinId) {
  const paths=new Set();
  for (const name of names) {
    for (const [tag,,,path] of pack.timelines[name][1]) {
      if (tag===11 && rigKey(path)) paths.add(path);
    }
  }
  if (!paths.size) return;
  const json=(path,fallback)=>fetch(resUrl("cutins/"+path)).then(r=>r.ok?r.json():fallback).catch(()=>fallback);
  library??=Promise.all([json("index.json",[]),json("skins.json",{})]);
  const [keys,skins]=await library;
  pack.cutinsBySkin=typeof DecompressionStream==="function" ? skins : {};
  const needed=new Set([...paths].map(p=>rigKey(p,skinId,pack.cutinsBySkin)));
  const variants=new Set(Object.values(pack.cutinsBySkin));
  pack.cutins=new Map();
  await Promise.allSettled([...needed].filter(k=>keys.includes(k) || variants.has(k)).map(async key=>{
    const {Assets,Spine}=await import("../vendor/spine-runtime.js");
    const url=resUrl("cutins/"+key);
    const skeleton=url+".skel",atlas=url+".atlas";
    if (variants.has(key)) {
      if (!Assets.cache.has(skeleton)) {
        const res=await fetch(skeleton+".gz");
        if (!res.ok) throw Error(key);
        let bytes=new Uint8Array(await res.arrayBuffer());
        if (bytes[0]===31 && bytes[1]===139) {
          const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
          bytes=new Uint8Array(await new Response(stream).arrayBuffer());
        }
        Assets.cache.set(skeleton,bytes);
      }
      await Assets.load(atlas);
    } else await Assets.load([skeleton,atlas]);
    // Cache only skeleton data. Actors from the same atlas often coexist,
    // e.g. the two dancers, so never share an AnimationState between them.
    const probe=Spine.from({skeleton,atlas,autoUpdate:false});
    pack.cutins.set(key,probe.skeleton.data);
    probe.destroy();
  }));
}

export function mountCutins(s,stage) {
  const actor=s.caster?.spine;
  if (!actor || s.reduced || !s.native.cutins?.length) return;
  const pack=s.native.pack;
  const pending=[];
  const attach=clip=>{
    const key=clip.path ? rigKey(clip.path,clip.skinId,pack.cutinsBySkin) : clip.key;
    const data=key==="caster" ? actor.skeleton.data : pack.cutins?.get(key);
    if (!data) {
      pending.push(clip);
      return;
    }
    if (!data.findAnimation(clip.name)) return;
    const rig=new actor.constructor({skeletonData:data,autoUpdate:false});
    rig.visible=false;
    rig.zIndex=2100;
    const entry=rig.state.setAnimation(0,clip.name,false);
    entry.mixDuration=0;
    stage.addChild(rig);
    (s.rigs??=[]).push({...clip,key,rig,entry});
  };
  s.native.cutins.forEach(attach);
  // The formation can appear while a large atlas is still in flight.
  // Attach late arrivals at the current clock, unless that shot has ended.
  if (pending.length) pack.cutinsReady?.then(()=>{
    if (!s.cutinsClosed) pending.splice(0).forEach(attach);
  });
}

export function removeCutins(s) {
  s.cutinsClosed=true;
  for (const {rig} of s.rigs || []) {
    rig.removeFromParent();
    rig.destroy();
  }
}

// The authored scenes use different origins and scales. Put their secondary
// camera in screen space, then invert the active battle camera for Pixi.
// Timings in these four profiles are in the original, unscaled clip clock.
export function palmFrame(w,h) {
  const size=Math.min(h,w*.79);
  const scale=Math.min(w*.000395,size*.00086);
  return [w*.365-548*scale,h*.5+size*.04+986*scale,scale];
}

export function rigFrame(s,clip) {
  const {w,h,clock:t,camera:cam}=s;
  const size=Math.min(h,w*.79);
  const [x,y,z]=clip.origin;
  const u=s.stageScale;
  const world=[w*.5+x*u,h*.672-(y+.15*z)*u,u/100];
  if (clip.key==="caster") return world;
  let px,py,scale;
  switch(s.heroId) {
    case "3120": {
      if (s.native.name!=="ndk_312003_unique_1ex") return world;
      // The hand grows out of the bottom left of the vortex.
      [px,py,scale]=palmFrame(w,h);
      break;
    }
    case "3094": {
      if (!s.ult || clip.name!=="unique_1") return world;
      // From the overhead jump through the street-level reverse angle.
      const turn=ramp(5,6.65,t);
      px=w*(.51-.114*turn);
      py=h*.5+size*(.42-.18*turn);
      scale=size*(.00116-.00021*turn);
      break;
    }
    case "3144": // Theatre curtain
      px=w*.5; py=h*.5+size*.51; scale=Math.max(w/4030,h/2190);
      break;
    case "3145": // Silhouette in the orb
      px=w*.5; py=h*.5; scale=Math.min(w/5400,h/2940);
      break;
    case "3149": {
      if (clip.key.endsWith("_z1")) {
        px=w*.5+size*(clip.name==="idle2"?.75:.12);
        py=h*.5+size*(.08+.25*ramp(2.83,4.6,t));
        scale=size/3100;
      } else {
        px=w*.5-size*.13; py=h*.5+size*.49; scale=size/1590;
      }
      break;
    }
    default: {
      // Normal stage coordinates work while the actor is sharing the
      // playing field. An isolated off-stage tableau has its own origin.
      const [pan,tilt]=s.rig;
      if (Math.abs(x)<=9 && Math.abs(y)<=6 && Math.abs(z)<=12 &&
          !(s.mask?.allies===0 && s.mask.opponents===0)) return world;
      px=w*.5+clamp((x-pan)*u,-w*.22,w*.22);
      py=h*.5+size*.18-clamp((y-tilt)*u,-size*.22,size*.25);
      scale=size/910;
    }
  }
  return [w*.5+(px-w*.5-cam.x)/cam.zoom,h*.5+(py-h*.5-cam.y)/cam.zoom,scale/cam.zoom];
}

export function syncCutins(s) {
  for (const clip of s.rigs || []) {
    const {rig,entry,start,dur}=clip;
    const age=s.clock-start;
    rig.visible=age>=0 && age<dur;
    if (!rig.visible) continue;
    // Both J tracks start at zero. The second initially duplicates his
    // pose off stage, then takes over at the cut after his jump.
    if (s.heroId==="3094" && s.ult && clip.name==="unique_1" && s.clock<4.5) {
      rig.visible=false;
      continue;
    }
    entry.trackTime=age;
    rig.update(0);
    if (s.heroId==="3094" && clip.name==="unique_1") {
      rig.tint=s.clock>6.6 ? 0x371c21 : 0xaf5441;
    }
    const [x,y,scale]=rigFrame(s,clip);
    rig.scale.set(scale);
    rig.position.set(x,y);
  }
}
