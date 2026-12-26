// One simulation event owns one shot. All positions are in CSS pixels in the
// unprojected stage. Times below are seconds at 1x, independent of display rate.
export const clamp = (n,lo=0,hi=1) => Math.min(hi,Math.max(lo,n));
export const mix = (a,b,t) => a+(b-a)*t;
export function ramp(a,b,t) {
  const f=clamp((t-a)/Math.max(.00001,b-a));
  return f*f*(3-2*f);
}

// Poses measured against the bundled base rigs. Each pair is release/contact
// as a fraction of the clip. Imported milliseconds always take precedence.
const POSES = {
  "3066": {s1:[.44,.61], s2:[.37,.58], extra:[.63,.77], ult:[.47,.68]},
  "3105": {s1:[.32,.56], s2:[.48,.63], ult:[.44,.64]},
  "3053": {s1:[.40,.59], s2:[.42,.72], ult:[.39,.65]},
  "3087": {s1:[.54,.65], s2:[.35,.58], ult:[.43,.68]},
  "3007": {s1:[.22,.43], s2:[.40,.59], ult:[.46,.62]},
  "3079": {s1:[.35,.54], s2:[.41,.63], ult:[.41,.64]},
  enemy_dummy_single: {s1:[.16,.31], s2:[.17,.34], ult:[.23,.4]},
  enemy_dummy_aoe: {s1:[.3,.49], s2:[.18,.32]}
};

export function actionTiming(event, animationSeconds, speed=1, cue={}) {
  const scale=clamp(Number(speed)||1,.75,3);
  const ult=event.skillSlot==="ult", dot=event.kind==="dot";
  const raw=animationSeconds || (ult ? 3.6 : 1.7);
  const fallback=dot ? 820:1000*(ult?clamp(raw,3.55,5.8):clamp(raw,1.15,3.2));
  const at=(key,def,lo,hi)=>clamp(Number.isFinite(cue[key])?cue[key]:def,lo,hi);
  const duration=at("durationMs",fallback,300,30000);
  const pose=POSES[event.actorId]?.[event.skillSlot];
  const [release,contact]=dot?[0,.22]:pose || (ult?[.42,.62]:
    event.side==="enemy"?[.26,.45]:event.isExtra?[.24,.48]:[.32,.54]);
  const impact=at("impactMs",duration*contact,0,duration-80);
  const launch=at("launchMs",impact*release/contact,0,impact);
  const time=ms=>Math.round(ms/scale);
  return {
    totalMs:time(duration), impactMs:time(impact), launchMs:time(launch),
    recoverMs:time(at("recoverMs",duration*(ult ? .76 : .73),impact,duration)),
    voiceMs:time(at("voiceMs",0,0,duration-80)),
    animationSpeed:animationSeconds>0?scale*animationSeconds*1000/duration:scale
  };
}

export function createShot(event, caster, targets, theme, timing, speed, reduced) {
  const dot=event.kind==="dot", enemy=event.side==="enemy", ult=event.skillSlot==="ult";
  const passive=!dot && !event.results?.some(r=>r.damage>0);
  const support=passive && event.kind!=="debuff";
  let kind = event.dmgType === "mental" ? "arcane" : "strike";
  if (dot) kind = "dot";
  else if (support) kind = event.kind === "heal" || event.healTotal > 0 ? "heal" : "buff";
  else if (passive) kind = "debuff";
  const token=[event.actorId,event.skillId,event.skillSlot,event.rank,event.turn,event.targetIdxs].join("|");
  let seed=17;
  for(const c of token) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  const rate=clamp(speed,.75,3);
  const sec=ms=>ms*rate/1000;
  const hit=sec(timing.impactMs), end=sec(timing.totalMs);
  const stop=dot||passive||reduced ? 0:Math.min((end-hit)*.25,ult ? .105 : event.isCrit ? .075 : .048);
  return {
    started:performance.now(), rate, seed, theme, style:theme.style,
    heroId:String(event.actorId), slot:event.skillSlot, rank:event.rank||1, critical:!!event.isCrit,
    support, enemy, ult, dot, kind, reduced, caster, units:targets,
    t:0, launch:sec(timing.launchMs), hit, end, recover:sec(timing.recoverMs),
    freezeAt:hit+Math.min(.035,(end-hit)*.08), stop,
    facing:enemy ? 1:-1, extra:event.isExtra
  };
}

