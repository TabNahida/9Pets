// Unity Timeline tracks exported by tools/build_battle_effects.py.
// Times are authored seconds, including the leading conditional tracks.
// We keep one atlas per party member. A scene change drops unused images.
import { resUrl } from "./reslib.js";
import { clamp, mix, ramp } from "./battle-direction.js";
import { loadStageTables, primeSet, staging } from "./ritual-sets.js";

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

export async function loadEffects(hero,skinId) {
  hero=effectActor(hero);
  if (!/^3\d{3}$/.test(hero)) return null;
  cueRequest ??= fetch(resUrl("video/cues.json"))
    .then(r=>r.ok?r.json():null).catch(()=>null);
  const [pack,cues,tables]=await Promise.all([loadAtlas(hero),cueRequest,loadStageTables()]);
  if (pack) {
    Object.assign(pack,tables,{cues,art:new Map()});
    const available=Object.keys(pack.timelines);
    const skin=available.some(key=>key.includes("_"+skinId+"_")) ? skinId : hero+"01";
    for (const key of available) if (key.includes("_"+skin+"_")) primeSet(pack,key);
    return pack;
  }
  const timelines=cues?.actors?.[hero];
  return timelines ? {timelines,cues,systems:{}} : null;
}

function timelineName(pack, event) {
  const skin = String(event.skinId || event.actorId+"01");
  const original = (event.timeline || "").toLowerCase().replace(/\.playable$/,"");
  const variant = original.replace(/_3\d{5}(?:\d\d)?_/,"_"+skin+"_");
  const suffix = {s1:"skill1",s2:"skill2",ult:"unique",extra:String(event.actorId)==="3066"?"skill1_1":null}[event.skillSlot];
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
  const name = timelineName(pack,event);
  if (!name) return null;
  let [duration,clips] = pack.timelines[name];
  // The simulator resolves charged ultimates in one event. Keep both the
  // channel and its release on that same clock (one damage callback).
  const next=/^(?:tsnn|alaifu)_\d+_unique$/.test(name) ? name+"_1" :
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
  const sounds = new Map(), hits = [], layers = [], animations = [], cameras=[];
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
    } else if (type===11 && key.includes(event.actorId) && a) {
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
        extent:(type===5 || type===7) ? overheadExtent(rows) : 0});
    }
  }
  if (damage?.length) {
    hits.length=0;
    for (const [at] of damage) hits.push(at-offset);
  }
  const ult = event.skillSlot==="ult";
  const impact = hits.at(-1) ?? length*(ult ? .76 : .58);
  const first = hits[0] ?? impact;
  const flight = layers.find(l=>l.type===6);
  const launch = Math.min(flight?.start ?? first*(ult ? .69 : .56), first);
  const cue = {durationMs:length*1000,impactMs:impact*1000,launchMs:launch*1000,
    recoverMs:(impact+(length-impact)*.42)*1000,animation:animations[0]?.name};
  return {name,length,cue,pack,sounds,hits,layers,animations,cameras,video,damage,
    ...staging(pack,name,offset,next,split)};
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
    fetch(url,{signal:controller.signal}).then(r=>{
      if (!r.ok) throw Error(r.status);
      return r.blob();
    }).then(blob=>{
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

export function anchors(layer,s,age,scale) {
  const {source,targets,units,caster}=s;
  const {mount:name,origin,flight}=layer;
  if (layer.type===5) return [offset(mount(caster,source,name,!name),origin,scale)];
  if (layer.type===8) return targets.map((p,i)=>offset(mount(units[i],p,name,false),origin,scale));
  if (layer.type===7) return [field(s,origin,scale)];
  const t=clamp(age/layer.dur);
  if (!flight) {
    const bone=/^\d+$/.test(name) ? "special"+name : name;
    const [x,y]=mount(caster,source,bone,false);
    return targets.map(p=>[mix(x,p.x,t),mix(y,p.y,t)]);
  }
  const f=flightTime(flight.ease,t),lift=flightLift(flight,t)*scale;
  const [x,y]=offset([source.x,source.feet],origin,scale);
  const at=([tx,ty])=>[mix(x,tx,f),mix(y,ty,f)-lift];
  // A field-directed shot travels once. A targeted shot ends at the
  // indicated mount, with the authored offset measured in world units.
  if (name==="1" || name==="4") return [at(field(s,flight.dest,scale))];
  const target=name==="2" ? "mountbody" : name.startsWith("mount") ? name : "mountroot";
  return targets.map((p,i)=>at(offset(mount(units[i],p,target,false),flight.dest,scale)));
}

function paintEmitter(ctx,s,row,origin,scale,time,edge,seed,limit) {
  const [id,opacity,delay,life,x,y,z,width,height,angle,spin,speed,radius,count,cycle,mode,size,alpha,sheet]=row;
  const age=time-delay;
  if (age<0 || !life || (!cycle && age>life)) return 0;
  const {sprites,atlas}=s.native.pack;
  const [u,v,w,h]=sprites[id];
  const [cols=1,rows=1,loops=1]=sheet;
  const stride=w/(cols||1), step=h/(rows||1);
  let drawn=0;
  for(let i=0; i<count && drawn<limit; i++) {
    // Use stable per-emitter seeds so scrubbing/pausing cannot reshuffle particles.
    const hash=Math.imul(seed + 7151*i,0x9e3779b1)>>>0;
    const a=(hash/4294967296)*Math.PI*2;
    const start=cycle && count>1 ? i/count*Math.min(life,cycle) : 0;
    const dt=cycle ? (age-start)%Math.max(cycle,life) : age;
    if(dt<0 || dt>life) continue;
    const t=dt/life;
    const spread=(radius*((hash&1023)/1023)+speed*dt*(1-.33*t))*scale;
    const px=origin[0]+x*scale+spread*Math.cos(a);
    const py=origin[1]-(y+z*.12)*scale+spread*Math.sin(a);
    const unit=scale*curve(size,t);
    const stretched=height*(mode===1 ? 1.65 : 1);
    const fit=Math.min(unit,s.w*1.6/width,s.h*2.1/stretched);
    const dw=width*fit,dh=stretched*fit;
    if (dw<.6 || dh<.6 || px+dw < -s.w || px-dw>s.w*2 || py+dh < -s.h || py-dh>s.h*2) continue;
    const power=opacity*edge*curve(alpha,t)*ramp(0,.07,t)*(1-ramp(.8,1,t));
    const exposure=clamp(.78/Math.sqrt(count)*Math.min(1,scale*5.5/Math.max(dw,dh))*power);
    if (exposure<.009) continue;
    const frame=Math.floor(t*loops*cols*rows)%(cols*rows || 1);
    ctx.save();
    ctx.translate(px,py);
    ctx.rotate(-angle+dt*spin+(mode===1 ? a+Math.PI/2 : 0));
    ctx.globalAlpha=exposure;
    ctx.drawImage(atlas,u+frame%cols*stride,v+Math.floor(frame/cols)*step,stride,step,-dw*.5,-dh*.5,dw,dh);
    ctx.restore();
    drawn++;
  }
  return drawn;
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
  for (const layer of s.native.layers) {
    const age=time-layer.start;
    if (age<0 || age>=layer.dur || drawn>=budget) continue;
    let edge=1-ramp(layer.dur*.88,layer.dur,age);
    let units=layer.extent ? Math.min(scale,s.h*.57/layer.extent) : scale;
    let points=anchors(layer,s,age,scale);
    // 37's final cut lives above its underwater set. The prefab offsets the
    // second field by (-6.16,22.8); the animated rig contains the triangle.
    // Map the upper particles to its center, leaving the lower field intact.
    const upper=layer.key==="v1a4_37/37_unique_01" && age>=6.8;
    // The triangle is in the rig, so its halo must follow the rig's size.
    // Viewport height alone would quadruple the glow on a portrait phone.
    const upperUnit=upper ? s.source.height/26 : 0;
    const upperCenter=upper && [s.source.x+6.16*upperUnit,s.source.y+23*upperUnit];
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
    for (const point of points) {
      for (let i=0; i<layer.rows.length && drawn<budget; i++) {
        const row=layer.rows[i];
        const back=layer.type===7 && layer.order<=0 ||
          layer.type!==6 && (row[6]>.5 || row[7]>9 || row[15]===2);
        if (behind!==back) continue;
        const high=upper && row[5]>20;
        drawn+=paintEmitter(ctx,s,row,high?upperCenter:point,high?upperUnit:units,
          age,high?edge*7:edge,s.seed+1709*i,budget-drawn);
      }
    }
  }
  ctx.restore();
}
