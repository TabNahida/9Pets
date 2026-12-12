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

let cueRequest;
async function loadAtlas(hero) {
  try {
    const path = "effects/" + hero;
    const response = await fetch(resUrl(path+".json"));
    if (!response.ok) return null;
    const pack = await response.json();
    const atlas = new Image();
    atlas.crossOrigin="anonymous";
    atlas.src = resUrl(path+".webp");
    await atlas.decode();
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
  for (const [type,from,dur,key,a,b] of clips) {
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
      if (at < start+dur) animations.push({start:at,name:a,seek:at-start,dur:dur-(at-start),secondary:true});
    } else if (type===3 && hits.at(-1)!==start) {
      hits.push(start);
    } else if (type>=5 && type<=8 && pack.systems[key]) {
      const pos = (type===5 ? b : a)?.split(",").map(Number) || [];
      layers.push({type,start,dur,key,mount:a,order:+b||0,x:pos[0]||0,y:pos[1]||0,rows:pack.systems[key]});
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

function mount(unit,point,name,root) {
  const sp=unit?.spine;
  const bone=name && sp?.skeleton?.findBone(name);
  if (bone) return [sp.x+bone.worldX*sp.scale.x,sp.y+bone.worldY*sp.scale.y];
  return [point.x,root || name==="mountroot" ? point.feet : point.y];
}

// The battle scene uses a stage origin between the teams. Mount, projectile,
// stage and per-target effects are anchored independently of camera movement.
function anchors(layer,s,age,scale) {
  const {source,targets,units,caster}=s;
  if (layer.type===5) {
    const [x,y]=mount(caster,source,layer.mount,!layer.mount);
    return [[x+layer.x*scale,y-layer.y*scale]];
  }
  if (layer.type===8) return targets.map((p,i)=>mount(units[i],p,layer.mount,false));
  if (layer.type===6) {
    const f=clamp(age/layer.dur);
    const [x,y]=mount(caster,source,"special"+layer.mount,false);
    return targets.map((p,i)=>[mix(x,p.x,f),mix(y,p.y,f)-Math.sin(Math.PI*f)*scale*(1+i*.45)]);
  }
  const group=targets.length ? targets : [source];
  const center=group.reduce((sum,p)=>sum+p.x,0)/group.length;
  const feet=group.reduce((sum,p)=>sum+p.feet,0)/group.length;
  if (layer.x<=-3) return [[center+(layer.x+6)*scale,feet-layer.y*scale]];
  return [[mix(source.x,center,.5)+layer.x*scale,mix(source.feet,feet,.5)-layer.y*scale]];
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
    const dw=Math.min(s.w*1.6,width*unit);
    const dh=Math.min(s.h*2.1,height*unit*(mode===1 ? 1.65 : 1));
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
  const scale=clamp(s.source.height/3.45, s.h*.045,s.h*.12);
  const budget=s.w<700 ? 140 : 250;
  let drawn=0;
  ctx.save();
  ctx.globalCompositeOperation="lighter";
  for (const layer of s.native.layers) {
    const age=time-layer.start;
    if (age<0 || age>=layer.dur || drawn>=budget) continue;
    let edge=1-ramp(layer.dur*.88,layer.dur,age);
    let units=scale;
    let points=anchors(layer,s,age,scale);
    // 37's final cut lives above its underwater set. The prefab offsets the
    // second field by (-6.16,22.8); the animated rig contains the triangle.
    // Map the upper particles to its center, leaving the lower field intact.
    const upper=layer.key==="v1a4_37/37_unique_01" && age>=6.8;
    const upperUnit=upper ? s.h/(55*s.camera.zoom) : 0;
    const upperCenter=upper && [s.source.x+6.16*upperUnit,s.source.y+23*upperUnit];
    if (layer.key==="v1a4_6/6_unique_02") {
      // This set is stacked vertically, 275 world units above the battlefield.
      // Reframe the two levels around the cuts in 6_unique_r_3_1.
      const cam=s.camera;
      const rise=ramp(3.7,5.03,time);
      units=Math.min(s.w*1.25,s.h)/((38-8*ramp(5,7.3,time))*cam.zoom);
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