// Hold the entire contact pose, then return the borrowed frames during recovery.
// This never adds an extra damage event or postpones the next card.
export function shotTime(s,now) {
  const time=clamp((now-s.started)*s.rate/1000,0,s.end);
  if (!s.stop || time<=s.freezeAt) return time;
  return mix(s.freezeAt,s.end,clamp((time-s.freezeAt-s.stop)/(s.end-s.freezeAt-s.stop)));
}

function point(u, dx=0, dy=0) {
  const height=u.visualHeight;
  const feet=u.visualY+dy;
  return { x:u.visualX+dx, y:feet-height*.52, feet, height, width:u.visualWidth };
}

// Several solo clips move the character inside its own skeleton, independently
// of the actor's stage origin. Use the median visible attachment pivot so one
// long prop, a full-screen matte or an invisible branch cannot steer the lens.
export function bodyAnchor(spine) {
  const xs=[],ys=[];
  for (const {bone,attachment,color} of spine.skeleton.drawOrder) {
    if (!bone.active || !attachment?.region || color.a*attachment.color.a<.15) continue;
    xs.push(bone.worldX);
    ys.push(bone.worldY);
  }
  if (xs.length<3) return null;
  const i=xs.length>>1;
  return {x:xs.sort((a,b)=>a-b)[i],y:ys.sort((a,b)=>a-b)[i]};
}

// Sample the active right-side rig's local position. Reframe its displacement
// within the live viewport, preserving keyframe cuts and the target margins.
function cameraKey(s) {
  const clips=s.native?.cameras;
  if (!clips?.length || s.reduced) return [0,0,0];
  const t=s.t/s.end*s.native.length;
  const clip=clips.findLast(c=>t>=c.start && t<=c.start+c.dur);
  if (!clip) return [0,0,0];
  const time=t-clip.start;
  const keys=clip.frames;
  for (let i=1;i<keys.length;i++) {
    const a=keys[i-1],b=keys[i];
    if (b[0]<time) continue;
    const f=ramp(a[0],b[0],time);
    return [mix(a[1],b[1],f),mix(a[2],b[2],f),mix(a[3],b[3],f)];
  }
  return keys.at(-1).slice(1);
}

function motionProgress(key,value) {
  const x=clamp(value);
  const shape=key?.toLowerCase().replace(/^ease/,"");
  if (shape==="outcubic") return 1-(1-x)**3;
  if (shape==="outquint") return 1-(1-x)**5;
  if (shape==="outexpo") return x===1 ? 1 : 1-2**(-10*x);
  if (shape==="outsine") return Math.sin(x*Math.PI*.5);
  if (shape==="insine") return 1-Math.cos(x*Math.PI*.5);
  if (shape==="inoutsine") return .5-.5*Math.cos(x*Math.PI);
  return x;
}

// Translate the original stage coordinates into this formation's ground
// plane. The rig already contains the character's own steps, jumps and turns.
// A stationary cast has no additional root motion.
function actorPath(s,u,isCaster) {
  if (s.reduced) return [0,0];
  const unit=s.stageScale;
  // A cut to a different skeleton can share the shot with marked targets.
  // Its authored world position replaces the absent caster's home position.
  if (isCaster && s.mask?.allies===0 && s.mask.opponents && typeof s.replacement?.origin==="string") {
    const [x,y,z=0]=s.replacement.origin.split(",").map(Number);
    if (Math.abs(x)<10 && Math.abs(y)<6 && Math.abs(z)<12) {
      return [s.w*.5+x*unit-u.visualX,s.h*.672-(y+.15*z)*unit-u.visualY];
    }
  }
  if (!s.native?.poses?.length) return [0,0];
  let dx=0,dy=0;
  for (const action of s.native.poses) {
    const {who,start,d,mode,x,y,z,ease}=action;
    if (s.clock<start || isCaster!==(who===1)) continue;
    let tx=0,ty=0;
    if (mode===0 || mode===4) {
      // Absolute art coordinates on the mirrored player side.
      tx=s.w*.5 + (isCaster && mode===0 ? -x : x)*unit-u.visualX;
      ty=s.h*.672-u.visualY-(y+.15*z)*unit;
      if (!isCaster && who===6) tx+=(u.visualX-s.groupX)*.83;
    } else if (mode===2 && s.units.length) {
      const target=s.units[0];
      tx=target.visualX+Math.max(x*unit,.36*(target.visualHeight+u.visualHeight))-u.visualX;
      ty=target.visualY-u.visualY-(y+.15*z)*unit;
    } else if (mode===1) {
      tx=x*unit;
      ty=-(y+.15*z)*unit;
    } else if (mode!==3) continue;
    const p=motionProgress(ease,(s.clock-start)/Math.max(.01,d));
    dx=mix(dx,clamp(tx,s.w*.075-u.visualX,s.w*.925-u.visualX),p);
    dy=mix(dy,clamp(ty,-s.h*.23,s.h*.18),p);
  }
  return [dx,dy];
}

