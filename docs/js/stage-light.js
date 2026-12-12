import { clamp } from "./battle-direction.js";
import { drawRitualSet } from "./ritual-sets.js";

// Light, set, then the shadows of actual actors. The foreground emitters
// are composited separately so the figures can occlude their environment.
function glow(c,x,y,rx,ry,color,alpha) {
  if (alpha<.005 || rx<1 || ry<1) return;
  c.save();
  c.translate(x,y); c.scale(rx,ry);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);
  g.addColorStop(.47,color+"71");
  g.addColorStop(1,color+"00");
  c.globalAlpha*=clamp(alpha);
  c.fillStyle=g; c.fillRect(-1,-1,2,2);
  c.restore();
}

export function drawDepth(c,w,h,s,units,project,zoom) {
  c.clearRect(0,0,w,h);
  const active=s?.source && !s.dot;
  if (active) {
    const {intensity,ult,reduced}=s;
    const scenery=s.native?.scene?.findLast(k=>k.start<=s.clock && k.end>s.clock);
    const dim=reduced ? .10 : scenery?.keepMap ? .085 : ult ? .54 : .17;
    c.fillStyle="rgba(6,10,17,"+dim*intensity+")";
    c.fillRect(0,0,w,h);
    drawRitualSet(c,s);
    // Reinforce local illumination from active emitters, never the team
    // element. On a dark set a burst should light the field for a beat.
    const age=s.t-(s.contact??s.hit);
    if (!reduced && age>=0 && age<.38) {
      const amount=Math.exp(-10*age);
      for (const p of s.targets) {
        const pos=project(p.x,p.y),size=p.height*zoom;
        glow(c,pos.x,pos.y,size*.85,size*.63,"#fff5df",amount*.53);
      }
    }
  }
  for (const u of units) {
    if(!u.spine?.visible || u.dead || u.spine.alpha<.05) continue;
    const casting=active && s.caster===u;
    if (casting && s.hiddenPose) continue;
    const p=project(casting?s.body.x:u.visualX+u.spine.x-u.baseX,u.visualY+u.spine.y-u.baseY);
    const r=u.visualHeight*zoom;
    const alpha=active && s.ult && s.caster===u ? .42 : .8;
    glow(c,p.x,p.y,r*.46,r*.069,"#07060a",u.spine.alpha*alpha);
  }
}

export function drawAtmosphere(c,w,h,s,phase,scene) {
  const amount=s?.source && !s.reduced ? s.intensity : 0;
  c.save();
  if (scene?.rain && !s?.ult) {
    c.strokeStyle="#e2eaf3";
    for (let j=0;j<35;j++) {
      const z=(j*37%101)/101;
      const x=(.5+Math.sin(j*91.83)*.48+.024*Math.sin(j+phase*.65))*w;
      const y=(1-((j*7.811+(.016+.046*z)*phase)%1))*h;
      c.globalAlpha=.12+.07*Math.sin(j+phase);
      c.lineWidth=.45+z*.86;
      c.beginPath(); c.moveTo(x,y); c.lineTo(x+z*3,y+z*24); c.stroke();
    }
  }
  if (amount) {
    const age=s.t-(s.contact??s.hit);
    if (age>=0 && age<.15 && !s.support && s.kind!=="debuff") {
      c.fillStyle="#fff5de";
      c.globalAlpha=Math.exp(-19*age)*(s.ult ? .14 : .062)*(s.t<s.hit ? .39 : 1);
      c.fillRect(0,0,w,h);
    }
    const g=c.createRadialGradient(w*.5,h*.5,Math.min(h,w)*.35,w*.5,h*.5,Math.hypot(w,h)*.53);
    g.addColorStop(0,"#05060b00"); g.addColorStop(1,"#04040a");
    c.fillStyle=g;
    c.globalAlpha=(s.ult ? .58 : .32)*amount;
    c.fillRect(0,0,w,h);
  }
  c.restore();
}
