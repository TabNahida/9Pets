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
  return { x:u.visualX+dx, y:feet-height*.52, feet, height };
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

export function blockActors(s,w,h) {
  s.w=w; s.h=h;
  const {caster, facing, t, hit, launch, end, kind, reduced, dot}=s;
  const first=s.units[0];
  const from=caster || first;
  if(!from) return;
  const body=from.visualHeight;
  const film=s.native && s.ult && !reduced;
  const authored=film ? t/end*s.native.length : 0;
  const theorem=film && s.heroId==="3066";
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
  const moveScale=reduced||dot ? 0:1;
  // In 37's second rig, the character flies in from screen right. Keep her
  // clear of the team, then pull back for the group effect when she lands.
  const entrance=theorem ? ramp(4.38,5.57,authored)*(1-ramp(8.72,9.72,authored)) : 0;
  const dx=facing*(move*stride-body*.042*lean+body*.86*entrance)*moveScale;
  const dy=((melee?(first.visualY-from.visualY)*.67*stride:0)
    -body*(melee ? .105 : .035)*air-body*(s.ult&&!melee ? .105 : 0)*stride)*moveScale;
  s.source=point(from,dx,dy);
  s.targets=s.units.map(u=>u===from?s.source:point(u));
  s.intensity=ramp(0,Math.min(.24,hit*.58),t)*(1-ramp(Math.max(hit,Math.min(s.recover,end*.85)),end,t));
  s.travel=theorem ? ramp(8.74,9.75,authored)
    : s.ascent ? ramp(7.27,7.57,authored) : ramp(launch*.84,arrival,t);
  const lastBeat=s.beats?.findLast(beat=>beat<=t);
  s.contact=t>=hit ? hit : lastBeat ?? hit;
  const age=t-s.contact;
  const push=ramp(0,.078,age)*(1-ramp(.08,.38,age))*(s.contact===hit ? 1 : .5);
  for(const u of new Set([from,...s.units])) {
    const sp=u.spine;
    if(!sp) continue;
    let x=0,y=0;
    if(u===from) {x=dx;y=dy}
    else if(!s.support && kind!=="debuff" && !dot && !reduced) {
      x=facing*push*u.visualHeight*(s.ult ? .21 : s.critical ? .144 : .093);
      y=-push*u.visualHeight*(s.ult ? .064 : .028);
    }
    sp.position.set(u.baseX+x,u.baseY+y);
  }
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
  const drift=s.native && ult ? Math.sin(Math.PI*ramp(0,s.launch,t)) : 0;
  const castZoom=startZoom+drift*.25;
  const fullZoom=mix(castZoom,endZoom,travel);
  const age=t-(s.contact??s.hit);
  const vibrate=age>=0 && !support && s.kind!=="debuff" ? Math.exp(-12*age)*(ult ? 11:s.critical ? 7:4)*Math.min(1,w/900)*(t<s.hit ? .62 : 1):0;
  const [pan,tilt,dolly]=s.rig;
  const zoom=1+intensity*(fullZoom-1+vibrate*.005+clamp(dolly,-6,6)*.014);
  const bias=enemy?-1:1;
  const margin=w<640 ? .055 : targets.length>1 ? .065 : .12;
  const castX=w*(.5+bias*(ult ? .15 : margin));
  const aimX=w*(.5-bias*(s.support?-.055 : margin));
  const offset=ult && s.native && s.heroId==="3066" ? source.height*.83*ramp(.39,.48,t/s.end) : 0;
  const x=mix(castX-w*(.5+drift*.13)-(source.x+offset-w*.5)*castZoom,aimX-w*.5-(center-w*.5)*endZoom,travel);
  const lift=elevated && s.native ? ramp(2.34,3.1,t)*(1-ramp(5.95,6.35,t)) : 0;
  const castY=(h*.5-source.y)*castZoom+(elevated?h*(.075+.17*lift) : 0)+drift*h*.032;
  const endY=(h*.5-(tallestY+lowestY)*.5)*endZoom+(enemy?h*.045 : 0);
  const y=mix(castY,endY,travel)+s.ascent*h;
  const horizontal=clamp(pan,-6,6)*w*.009;
  const vertical=clamp(tilt,-3,3)*h*.017;
  return { zoom, x:(x-horizontal)*intensity+Math.cos(106*age)*vibrate, y:(y+vertical)*intensity+Math.sin(153*age)*vibrate*.63 };
}