export function blockActors(s,w,h) {
  s.w=w; s.h=h;
  const {caster, facing, t, hit, launch, end, kind, reduced, dot}=s;
  const first=s.units[0];
  const from=caster || first;
  if(!from) return;
  const body=from.visualHeight;
  const film=s.native && s.ult && !reduced;
  const authored=s.clock=s.native ? t/end*s.native.length : t;
  s.mask=s.native?.masks?.findLast(m=>authored>=m.start && authored<m.end);
  if (film && s.native.name==="ndk_312003_unique_1ex" && s.native.video) {
    const cut=s.native.video;
    if ((authored>=1.367 && authored<cut.start+.14) ||
        (authored>=cut.start+cut.duration-.16 && authored<15.95)) {
      s.mask={allies:0,opponents:2};
    }
  }
  if (film && s.native.name==="ndk_312002_unique_1ex" && authored>=3 && authored<4.334) {
    s.mask={allies:0,opponents:2};
  }
  if (film && s.native.preview && s.heroId==="3161" && authored<10.22) {
    s.mask={allies:2,opponents:0};
  }
  // In a separately staged cut the absence of a new visibility key does not
  // release the previous hide. Return to the battlefield at the authored cut,
  // rather than showing the target dummies in the middle of a solo scene.
  if (film && !s.native.video) {
    const solo=(allies=2)=>({allies,opponents:0});
    if (s.heroId==="3123" && s.native.name.endsWith("_unique_pre") &&
        authored>=.8 && authored<11.567 && s.rigs?.some(r=>r.key.endsWith("_z1"))) {
      // The tower rig already carries the garment. Its performer hands
      // off to the street-level replacement after the transition.
      s.mask=authored<9.334 ? solo(0) : {allies:2,opponents:1};
    } else if (s.heroId==="3149" && authored>=1.633 && authored<(s.native.hits?.[0]??9.5)-.167) {
      s.mask=solo(0);
    } else if (s.heroId==="3144" && authored>=1.8 && authored<(s.native.plates?.[0]?.end??0)) {
      s.mask=solo();
    } else if (s.heroId==="3145" && authored>=1.1 && authored<(s.native.hits?.[0]??11)-1.5) {
      s.mask=solo(authored<6.8 ? 2:0);
    }
  }
  s.replacement=s.native?.animations?.findLast(a=>a.secondary &&
    authored>=a.start && authored<a.start+a.dur && from.anims?.includes(a.name));
  s.stageScale=Math.min(w/22,h/11.6);
  s.groupX=s.units.reduce((v,u)=>v+u.visualX,0)/Math.max(1,s.units.length);
  const theorem=s.theorem=film && s.heroId==="3066" && !s.native.video;
  s.prism=theorem && s.native.name==="37_306605_unique";
  // The pullback and the upper field are a single short cut. Keep the
  // stage and both effect canvases on the same authored clock.
  if (s.prism) s.prismLift=ramp(6.74,6.90,authored);
  s.rig=cameraKey(s);
  s.ascent=film && s.heroId==="3079" ? ramp(3.7,5.03,authored)*(1-ramp(7.31,7.57,authored)) : 0;
  const arrival=s.beats?.[0] ?? hit;
  const melee=kind==="strike" && first && !s.native?.layers.some(l=>l.type===6);
  // Retreat from the point of contact along the ground, never through the target.
  const distance=melee?Math.max(0,Math.abs(first.visualX-from.visualX)
    - Math.max(body*.65,first.visualHeight*.49) - (s.enemy?body*.18 : 0)):0;
  const move=melee?distance:Math.min(w*.065,body*(s.ult ? .52 : .25));
  const lunge=ramp(launch*.56,melee?arrival*.96 : Math.max(.01,launch),t);
  const release=1-ramp(hit+(end-hit)*.34,end*.974,t);
  const stride=lunge*release;
  const lean=Math.sin(Math.PI*ramp(0,Math.max(.01,launch*.88),t));
  const air=Math.sin(Math.PI*lunge)*release+Math.sin(Math.PI*release)*lunge;
  // A missing actor pack leaves the available Spine animation in place.
  // Only the practice enemies lack native movement tracks by design.
  const moveScale=reduced||dot||!s.enemy ? 0:1;
  // In 37's second rig, the character flies in from screen right. Keep her
  // clear of the team, then pull back for the group effect when she lands.
  const entrance=theorem ? ramp(2.12,2.82,authored)*(1-ramp(9.72,10.55,authored)) : 0;
  const [rootX,rootY]=actorPath(s,from,true);
  const dx=s.native ? rootX+facing*body*.86*entrance :
    facing*(move*stride-body*.042*lean)*moveScale;
  const dy=s.native ? rootY : ((melee?(first.visualY-from.visualY)*.67*stride:0)
    -body*(melee ? .105 : .035)*air)*moveScale;
  s.source=point(from,dx,dy);
  s.body=s.source;
  if (s.native && from.idleAnchor && !reduced) {
    const anchor=bodyAnchor(from.spine);
    s.hiddenPose=!anchor;
    if (anchor) {
      const x=(anchor.x-from.idleAnchor.x)*from.spine.scale.x;
      const y=(anchor.y-from.idleAnchor.y)*from.spine.scale.y;
      // Follow the second rig through a cut. Don't chase an intentional
      // fly-out during an ordinary attack or react to small idle motions.
      const follow=s.mask?.opponents===0 || s.replacement;
      const drift=(d,limit)=>d*ramp(.04,.19,Math.abs(d)/body)*
        (follow ? 1 : 1-ramp(limit,limit*2,Math.abs(d)));
      s.body=point(from,dx+drift(x,w*.15),dy+drift(y,h*.24));
    }
  }
  s.targets=s.units.map(u=>u===from?s.source:point(u,...actorPath(s,u,false)));
  s.intensity=ramp(0,Math.min(.24,hit*.58),t)*(1-ramp(Math.max(hit,Math.min(s.recover,end*.85)),end,t));
  s.travel=theorem ? ramp(9.77,10.64,authored)
    : s.ascent ? ramp(7.27,7.57,authored) : ramp(launch*.84,arrival,t);
  if (s.native && !theorem && !s.ascent) {
    const [x]=s.rig;
    const pan=ramp(.4,5.5,-x);
    const casting=s.mask?.opponents===0 && (s.mask?.allies===2 || s.replacement);
    const attacking=s.mask?.allies===0 && s.mask?.opponents>0 && !s.replacement;
    s.travel=casting ? 0 : attacking ? 1 : s.native.cameras?.length ?
      Math.max(pan,s.travel*(x>1 ? .18 : .57)) : s.travel;
  }
  const lastBeat=s.beats?.findLast(beat=>beat<=t);
  s.contact=t>=hit ? hit : lastBeat ?? hit;
  const age=t-s.contact;
  const push=ramp(0,.078,age)*(1-ramp(.08,.38,age))*(s.contact===hit ? 1 : .5);
  for(const u of new Set([from,...s.units])) {
    const sp=u.spine;
    if(!sp) continue;
    let x=0,y=0;
    if(u===from) {x=dx;y=dy}
    else {
      const target=s.targets[s.units.indexOf(u)];
      x=target.x-u.visualX;
      y=target.feet-u.visualY;
      if(!s.support && kind!=="debuff" && !dot && !reduced) {
        x+=facing*push*u.visualHeight*(s.ult ? .107 : s.critical ? .076 : .048);
        y-=push*u.visualHeight*(s.ult ? .034 : .014);
      }
    }
    sp.position.set(u.baseX+x,u.baseY+y);
  }
}

