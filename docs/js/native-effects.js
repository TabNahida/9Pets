// Unity Timeline tracks exported by tools/build_battle_effects.py.
// Times are authored seconds, including the leading conditional tracks.
// We keep one atlas per party member. A scene change drops unused images.
import { resUrl } from "./reslib.js";
import { clamp, mix, ramp } from "./battle-direction.js";
import { loadStageTables, primeSet, staging } from "./ritual-sets.js";
import { prepareCutins, rigKey } from "./cutin-rigs.js";
import { aislingPreview } from "./aisling-preview.js";
import { followUpCue } from "./follow-up.js";

// Some materials repeat a texture under a shader-supplied mask. Projecting
// those directly as a quad produces bright square borders. Estimate the
// missing mask once, when decoding the atlas, never on the animation clock.
function softenEdges(atlas,sprites) {
  const canvas=document.createElement("canvas");
  canvas.width=atlas.width;
  canvas.height=atlas.height;
  const ctx=canvas.getContext("2d");
  ctx.drawImage(atlas,0,0);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const data=pixels.data;
  for (const [x,y,w,h] of sprites) {
    const at=(u,v)=>4*((y+v)*canvas.width+x+u)+3;
    let border=0;
    for(let i=0;i<w;++i) border+=data[at(i,0)]+data[at(i,h-1)];
    for(let j=0;j<h;++j) border+=data[at(0,j)]+data[at(w-1,j)];
    border/=2*(w+h);
    if (border<6) continue;
    const level=clamp(13/border,.08,1);
    for(let j=0;j<h;++j) {
      for(let i=0;i<w;++i) {
        const r2=(2*i/w-1)**2+(2*j/h-1)**2;
        data[at(i,j)]*=level*(1-ramp(.2,1,r2));
      }
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}

let cueRequest, placementRequest;

// Released v1 atlases flattened prefab positions before applying their
// parent's pitch/roll. The small upgrade file contains absolute values, not
// offsets. Missing files (old offline sets) retain their existing transforms.
export function applyPlacement(pack, corrections) {
  if (!corrections || pack.transformVersion>=2) return;
  for (const [key,changes] of Object.entries(corrections.systems || {})) {
    const rows=pack.systems[key];
    if (!rows) continue;
    for (const [i,...geometry] of changes) {
      if (rows[i] && geometry.length===6 && geometry.every(Number.isFinite)) {
        rows[i].splice(4,6,...geometry);
      }
    }
  }
  for (const [key,changes] of Object.entries(corrections.timelines || {})) {
    const clips=pack.timelines[key]?.[1];
    if (!clips) continue;
    for (const [i,...fields] of changes) {
      if (clips[i]?.length===6) clips[i].push(...fields);
    }
  }
  pack.transformVersion=2;
}

async function loadAtlas(hero) {
  try {
    const path = "effects/" + hero;
    const response = await fetch(resUrl(path+".json"));
    if (!response.ok) return null;
    const pack = await response.json();
    const atlas = new Image();
    atlas.crossOrigin="anonymous";
    atlas.src = resUrl(path+".webp");
    const ready=atlas.decode();
    if (!(pack.transformVersion>=2)) {
      placementRequest ??= fetch(resUrl("scenery/placement.json"))
        .then(r=>r.ok?r.json():{}).catch(()=>({}));
      const [,patches]=await Promise.all([ready,placementRequest]);
      applyPlacement(pack,patches[hero]);
    } else await ready;
    return {...pack,atlas:softenEdges(atlas,pack.sprites)};
  } catch {
    return null;
  }
}

export function effectActor(hero) {
  // Residual Image uses APPLe's combat skeleton and skill IDs.
  return String(hero)==="3999" ? "3028" : String(hero);
}

const skyKey="37-prism-sky";

async function movieBlob(url,signal) {
  const response=await fetch(url,{signal});
  if (!response.ok) throw Error(response.status);
  return response.blob();
}

// Several garments override a single attack but retain the original film
// (e.g. 315502). X and Nautika use 30100131 and 312002 for their first film.
export function cutTimelines(pack,hero,skinId) {
  const available=Object.keys(pack.timelines);
  const outfit=skinId || hero+"01";
  const selected=available.filter(key=>key.includes("_"+outfit+"_"));
  const base=available.filter(key=>key.includes("_"+hero+"01_"));
  for (const key of base) {
    if (!selected.includes(key.replace("_"+hero+"01_","_"+outfit+"_"))) selected.push(key);
  }
  if (!selected.some(k=>k.includes("_unique"))) {
    const fallback=available.find(k=>k.includes("_unique"))?.split("_unique")[0];
    if (fallback) selected.push(...available.filter(k=>k.startsWith(fallback+"_unique")));
  }
  return selected;
}

async function prepareCuts(pack,hero,skinId) {
  const selected=cutTimelines(pack,hero,skinId);
  if (pack.art) {
    for (const key of selected) primeSet(pack,key);
    if (selected.includes("37_306605_unique")) {
      const sky=new Image();
      sky.src=resUrl("scenery/"+skyKey+".png");
      pack.art.set(skyKey,sky);
    }
  }
  pack.cutinsReady=prepareCutins(pack,selected,skinId);
  const jobs=[pack.cutinsReady];
  for (const [key,image] of pack.art || []) {
    jobs.push(image.decode().catch(()=>pack.art.delete(key)));
  }
  // Keep just the current outfit's cut in the active scene. Installed ZIP
  // entries already have local Blob URLs and need no network prefetch.
  pack.movies=new Map();
  for (const name of selected) {
    const key=pack.cues?.videos?.[name]?.[0];
    if (!key || !/^[\w-]+$/.test(key) || pack.movies.has(key)) continue;
    const url=resUrl("video/"+key+".webm");
    if (url.startsWith("blob:")) continue;
    const request=movieBlob(url).catch(()=>{pack.movies.delete(key);return null;});
    pack.movies.set(key,request);
    jobs.push(request);
  }
  // Optional media must not prevent the formation from appearing offline.
  if (jobs.length) {
    let timer;
    await Promise.race([Promise.all(jobs),new Promise(done=>{timer=setTimeout(done,1800);})]);
    clearTimeout(timer);
  }
}

export async function loadEffects(hero,skinId,reduced=false) {
  hero=effectActor(hero);
  if (hero==="3161") return aislingPreview();
  if (!/^3\d{3}$/.test(hero)) return null;
  cueRequest ??= fetch(resUrl("video/cues.json"))
    .then(r=>r.ok?r.json():null).catch(()=>null);
  const [pack,cues,tables]=await Promise.all([loadAtlas(hero),cueRequest,loadStageTables()]);
  const timelines=cues?.actors?.[hero];
  const result=pack ? Object.assign(pack,tables,{cues,art:new Map()}) :
    timelines ? {timelines,cues,systems:{}} : null;
  if (result && !reduced) await prepareCuts(result,hero,skinId);
  return result;
}

function timelineName(pack, event) {
  const skin = String(event.skinId || event.actorId+"01");
  // Replays saved before named follow-ups only contain "extra" and actorId.
  const timeline = event.skillSlot==="extra"
    ? followUpCue(event.actorId,event,event.skillNameZh).timeline : event.timeline;
  const original = (timeline || "").toLowerCase().replace(/\.playable$/,"");
  const variant = original.replace(/_3\d{5}(?:\d\d)?_/,"_"+skin+"_");
  const suffix = {s1:"skill1",s2:"skill2",ult:"unique"}[event.skillSlot];
  const available = Object.keys(pack.timelines);
  return available.includes(variant) ? variant :
    available.includes(original) ? original : suffix && (
      available.find(k=>k.endsWith("_"+skin+"_"+suffix)) ||
      available.find(k=>k.endsWith("_"+event.actorId+"01_"+suffix)));
}

// Isolate a conditional prologue, e.g. 6's 1.85s pre-roll, and collect
// simultaneous voice/sound pairs before invoking any of the playback hooks.
export function resolveTimeline(pack,event) {
  if (!pack || event.side==="enemy" || event.kind==="dot") return null;
  let name = timelineName(pack,event);
  if (!name) return null;
  if (/^aijiao_\d+_unique$/.test(name) && pack.timelines[name+"_pre"]) name+="_pre";
  let [duration,clips] = pack.timelines[name];
  // The simulator resolves charged ultimates in one event. Keep both the
  // channel and its release on that same clock (one damage callback).
  const next=/^(?:tsnn|alaifu)_\d+_unique$/.test(name) ? name+"_1" :
    /^deleike_\d+_unique1$/.test(name) ? name.slice(0,-1)+"2" :
    /^aijiao_\d+_unique_pre$/.test(name) ? name.slice(0,-4) :
    /^ndk_\d+_unique_1ex$/.test(name) ? name.slice(0,-3)+"2" : null;
  const split=duration,follow=next && pack.timelines[next];
  let movie=pack.cues?.videos?.[name];
  let damage=pack.cues?.damage?.[name];
  if (follow) {
    clips=clips.concat(follow[1].map(([type,t,...args])=>[type,t+duration,...args]));
    const cut=pack.cues?.videos?.[next];
    if (cut) movie=[cut[0],duration+cut[1],cut[2]];
    const parts=pack.cues?.damage?.[next];
    if (parts) damage=parts.map(([at,share])=>[duration+at,share]);
    duration+=follow[0];
  }
  if (!clips.length) return null;
  const offset = Math.min(clips[0][1],movie?.[1]??Infinity,damage?.[0][0]??Infinity);
  const length = duration-offset;
  if (length < .3) return null;
  const sounds = new Map(), hits = [], layers = [], animations = [], cameras=[], cutins=[];
  const video=movie && {key:movie[0],start:movie[1]-offset,duration:movie[2]};
  for (const [type,from,dur,key,a,b,c,d,e,bend,path] of clips) {
    const start = from-offset;
    if (type===10) {
      const id = key.replace(/\D/g,"");
      if (id) {
        if (!sounds.has(start)) sounds.set(start,new Set());
        sounds.get(start).add(id);
      }
    } else if (type===30) {
      const variants=pack.cues?.cameras?.[key.toLowerCase()];
      const frames=variants?.[(event.targetIdxs?.[0]??0)+1] || variants?.[1];
      if (frames) cameras.push({start,dur,frames});
    } else if (type===9) {
      animations.push({start,name:key,dur});
    } else if (type===11 && a && rigKey(key)) {
      // These clips have a separate atlas and run in parallel. In particular
      // their "idle" is frequently a full animated foreground or transition.
      cutins.push({key:rigKey(key,event.skinId,pack.cutinsBySkin),path:key,skinId:event.skinId,
        start,dur,name:a,origin:position(b)});
    } else if (type===11 && key.includes(event.actorId) && a) {
      if (name==="37_306604_skill1" && a==="skill1_3") {
        cutins.push({key:"caster",start,dur,name:a,origin:position(b)});
        continue;
      }
      // A secondary animated rig may continue the pose of the primary one.
      // For a single stage actor we seek it to the cut on the same clock.
      const previous = animations[animations.length-1];
      const at = previous ? Math.max(previous.start+previous.dur,start) : start;
      if (at < start+dur) animations.push({start:at,name:a,origin:b,seek:at-start,dur:dur-(at-start),secondary:true});
    } else if (type===3 && hits.at(-1)!==start) {
      hits.push(start);
    } else if (type>=5 && type<=8 && pack.systems[key]) {
      const rows=pack.systems[key];
      const origin=position(type===5 ? b : type===7 ? a : c);
      const order=Number(type===5 ? c : type===8 ? d : b)||0;
      const flight=type===6 && c!==undefined ? {
        dest:position(d),ease:e?.trim().toLowerCase(),bend:bend?.split("#").map(Number),
        path:path?.split("|").filter(Boolean).map(k=>k.split("#").map(Number)),
      } : null;
      const mount=type===8 && !a ? (b==="3" || b==="0" ? "mountroot" : b?.startsWith("mount") ? b : "mountbody") : a;
      layers.push({type,start,dur,key,mount,order,origin,flight,rows,
        fieldCenter:type===7 && event.skillSlot!=="ult" ? bakedField(rows,origin[0]) : null,
        extent:(type===5 || type===7) ? overheadExtent(rows) : 0});
    }
  }
  if (damage?.length) {
    hits.length=0;
    for (const [at] of damage) hits.push(at-offset);
  }
  // The charged outfit's loop is a separate, interactive CQ timeline.
  // Fit one pass in the existing gap and keep the movie and damage clocks intact.
  if (name==="ndk_312003_unique_1ex" && video) {
    const palm=cutins.find(c=>c.name==="change");
    if (palm) {
      const start=palm.start+palm.dur;
      const cast=pack.timelines.ndk_312003_cq_11?.[1]?.find(c=>c[0]===9)?.[3];
      cutins.length=0;
      cutins.push(palm,{...palm,name:cast || "idle1",start,dur:video.start-start});
    }
  }
  const ult = event.skillSlot==="ult";
  const impact = hits.at(-1) ?? length*(ult ? .76 : .58);
  const first = hits[0] ?? impact;
  const flight = layers.find(l=>l.type===6);
  const launch = Math.min(flight?.start ?? first*(ult ? .69 : .56), first);
  const cue = {durationMs:length*1000,impactMs:impact*1000,launchMs:launch*1000,
    recoverMs:(impact+(length-impact)*.42)*1000,animation:animations[0]?.name};
  const stage=staging(pack,name,offset,next,split);
  if (name==="ndk_312002_unique_1ex") {
    // The release reuses both crater plates. Hold their first appearance
    // across the interactive pause instead of cutting to an idle caster.
    for (const plate of stage.plates || []) {
      const followUp=stage.plates.find(p=>p.path===plate.path && p.start>plate.end);
      if (followUp && followUp.start-plate.end<1) {
        plate.end=followUp.end;
        followUp.end=followUp.start;
      }
    }
    if (stage.plates) stage.plates=stage.plates.filter(p=>p.end>p.start);
  }
  return {name,length,cue,pack,sounds,hits,layers,animations,cameras,video,damage,cutins,
    preview:!!pack.preview,...stage};
}

// Allocate whole damage points by rounding cumulative shares. The displayed
// parts always add up to the exact resolved damage, including rounding.
export function damageParts(native,total) {
  if (!(total>0) || !(native?.damage?.length>1)) return null;
  let sum=0,previous=0;
  return native.damage.map(([,share],i,parts)=>{
    sum+=share;
    const next=i===parts.length-1 ? total : Math.min(total,Math.round(total*sum));
    const amount=next-previous;
    previous=next;
    return amount;
  });
}

export function mountVideo(parent,s) {
  const clip=s.native?.video;
  if (!clip || s.reduced || !parent || !/^[\w-]+$/.test(clip.key)) return;
  const el=document.createElement("video");
  if (!el.canPlayType('video/webm; codecs="vp9"')) return;
  el.className="battle-movie";
  el.dataset.clip=clip.key;
  el.muted=true;
  el.playsInline=true;
  el.disablePictureInPicture=true;
  el.preload="auto";
  el.setAttribute("aria-hidden","true");
  el.playbackRate=clamp(s.rate*s.native.length/s.end,.25,4);
  parent.append(el);
  s.movie=el;
  const url=resUrl("video/"+clip.key+".webm");
  if (url.startsWith("blob:")) {
    el.src=url;
  } else {
    // Simple local servers may not implement byte ranges. Decode a single
    // seekable Blob so resuming and clock corrections work there too.
    const controller=s.videoRequest=new AbortController();
    const warm=s.native.pack.movies?.get(clip.key);
    (warm || movieBlob(url,controller.signal)).then(blob=>{
      if (!blob) throw Error(clip.key);
      if (s.movie===el) el.src=s.movieUrl=URL.createObjectURL(blob);
    }).catch(()=>syncVideo(s,true,true));
  }
}

export function syncVideo(s,paused,finished=false) {
  const el=s.movie;
  if (!el) return;
  const clip=s.native.video;
  const time=s.t/s.end*s.native.length-clip.start;
  if (finished || el.error || time>=clip.duration || s.t>=s.end) {
    el.pause();
    el.remove();
    el.removeAttribute("src");
    el.load();
    s.movie=null;
    s.videoRequest?.abort();
    if (s.movieUrl) URL.revokeObjectURL(s.movieUrl);
    return;
  }
  if (paused) { el.pause(); return; }
  if (time<0 || el.readyState<2) return;
  // Muted playback follows the battle clock. Correct only material drift,
  // such as a cold decoder or a suspended browser tab.
  if (!el.seeking && Math.abs(el.currentTime-time)>.22 && time<el.duration) {
    el.currentTime=time;
  }
  if (el.paused && !el.ended && !s.playingMovie) {
    s.playingMovie=true;
    el.play().catch(()=>{}).finally(()=>{s.playingMovie=false;});
  }
  const end=Math.min(clip.duration,el.duration || clip.duration);
  el.style.opacity=ramp(0,.075,time)*(1-ramp(end-.12,end,time));
}

function curve(keys,t) {
  if (!keys.length) return 1;
  if (t<=keys[0]) return keys[1];
  for (let i=2; i<keys.length; i+=2) {
    if (t<=keys[i]) return mix(keys[i-1],keys[i+1], (t-keys[i-2])/Math.max(.0001,keys[i]-keys[i-2]));
  }
  return keys[keys.length-1];
}

function position(value) {
  const [x,y,z]=value?.split(",").map(Number) || [];
  return [x||0,y||0,z||0];
}

// Size elevated, tightly grouped sigils as a single layer. Ignore large
// translucent halos, which intentionally extend outside the action area.
function overheadExtent(rows) {
  const heights=rows.map(row=>row[5]).sort((a,b)=>a-b);
  const center=heights[heights.length>>1];
  if (!(center>3.8 && center<12)) return 0;
  let radius=0;
  for (const row of rows) {
    if (Math.abs(row[5]-center)<1 && row[1]>.5) radius=Math.max(radius,row[8]*.5);
  }
  return center+Math.min(radius,5.5);
}

// Some group effects store the enemy formation offset twice, in the
// Timeline AND inside their emitters. Test the median so an isolated spark
// or one wide trail never moves the rest of the prefab.
function bakedField(rows,x) {
  if (x>-3.8 || rows.length<2) return null;
  const xs=rows.map(row=>row[4]).sort((a,b)=>a-b);
  const center=(xs[(xs.length-1)>>1]+xs[xs.length>>1])*.5;
  return Math.abs(center-x)<1.45 ? center : null;
}

function mount(unit,point,name,root) {
  const sp=unit?.spine;
  const bone=name && sp?.skeleton?.findBone(name);
  if (bone) return [sp.x+bone.worldX*sp.scale.x,sp.y+bone.worldY*sp.scale.y];
  if (root || name==="mountroot" || name==="mountbottom" || name==="mountfoot") return [point.x,point.feet];
  if (name==="mounthead" || name==="mounttop") return [point.x,point.feet-point.height*.92];
  return [point.x,point.y];
}

function offset([x,y],[dx,dy,z],scale) {
  return [x+dx*scale,y-(dy+z*.12)*scale];
}

// Stage coordinates use the original ground plane, not the midpoint of
// two moving actors. Align the opposing formation's -6 mark with its spawn.
function field(s,xyz,scale) {
  let x=s.w*.5,y=s.h*.675;
  if (s.units.length && !s.support && xyz[0]<0) {
    const f=ramp(0,5,-xyz[0]);
    x+=f*(s.groupX+6*scale-x);
    y=mix(y,s.units.reduce((sum,u)=>sum+u.visualY,0)/s.units.length,f);
  } else if (s.support && s.units.length && xyz[0]===0) {
    x=s.groupX;
  }
  return offset([x,y],xyz,scale);
}

function flightTime(ease,t) {
  if (ease==="easeinquad") return t*t;
  if (ease==="easeincubic") return t**3;
  if (ease==="easeoutcubic") return 1-(1-t)**3;
  if (ease==="easeinexpo") return t===0 ? 0 : 2**(10*(t-1));
  if (ease==="easeoutexpo") return t===1 ? 1 : 1-2**(-10*t);
  if (ease==="easeinsine") return 1-Math.cos(t*Math.PI*.5);
  return t;
}

function flightLift(flight,t) {
  const keys=flight.path;
  if (keys?.length>1) {
    // Unity AnimationCurve keys store the in/out tangents in units per second.
    const i=keys.findIndex(k=>k[0]>=t);
    if (i<=0) return keys[i===0 ? 0 : keys.length-1][1];
    const a=keys[i-1],b=keys[i],dt=b[0]-a[0],u=(t-a[0])/dt;
    const lift=mix(a[1],b[1],u*u*(3-2*u))+dt*u*(1-u)*((1-u)*a[3]-u*b[2]);
    return Number.isFinite(lift) ? lift : 0;
  }
  const [peak,height]=flight.bend || [];
  if (peak>0 && peak<1 && height) return height*(1-((t-peak)/(t<peak?peak:1-peak))**2);
  return 0;
}

// These field clips use the centre of the affected formation as their local
// origin. Their packed (0,0,1) alone would put both effects at mid-stage.
function formationProjection(layer,s,scale) {
  if (layer.fieldCenter!=null || layer.key.startsWith("v3a7_xran/xran_skill2_03") ||
      layer.key==="v2a2_37_qysc/37_qysc_skill2_01") {
    const group=s.targets.length ? s.targets : [s.source];
    const xs=group.map(p=>p.x);
    const left=Math.min(...xs),right=Math.max(...xs),x=(left+right)/2;
    const y=group.reduce((v,p)=>v+p.feet,0)/group.length;
    const height=Math.max(...group.map(p=>p.height));
    if (layer.type===6) return {destination:[x,y]};
    if (layer.fieldCenter!=null) {
      const units=layer.key.startsWith("v2a2_37_qysc/") ?
        Math.min(scale,height*.19,s.h*.058) : scale;
      return {units,point:[x-layer.fieldCenter*units,y-layer.origin[1]*units]};
    }
    // The dome covers the actual team. Its stock 65-unit glare was taller
    // than the entire stage in a one-member preview.
    const units=Math.min(scale,Math.max(1.62*height,right-left+height)/12);
    return {units,point:[x,y],dome:true};
  }
  if ((layer.key===lucyFlash || (layer.key===lucyBolt && layer.flight)) && s.targets.length) {
    // The launch offsets are in the caster's local frame. Compress them
    // for a small rig or a narrow gap, including the trail and its muzzle.
    const p=s.source;
    const gap=Math.abs(s.targets[0].x-p.x);
    const units=Math.min(scale,.235*p.height,.12*gap);
    return layer.key===lucyFlash ? {units} : {units,muzzle:offset([p.x,p.feet],layer.origin,units)};
  }
  // The smaller blue ground mark follows an individual target's root.
  if (layer.key==="v2a0_hzsx/hzsx_skill1_02") {
    const target=s.targets[0] ?? s.source;
    return {floor:true,units:Math.min(scale,1.25*target.height/9.795)};
  }
  const floor=/\/hzsx_skill2_02(?:_1)?$/.test(layer.key);
  const bubble=/^v1a5_aizila\/aizila_skill1_0[234]$/.test(layer.key);
  const book=layer.key==="v1a7_makusi/makusi_skill2_03";
  if (!floor && !bubble && !book) return null;
  const group=s.targets.length ? s.targets : [s.source];
  const xs=group.map(p=>p.x);
  const left=Math.min(...xs),right=Math.max(...xs);
  const x=(left+right)/2;
  const height=Math.max(...group.map(p=>p.height));
  const mean=key=>group.reduce((sum,p)=>sum+p[key],0)/group.length;
  // Keep the 9-unit orbits and 15.4-unit sphere sized to the formation even
  // when one small actor occupies the whole shot. Scale their halos together.
  if (floor) {
    const units=Math.min(scale,Math.max(1.65*height,right-left+.94*height)/9);
    return {floor,units,point:[x,mean("feet")]};
  }
  const y=mean("y");
  if (book) {
    // Fit the lines of type to the targets' torsos. The surrounding halo
    // reaches 20 units across, much wider than the actual printed area.
    const units=Math.min(scale,(right-left+1.32*height)/12);
    return {book,units,point:[x,y+.1*height]};
  }
  // The incoming sparks are centred at (-.78,1.607) inside their prefabs.
  // Both flights converge at the centre of the single shared sphere.
  if (layer.type===6) return {destination:[x+.78*scale,y+1.607*scale]};
  const units=Math.min(scale,Math.max(1.50*height,right-left+height)/15.4);
  return {units,point:[x,y+1.76*units],spores:[x,y+1.4*units]};
}

export function anchors(layer,s,age,scale,projection=formationProjection(layer,s,scale)) {
  const {source,targets,units,caster}=s;
  const {mount:name,origin,flight}=layer;
  if (layer.type===5) return [offset(mount(caster,source,name,!name),origin,scale)];
  if (layer.type===8) return targets.map((p,i)=>offset(mount(units[i],p,name,false),origin,scale));
  if (layer.type===7) return [projection?.point ?? field(s,origin,scale)];
  const t=clamp(age/layer.dur);
  if (!flight) {
    const bone=/^\d+$/.test(name) ? "special"+name : name;
    const [x,y]=mount(caster,source,bone,false);
    return targets.map(p=>[mix(x,p.x,t),mix(y,p.y,t)]);
  }
  const f=flightTime(flight.ease,t),lift=flightLift(flight,t)*scale;
  if (projection?.muzzle) {
    const [x,y]=projection.muzzle;
    return targets.map(p=>{
      const [tx,ty]=offset([p.x,p.feet-.59*p.height],flight.dest,projection.units);
      return [mix(x,tx,f),mix(y,ty,f)-lift];
    });
  }
  // A flight cannot inherit a landscape-size muzzle offset on a small rig.
  // Keep the path endpoints and particles in the same model-space units.
  const local=s.heroId==="3066" && !s.ult;
  const unit=Math.min(scale,source.height*(local ? .32 : .5));
  const [x,y]=offset([source.x,source.feet],origin,unit);
  const at=([tx,ty])=>[mix(x,tx,f),mix(y,ty,f)-lift];
  if (projection?.destination) return [at(projection.destination)];
  // A field-directed shot travels once. A targeted shot ends at the
  // indicated mount, with the authored offset measured in world units.
  if (name==="1" || name==="4") return [at(field(s,flight.dest,scale))];
  const target=name==="2" ? "mountbody" : name.startsWith("mount") ? name : "mountroot";
  return targets.map((p,i)=>at(offset(mount(units[i],p,target,false),flight.dest,local ? Math.min(unit,p.height*.087) : Math.min(unit,p.height*.5))));
}

const floorDepth=.155;

function paintEmitter(ctx,s,row,origin,scale,time,edge,seed,limit,projection,heading) {
  const [id,opacity,delay,life,x,y,z,width,height,angle,spin,speed,radius,count,cycle,mode,size,alpha,sheet]=row;
  const floor=projection?.floor;
  const book=projection?.book;
  // The type fades before the cross if played as a particle burst. Allow
  // its ten-frame strips to remain legible through the initial flash.
  const typeStrip=book && sheet[1]===10;
  const age=(time-delay)*(typeStrip ? .62 : 1);
  if (age<0 || !life || (!cycle && age>life)) return 0;
  const {sprites,atlas}=s.native.pack;
  const [u,v,w,h]=sprites[id];
  const [cols=1,rows=1,loops=1]=sheet;
  const stride=w/(cols||1), step=h/(rows||1);
  // Mode 2 is already foreshortened by the exporter. Only the horizontal
  // square decals need the ground-plane transform; the sparks stay upright.
  const decal=floor && mode===0 && !radius && !speed && Math.abs(y)<.1 && width===height && width>=7;
  // Coincident, stationary copies in this field produce opaque colour
  // bands under additive blending. Keep the type's contrast in one pass.
  const copies=book && !speed && !radius && !cycle ? 1 : count;
  let drawn=0;
  for(let i=0; i<copies && drawn<limit; i++) {
    // Use stable per-emitter seeds so scrubbing/pausing cannot reshuffle particles.
    const hash=Math.imul(seed + 7151*i,0x9e3779b1)>>>0;
    const a=(hash/4294967296)*Math.PI*2;
    const start=cycle && count>1 ? i/count*Math.min(life,cycle) : 0;
    const dt=cycle ? (age-start)%Math.max(cycle,life) : age;
    if(dt<0 || dt>life) continue;
    const t=dt/life;
    const travel=speed*dt*(1-.33*t);
    const spread=(radius*((hash&1023)/1023)+(floor ? 0 : travel))*scale;
    const px=origin[0]+x*scale+spread*Math.cos(a);
    const py=origin[1]-(y+z*.12+(floor ? travel : 0))*scale+spread*Math.sin(a)*(floor ? floorDepth : 1);
    const unit=scale*curve(size,t);
    const stretched=height*(mode===1 ? 1.65 : 1);
    const fit=Math.min(unit,s.w*1.6/width,s.h*2.1/stretched);
    const dw=width*fit,dh=stretched*fit;
    if (dw<.6 || dh<.6 || px+dw < -s.w || px-dw>s.w*2 || py+dh < -s.h || py-dh>s.h*2) continue;
    const power=opacity*edge*curve(alpha,t)*ramp(0,.07,t)*(1-ramp(.8,1,t))*(typeStrip ? Math.sqrt(count) : 1);
    const exposure=clamp(.78/Math.sqrt(copies)*Math.min(1,scale*5.5/Math.max(dw,dh))*power*
      (projection?.dome ? .45 : 1));
    if (exposure<.009) continue;
    const frame=Math.floor(t*loops*cols*rows)%(cols*rows || 1);
    ctx.save();
    ctx.translate(px,py);
    // Spin *in* the ground plane, so the projected ellipse never tilts.
    if (decal) ctx.scale(1,floorDepth);
    ctx.rotate(heading-angle+dt*spin+(mode===1 ? a+Math.PI/2 : 0));
    ctx.globalAlpha=exposure;
    ctx.drawImage(atlas,u+frame%cols*stride,v+Math.floor(frame/cols)*step,stride,step,-dw*.5,-dh*.5,dw,dh);
    ctx.restore();
    drawn++;
  }
  return drawn;
}

const lucyFlash="v1a9_luxi/luxi_skill1_01",lucyBolt="v1a9_luxi/luxi_skill1_02";

// Keep one narrow luminous aperture around the whole volley. Its position
// and lifetime follow the flight clips, including the pauses between shots.
function drawAperture(ctx,s,time,scale) {
  const bolts=s.native.layers.filter(l=>l.key===lucyBolt);
  if (!bolts.length) return;
  const first=bolts[0],last=bolts.at(-1);
  const start=first.start-.16,end=last.start+last.dur+.12;
  if (time<=start || time>=end) return;
  const open=ramp(start,first.start,time)*(1-ramp(end-.18,end,time));
  const active=bolts.findLast(l=>time>=l.start) || first;
  const origin=formationProjection(active,s,scale)?.muzzle;
  if (!origin) return;
  const [x,y]=origin;
  const r=Math.min(1.85*scale,s.source.height*.58)*(.78+.22*open);
  ctx.save();
  ctx.translate(x,y);
  for (const [width,opacity] of [[.13,.15],[.037,.82]]) {
    ctx.lineWidth=Math.max(.6,width*r);
    ctx.globalAlpha=opacity*open;
    ctx.strokeStyle="#ffbd5e";
    ctx.beginPath();
    ctx.ellipse(0,0,r*.28,r,-.04,0,Math.PI*2);
    ctx.stroke();
  }
  ctx.restore();
}

function traceBolt(ctx,start,point,scale,age) {
  const dx=start[0]-point[0],dy=start[1]-point[1];
  const length=Math.hypot(dx,dy);
  const heading=Math.atan2(dy,dx);
  if (length<1) return 0;
  ctx.save();
  ctx.translate(...point);
  ctx.rotate(heading);
  const trail=ctx.createLinearGradient(0,0,length,0);
  trail.addColorStop(0,"#ffefbb");
  trail.addColorStop(.78,"#ffae4799");
  trail.addColorStop(1,"#ffa64830");
  ctx.fillStyle=trail;
  const power=ramp(0,.1,age)*(1-ramp(.72,1,age));
  for (const [size,opacity] of [[.28,.13],[.063,.8]]) {
    ctx.globalAlpha=power*opacity;
    ctx.fillRect(0,-size*scale*.5,length,size*scale);
  }
  ctx.restore();
  return heading;
}

// Both status timelines contain only caster tracks. Keep that wind-up, then
// light the affected actors on the same clock as the simulator's status cue.
function statusLight(ctx,x,y,w,h,rgb,opacity) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(w,h);
  const light=ctx.createRadialGradient(0,0,0,0,0,1);
  light.addColorStop(0,"rgba("+rgb+",1)");
  light.addColorStop(.42,"rgba("+rgb+",.46)");
  light.addColorStop(1,"rgba("+rgb+",0)");
  ctx.fillStyle=light;
  ctx.globalAlpha=opacity;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();
}

// The atlas has the translucent shell and sparks. Rebuild the missing
// iridescent colour pass on its front face through both damage callbacks.
function drawSpores(ctx,projection,age) {
  const fade=ramp(.06,.4,age)*(1-ramp(.98,1.34,age));
  if (!fade) return;
  const [x,y]=projection.spores;
  const u=projection.units;
  statusLight(ctx,x,y,u*7.2,u*7.2,"34,187,168",.35*fade);
  const cluster=[[-.7,-1.4,1.9],[2.6,.5,.94],[1.8,2.7,.76],[-.8,2,.57],[-3.3,-.3,.42],[.9,-2.8,.4]];
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(u,u);
  for (const [i,[dx,dy,r]] of cluster.entries()) {
    const phase=age*3.7+i*2.4;
    const radius=r*(1+.09*Math.sin(phase));
    const cx=dx+.29*Math.sin(phase),cy=dy+.25*Math.cos(phase)-age*.32;
    const fill=ctx.createRadialGradient(cx+.19*radius*Math.cos(phase),cy-.11*radius,0,cx,cy,radius);
    fill.addColorStop(0,"#fa4598");
    fill.addColorStop(.4,"#6646cd");
    fill.addColorStop(.69,"#26c8a3");
    fill.addColorStop(.87,"#bfde5a");
    fill.addColorStop(1,"#8bed9000");
    ctx.globalAlpha=fade*(i ? .55 : .78);
    ctx.fillStyle=fill;
    ctx.fillRect(cx-radius,cy-radius,radius*2,radius*2);
  }
  ctx.restore();
}

function drawStatus(ctx,s,behind,mark) {
  const dt=(s.t-s.hit)/s.end*s.native.length;
  const level=ramp(-.47,-.07,dt)*(1-ramp(.22,.86,dt));
  if (!level) return;
  const actors=mark ? s.targets.slice(0,1) : s.targets;
  actors.forEach(({x,feet,height:h},index)=>{
    ctx.save();
    ctx.translate(x,feet);
    if (behind) {
      statusLight(ctx,0,0,h*.55,h*.105,mark?"53,181,238":"65,130,255",level*.54);
      statusLight(ctx,0,-h*.4,h*.54,h*.72,mark?"15,146,192":"75,139,255",level*.26);
    } else if (mark) {
      const y=-h*(.59+.06*dt);
      statusLight(ctx,0,y,h*.18,h*.24,"28,214,168",level*.54);
      statusLight(ctx,0,y,h*.026,h*.088,"163,255,202",level);
      statusLight(ctx,0,y,h*.082,h*.017,"206,255,191",level);
      ctx.globalAlpha=level*.46;
      ctx.strokeStyle="#42c5b7";
      ctx.lineWidth=h*.004;
      ctx.beginPath();
      ctx.ellipse(0,-h*.39,h*.33,h*.125,.24,Math.PI+dt,Math.PI*1.94+dt);
      ctx.stroke();
    } else {
      // Stagger the short columns on either side of each living ally.
      for (let i=0;i<5;i++) {
        const phase=(1+dt*.84+i*.381+index*.294)%1;
        const fade=level*Math.sin(Math.PI*phase);
        const dx=h*(i%2 ? -1 : 1)*(.16+.052*(i%3));
        const y=-h*phase;
        statusLight(ctx,dx,y,h*.081,h*.27,"43,134,255",fade*.71);
        statusLight(ctx,dx,y,h*.019,h*.19,"141,225,255",fade);
        statusLight(ctx,dx,y,h*.009,h*.145,"226,253,255",fade);
      }
    }
    ctx.restore();
  });
}

// 306605 uses a lower pool and a separate overhead field. The original
// cloud cards sit above the first baked view, outside its camera frustum.
// Draw their UVs in screen space, retaining the stage's device pixel ratio.
function prismPass(ctx,s,behind,time) {
  const {w,h,camera,source}=s;
  const z=camera.zoom;
  const x=w/2+(source.x-w/2)*z+camera.x;
  const y=h/2+(source.y-h/2)*z+camera.y;
  const u=Math.min(h,w*.78);
  const rise=s.prismLift;
  const tilt=ramp(7.48,9.38,time);
  const apex=h/2+u*(-.17+.076*tilt);
  const sky=s.native.pack.art?.get(skyKey);
  const tunnel=ramp(.3,1.8,time)*(1-ramp(4.04,4.48,time));
  const pool=ramp(4.1,4.58,time)*(1-rise);
  const upper=rise*(1-ramp(9.86,10.57,time));
  ctx.save();
  ctx.translate(w/2,h/2);
  ctx.scale(1/z,1/z);
  ctx.translate(-w/2-camera.x,-h/2-camera.y);
  if (behind) {
    ctx.globalCompositeOperation="source-over";
    ctx.fillStyle="#0a071a";
    ctx.globalAlpha=.84*tunnel;
    ctx.fillRect(0,0,w,h);
    if (upper) {
      const horizon=h/2+u*(.32+.34*tilt);
      const bg=ctx.createLinearGradient(0,0,0,horizon);
      bg.addColorStop(0,"#22253f");
      bg.addColorStop(.64,"#101324");
      bg.addColorStop(.97,"#080914");
      bg.addColorStop(1,"#836f78");
      ctx.fillStyle=bg;
      ctx.globalAlpha=upper;
      ctx.fillRect(0,0,w,horizon);
      ctx.fillStyle="#ece8df";
      ctx.fillRect(0,horizon,w,h);
      if (sky?.naturalWidth) {
        // The bank nearest the viewer drifts furthest during the upward tilt.
        ctx.globalCompositeOperation="lighter";
        for (const side of [-1,1]) {
          ctx.save();
          ctx.translate(x,apex);
          ctx.scale(side,1);
          for (let i=0;i<3;i++) {
            const width=(.34+.105*i)*w*(1+.26*tilt);
            const dx=(.034+.062*i+.065*tilt)*w;
            const dy=(.035-.14*i+.072*tilt*(i+1)+side*.02*(i+1))*u;
            ctx.globalAlpha=upper*(.98-.18*i);
            const uv=(i+(side>0))%2 ? [510,670,345,139] : [18,671,397,135];
            for (let n=0;n<2;n++) ctx.drawImage(sky,...uv,dx,dy,width,width*.3);
          }
          ctx.restore();
        }
      }
    }
    ctx.globalCompositeOperation="lighter";
    statusLight(ctx,x,y,u*1.05,u*.78,"110,78,203",tunnel*.64);
    if (tunnel) {
      const push=ramp(1.73,3.54,time);
      ctx.save();
      ctx.translate(x,y);
      for (let n=0;n<21;n++) {
        const depth=(n/21+time*.33)%1;
        const radius=u*(.08+.043*push)/(1.023-depth);
        const a=push*(time*.645+n*.18);
        ctx.beginPath();
        for (let j=0;j<3;j++) {
          const turn=a+j*2*Math.PI/3;
          ctx.lineTo(radius*Math.sin(turn),-radius*Math.cos(turn));
        }
        ctx.closePath();
        ctx.globalAlpha=tunnel*push*(1-depth)*.2;
        ctx.strokeStyle=n%3 ? "#c2b3ff":"#fff3bc";
        ctx.lineWidth=n%4 ? u*.002:u*.012;
        ctx.stroke();
      }
      for (let n=0;n<68;n++) {
        const depth=(n*.618+time*.7)%1;
        const r=u*(.06+.85*depth**2);
        const a=n*2.4+time*.19;
        ctx.beginPath();
        ctx.moveTo(r*Math.cos(a),r*Math.sin(a));
        ctx.lineTo(r*1.11*Math.cos(a),r*1.11*Math.sin(a));
        ctx.lineWidth=.003*u;
        ctx.strokeStyle=n%3 ? "#ffe898":"#82fbff";
        ctx.globalAlpha=tunnel*push*Math.sin(depth*Math.PI)*.72;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (pool) {
      const water=y+source.height*z*.46;
      statusLight(ctx,x,water,u*.22,u*.053,"255,232,188",pool*.33);
      for (let i=0;i<3;i++) {
        const p=((time-4)*.77+i/3)%1;
        ctx.strokeStyle="#fff5df";
        ctx.globalAlpha=pool*(1-p);
        ctx.lineWidth=1.4;
        ctx.beginPath();
        ctx.ellipse(x,water,u*(.06+.17*p),u*(.012+.032*p),0,0,Math.PI*2);
        ctx.stroke();
      }
    }
  } else {
    if (pool) statusLight(ctx,x,y,u*.12,u*.14,"255,192,92",pool*.82);
    if (upper) {
      const width=u*(.011+.004*tilt);
      const ray=ctx.createLinearGradient(x-width,0,x+width,0);
      ray.addColorStop(0,"#ffb78400");
      ray.addColorStop(.44,"#fff5d4");
      ray.addColorStop(.56,"#ffffff");
      ray.addColorStop(1,"#ffb78400");
      ctx.globalAlpha=upper;
      ctx.fillStyle=ray;
      ctx.fillRect(x-width,apex,2*width,y-apex);
      // The stacked wireframes in the upper set face down the column.
      // Project each plane separately as the camera pushes into the apex.
      ctx.save();
      ctx.translate(x,apex);
      for (let i=0;i<10;i++) {
        const depth=(i/10+.14*tilt)%1;
        const radius=u*.17/(1.06-depth);
        const angle=time*.33+i*.48;
        ctx.globalAlpha=upper*(.29+.52*tilt)*(1-ramp(.85,1,depth));
        ctx.strokeStyle=i%2 ? "#cec9ff" : "#ffeed7";
        ctx.lineWidth=Math.max(.6,u*.0019);
        ctx.beginPath();
        for (let j=0;j<3;j++) {
          const a=angle+j*Math.PI*2/3;
          const perspective=1/(1+.28*Math.sin(a));
          ctx.lineTo(radius*Math.cos(a)*perspective,
            radius*(Math.sin(a)*.45-.21)*perspective+u*(.12-.14*depth));
        }
        ctx.closePath();
        ctx.stroke();
      }
      // Refracted halo and streaks are strongest on the last upward push
      // (material run, 01:00–01:01), before the cut back to the formation.
      const bloom=upper*ramp(8.22,9.41,time);
      if (bloom) {
        const radius=u*(.3+.31*tilt);
        const rim=ctx.createRadialGradient(0,0,radius*.92,0,0,radius*1.09);
        for (const [offset,color] of [[0,"#6747ff00"],[.29,"#437bfa"],[.42,"#4bffc5"],
            [.57,"#fff6b6"],[.71,"#ff917e"],[1,"#ff916a00"]]) rim.addColorStop(offset,color);
        ctx.globalAlpha=bloom*.72;
        ctx.fillStyle=rim;
        ctx.fillRect(-w,-h,2*w,2*h);
        for (let i=0;i<32;i++) {
          const a=i*2.4+.079*time;
          const r=u*(.25+((i*.618+time*.44)%1)*.91);
          const spread=u*(i%3?.025:.064);
          const shaft=ctx.createLinearGradient(0,0,Math.cos(a)*r,Math.sin(a)*r);
          shaft.addColorStop(0,"#ffdbac");
          shaft.addColorStop(.18,i%2 ? "#cdeaff":"#ffe6bc");
          shaft.addColorStop(1,"#c5d7ff00");
          ctx.beginPath();
          ctx.moveTo(0,0);
          ctx.lineTo(r*Math.cos(a),r*Math.sin(a));
          ctx.lineTo(r*Math.cos(a)+spread*Math.sin(a),r*Math.sin(a)-spread*Math.cos(a));
          ctx.globalAlpha=bloom*(i%4?.27:.68);
          ctx.fillStyle=shaft;
          ctx.fill();
        }
      }
      ctx.restore();
      statusLight(ctx,x,apex,u*.57,u*.54,"248,168,147",upper*(.42+.31*tilt));
      statusLight(ctx,x,apex,u*.15,u*.18,"255,215,192",upper);
      statusLight(ctx,x,apex,u*(.56+.41*tilt),u*.014,"255,246,235",upper);
      statusLight(ctx,x,apex,u*.009,u*.38,"255,246,235",upper);
    }
    // Two very short exposure transitions hide the skeleton swaps.
    const flash=.34*ramp(4.11,4.27,time)*(1-ramp(4.28,4.46,time))+
      ramp(9.54,9.93,time)*(1-ramp(10.24,10.78,time));
    ctx.globalAlpha=flash;
    ctx.fillStyle="#fffdfb";
    ctx.fillRect(0,0,w,h);
  }
  ctx.restore();
  return {y,apex,upper,u,z};
}

// Two canvases flank the opaque Spine render. Large scenic layers are sent
// behind actors. Bursts and projectiles can cross their silhouettes.
export function drawTimeline(ctx,s,behind) {
  if (!s.native || s.reduced || !s.source) return;
  const time=s.t/s.end*s.native.length;
  const scale=s.stageScale;
  const budget=s.w<700 ? 140 : 250;
  let drawn=0;
  ctx.save();
  ctx.globalCompositeOperation="lighter";
  const sky=s.prism && prismPass(ctx,s,behind,time);
  const mark=s.native.name==="aergusi_309701_skill2" && s.kind==="debuff";
  if (mark || s.native.name==="nimengdishi_303901_skill2") drawStatus(ctx,s,behind,mark);
  // Reserve particles for later overlapping layers and each affected unit.
  // An early full-screen glow must not starve the final hit or fourth ally.
  const active=s.native.layers.filter(l=>l.start<=time && time<l.start+l.dur && l.rows.length);
  let remaining=active.length;
  for (const layer of active) {
    const age=time-layer.start;
    if (age<0 || age>=layer.dur || drawn>=budget) continue;
    let edge=1-ramp(layer.dur*.88,layer.dur,age);
    if (mark && s.targets.length && layer.key==="v2a1_aegs/aegs_skill2_01") {
      edge*=1-ramp(.54,.93,age);
    }
    let units=layer.extent ? Math.min(scale,s.h*.57/layer.extent) : scale;
    const projection=formationProjection(layer,s,scale);
    if (projection?.units) units=projection.units;
    else if (layer.type===6) units=Math.min(units,s.source.height*(s.heroId==="3066" ? .32 : .5));
    else if (layer.type===8 && s.targets.length) units=Math.min(units,Math.max(...s.targets.map(p=>p.height))*.48);
    let points=anchors(layer,s,age,scale,projection);
    // 37's final cut lives above its underwater set. The prefab offsets the
    // second field by (-6.16,22.8); the animated rig contains the triangle.
    // Map the upper particles to its center, leaving the lower field intact.
    const theorem=s.theorem && /37(?:_bnr)?_unique_01$/.test(layer.key);
    const upper=theorem && age>=6.8;
    const prism=layer.key.startsWith("v3a7_37/");
    if (theorem) {
      // The root is in a separate diorama, not at the caster's feet.
      units=s.source.height/5.2;
      points=[[s.source.x+6.16*units,s.source.y+2.1*units]];
    }
    // The triangle is in the rig, so its halo must follow the rig's size.
    // Viewport height alone would quadruple the glow on a portrait phone.
    const upperUnit=upper ? sky ? mix(s.source.height/26,sky.u*.009/sky.z,sky.upper) : s.source.height/26 : 0;
    const upperCenter=upper && [s.source.x+6.16*upperUnit,
      s.source.y+(prism?24.3:22.8)*upperUnit-(sky ? (sky.y-sky.apex)*sky.upper/sky.z :
        s.source.height*1.37*ramp(7.25,8.52,time))];
    if (layer.key==="v1a4_6/6_unique_02") {
      // This set is stacked vertically, 275 world units above the battlefield.
      // Reframe the two levels around the cuts in 6_unique_r_3_1.
      const cam=s.camera;
      const rise=ramp(3.7,5.03,time);
      units=Math.min(s.w*.82,s.h)/((38-8*ramp(5,7.3,time))*cam.zoom);
      const x=s.w/2-cam.x/cam.zoom;
      const y=s.h/2-cam.y/cam.zoom;
      points=[[x-7*units,y+(15.7+rise*275)*units]];
      edge*=1+rise*1.8;
      edge*=1-ramp(7.38,7.6,time);
    } else if (layer.key==="v1a4_6/6_unique_03" && s.targets.length) {
      const target=s.targets[0];
      points=[[target.x+6*units,target.feet]];
    }
    if (!behind && layer.key===lucyFlash) drawAperture(ctx,s,time,scale);
    if (!behind && projection?.spores) drawSpores(ctx,projection,age);
    const start=!behind && projection?.muzzle;
    const layerEnd=budget-Math.min(budget*.55,(--remaining)*13);
    let recipients=points.length;
    for (const point of points) {
      const limit=drawn+Math.ceil((layerEnd-drawn)/recipients--);
      const heading=start ? traceBolt(ctx,start,point,units,age/layer.dur) : 0;
      for (let i=0; i<layer.rows.length && drawn<limit; i++) {
        const row=layer.rows[i];
        const back=layer.type===7 && layer.order<=0 ||
          layer.type!==6 && (row[6]>.5 || row[7]>9 || row[15]===2);
        if (behind!==back) continue;
        const high=upper && row[5]>20;
        if (theorem && !high && (Math.abs(row[4]+6.16)>4.5 || row[5]>8)) continue;
        drawn+=paintEmitter(ctx,s,row,high?upperCenter:point,high?upperUnit:units,
          age,high?edge*7:edge,s.seed+1709*i,limit-drawn,projection,heading);
      }
    }
  }
  ctx.restore();
}