// Limit a shared shot to the visible actors, preserving the requested pan
// within that range. Bounds use idle dimensions, never the animated props.
function frameActors(s,cam) {
  const {w,h,mask,body,targets,source,intensity}=s;
  if (!s.native || !intensity || s.ascent || s.theorem || s.native.video) return cam;
  const solo=mask?.opponents===0;
  const actors=solo ? [] : targets.filter(p=>p!==source);
  if (solo || mask?.allies!==0 || s.replacement) actors.push(body);
  // A pan toward the target can otherwise leave half of the fourth ally
  // at the edge. Keep idle teammates in shared shots, never in solo cuts.
  if (s.squad && (!mask || mask.allies===1 || mask.allies===3)) {
    for (const u of s.squad) {
      if (!u.dead && u!==s.caster && !s.units.includes(u)) actors.push(point(u));
    }
    if (solo) for (const p of targets) if (p!==source) actors.push(p);
  }
  if (!actors.length) return cam;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for (const p of actors) {
    const radius=clamp((p.width||p.height*.62)*.6,p.height*.4,p.height*.68);
    left=Math.min(left,p.x-radius);
    right=Math.max(right,p.x+radius);
    top=Math.min(top,p.feet-p.height);
    bottom=Math.max(bottom,p.feet);
  }
  const zoom=Math.min(cam.zoom,w*.906/(right-left),h*.76/(bottom-top));
  const x=cam.x*zoom/cam.zoom, y=cam.y*zoom/cam.zoom;
  const cx=clamp(x,-w*.453-(left-w*.5)*zoom,w*.453-(right-w*.5)*zoom);
  const cy=clamp(y,-h*.416-(top-h*.5)*zoom,h*.344-(bottom-h*.5)*zoom);
  const amount=ramp(0,.65,intensity);
  return {
    zoom:mix(cam.zoom,zoom,amount),
    x:mix(cam.x,solo && actors.length===1 ? clamp(cx,-w*.072-(body.x-w*.5)*zoom,w*.072-(body.x-w*.5)*zoom) : cx,amount),
    y:mix(cam.y,cy,amount)
  };
}

// Compose from the caster's eyeline into the target group, then pull back to
// the home framing. Keeping the camera on the midpoint protects both edges.
export function shotCamera(s) {
  const {source,targets,t,w,h,travel,intensity,enemy,ult,support}=s;
  if(!source||s.dot||s.reduced) return {zoom:1,x:0,y:0};
  const group=targets.length?targets:[source];
  const left=Math.min(...group.map(p=>p.x)),right=Math.max(...group.map(p=>p.x));
  const center=(left+right)*.5;
  const height=Math.max(...group.map(p=>p.height));
  const tallestY=Math.min(...group.map(p=>p.feet-p.height));
  const lowestY=Math.max(...group.map(p=>p.feet));
  const elevated=s.heroId==="3007" && ult;
  const close=clamp(h*(elevated ? .46 : ult ? .61 : .485)/Math.max(1,source.height),1.21,ult ? 2.45 : 1.68);
  const startZoom=enemy?Math.min(1.26,close):close;
  const span=right-left+height*.94;
  const endZoom=clamp(Math.min(w*.80/span,h*.54/height),1.06,enemy ? 1.24 : ult ? 1.76 : s.extra ? 1.58 : 1.42);
  const [pan,tilt,dolly]=s.rig;
  const native=!!s.native;
  const solo=s.mask?.opponents===0 && s.mask?.allies===2;
  const focus=ramp(.3,5.5,Math.abs(pan));
  const castZoom=native ? clamp(mix(ult?1.22:1.045,startZoom,
    Math.max(solo ? .69 : 0,focus*.84)) + clamp(dolly,-3,8)*.07,1.01,ult?2.38:1.52) : startZoom;
  const fullZoom=mix(castZoom,endZoom,travel);
  const age=t-(s.contact??s.hit);
  const vibrate=age>=0 && !support && s.kind!=="debuff" ? Math.exp(-12*age)*(ult ? 11:s.critical ? 7:4)*Math.min(1,w/900)*(t<s.hit ? .62 : 1):0;
  const zoom=1+intensity*(fullZoom-1+vibrate*.005);
  const bias=enemy?-1:1;
  const margin=w<640 ? .055 : targets.length>1 ? .065 : .12;
  const castX=w*(.5+bias*(native ? (solo ? .034 : .115) : margin));
  const aimX=w*(.5-bias*(s.support?-.055 : margin));
  if (native && ult && s.native.name==="ndk_312002_unique_1ex" && s.native.video) {
    if (s.clock>=3 && s.clock<s.native.video.start+.08) {
      const z=Math.min(w*.37/span,Math.min(h,w*.74)*.28/Math.max(1,lowestY-tallestY));
      return {zoom:z,x:(w*.5-center)*z,y:(h*.5-lowestY)*z+h*.15};
    }
    if (s.clock>=s.native.video.start+s.native.video.duration-.28) {
      return {zoom:1,x:vibrate*Math.sin(t*71),y:vibrate*Math.cos(t*93)};
    }
  }
  if (native && ult && s.native.preview && s.heroId==="3161") {
    const k=s.clock, unit=Math.min(h,w*.77);
    const close=ramp(3.79,4.65,k)*(1-ramp(7.08,8.16,k));
    const aim=ramp(9.91,10.91,k);
    const exit=ramp(12.69,13.81,k);
    const z=mix(1,unit*(.266+1.03*close+.08*aim)/Math.max(1,source.height),intensity);
    const cx=mix(source.x,center,aim),cy=mix(source.y,.5*(lowestY+tallestY),aim);
    const dx=unit*(.129-.176*close-.131*aim);
    const dy=unit*(.058+.288*close-.058*aim);
    return {zoom:z,x:(dx-(cx-w*.5)*z)*(1-exit)*intensity,
      y:(dy-(cy-h*.5)*z)*(1-exit)*intensity};
  }
  if (native && ult && s.native.name==="ndk_312003_unique_1ex" && s.native.video) {
    const t=s.clock, cut=s.native.video;
    const unit=Math.min(h,w*.78);
    const enter=ramp(1.18,1.58,t);
    const finish=ramp(cut.start+1,cut.start+cut.duration-.21,t);
    const exit=ramp(15.54,16.44,t);
    // Focus I, turn two. The enemies recede into the vortex, then stand
    // together beneath the disk. Keep the two planes separate from the hand.
    const fit=Math.min(w*.27/span,unit*(.173+.032*finish)/Math.max(1,lowestY-tallestY));
    const z=mix(mix(1,1.29,intensity),fit,enter)*(1-exit)+exit;
    return {zoom:z,
      x:mix((w*.5-s.body.x)*intensity,(.042-.042*finish)*w-(center-w*.5)*z,enter)*(1-exit),
      y:mix((h*.5-s.body.y)*intensity,unit*(.087+.255*finish)-(lowestY-h*.5)*z,enter)*(1-exit)};
  }
  if (native && ult && s.heroId==="3094" && !s.native.video &&
      s.clock>=4.5 && s.clock<9.2 && s.rigs?.length) {
    // Reverse angle. Leave the lower left to the foreground actor, with
    // the opponents receding toward the vanishing point of the street.
    const turn=ramp(5.32,6.68,s.clock);
    const size=Math.min(h,w*.78);
    const z=Math.min(w*.46/span,size*(.245-.09*turn)/Math.max(1,lowestY-tallestY));
    return {
      zoom:z,
      x:w*(.139+.034*turn)-(center-w*.5)*z+vibrate*Math.sin(t*84),
      y:size*(.117-.024*turn)-(lowestY-h*.5)*z+vibrate*Math.cos(t*77)
    };
  }
  if (native && ult && s.heroId==="3149" && s.mask?.opponents===0 && s.replacement) {
    const size=Math.min(h,w*.77);
    const z=clamp(size*.27/source.height,.32,1.65);
    return {zoom:z,x:-(s.body.x-w*.5)*z,y:-(s.body.y-h*.5)*z};
  }
  if (native && ult && !s.native.video && solo && s.intensity) {
    // Measured against the curtain rise, the pullback over the courtyard
    // and the dancers' mirrored leap. Frame the animated body rather than
    // shifting the camera with the large props on the same skeleton.
    const time=s.clock, unit=Math.min(h,w*.76);
    const place=(px,py,height,amount=s.intensity)=>{
      const zoom=mix(1,clamp(height*unit/source.height,.32,2.55),amount);
      return {zoom,x:((px-.5)*w-(s.body.x-w*.5)*zoom)*amount,
        y:((py-.5)*unit-(s.body.y-h*.5)*zoom)*amount};
    };
    if (s.heroId==="3144") {
      const close=ramp(2.37,3.32,time)*(1-ramp(4.52,5.65,time));
      const exit=ramp(7.16,8.24,time);
      return place(.59+.118*close-.06*exit,.48,.225+.36*close+.045*exit);
    }
    if (s.heroId==="3145") {
      const far=ramp(1.44,3.65,time);
      const up=ramp(5.44,6.86,time);
      return place(.501,.515+.11*far+.6*up,.39-.235*far+.03*up);
    }
    if (s.heroId==="3149" && time<=1.633) return place(.5,.49,.24);
  }
  if (s.theorem) {
    if (s.prism) {
      // The dive is already in unique_1. Pull back before the actor enters
      // from above, then tilt past the waterline towards the upper prism.
      const t=s.clock, unit=Math.min(h,w*.78);
      const tunnel=ramp(.95,2.26,t)*(1-ramp(4.05,4.55,t));
      const near=ramp(4.5,6.25,t);
      const lift=s.prismLift;
      const tilt=ramp(7.48,9.38,t);
      const size=unit*(.315+.55*tunnel-.126*ramp(4.08,4.55,t)+.128*near-.208*lift);
      const amount=intensity*(1-travel);
      const z=mix(1,clamp(size/source.height,.28,4.6),amount);
      // Start on the caster's side and settle on the center before the dive.
      const entry=clamp(source.x-w*.5,0,w*.15)*ramp(1,1.7,w/h)*(1-ramp(.22,1,t));
      const x=entry-w*.048*near*(1-lift);
      const y=unit*(.09*ramp(4.12,4.53,t)+.21*lift+.44*tilt);
      return {zoom:z,x:(x-(source.x-w*.5)*z)*amount,y:(y-(source.y-h*.5)*z)*amount};
    }
    // The second rig contains both the triangle and the moving actor. Keep
    // the triangle in frame and reserve headroom for the dive and final ray.
    const cut = ramp(2.08,2.58,s.clock);
    const dive = ramp(4.12,4.83,s.clock)*(1-ramp(5.24,6.18,s.clock));
    const rise = ramp(7.25,8.52,s.clock);
    const amount = intensity*(1-travel);
    const size = Math.min(h*.43,w*.335) * (1-.255*dive-.32*rise);
    const z = mix(1,clamp(size/source.height,.78,2.5),amount);
    return {zoom:z,
      x:(-w*.055*cut-(source.x-w*.5)*z)*amount,
      y:((.125*dive+.145*rise)*Math.min(h,w*.72)-(source.y-h*.5)*z)*amount};
  }
  const castPos=castX-w*.5-(source.x-w*.5)*castZoom;
  const castStrength=native && !solo ? (ult ? .59+.41*focus : .18+.68*focus) : 1;
  const x=mix(castPos*castStrength,aimX-w*.5-(center-w*.5)*endZoom,travel);
  const lift=elevated && s.native ? ramp(2.34,3.1,t)*(1-ramp(5.95,6.35,t)) : 0;
  const castY=(h*.5-source.y)*castZoom+(elevated?h*(.075+.13*lift) : 0);
  const endY=(h*.5-(tallestY+lowestY)*.5)*endZoom+(enemy?h*.045 : 0);
  const y=mix(castY,endY,travel)+s.ascent*h;
  const horizontal=clamp(pan,-7,7)*w*.011;
  const vertical=clamp(tilt,-3,3)*h*.036;
  return frameActors(s,{ zoom, x:(x-horizontal)*intensity+Math.cos(106*age)*vibrate, y:(y+vertical)*intensity+Math.sin(153*age)*vibrate*.63 });
}
