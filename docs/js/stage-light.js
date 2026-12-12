import { clamp, mix, ramp } from "./battle-direction.js";
import { drawRitualSet } from "./ritual-sets.js";

const tau=Math.PI*2;
const {sin,cos}=Math;

// Soft additive light with an elliptical falloff. No full-canvas blur passes.
function glow(c,x,y,rx,ry,color,alpha) {
  if (alpha<.005 || rx<1 || ry<1) return;
  c.save();
  c.translate(x,y); c.scale(rx,ry);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);
  g.addColorStop(.44,color+"68");
  g.addColorStop(1,color+"00");
  c.globalAlpha*=clamp(alpha);
  c.fillStyle=g;
  c.fillRect(-1,-1,2,2);
  c.restore();
}

function orbit(c,r,phase,color,weight,divisions) {
  c.save();
  c.rotate(phase);
  c.strokeStyle=color;
  c.lineWidth=weight;
  c.beginPath();
  c.arc(0,0,r,0,tau);
  c.stroke();
  c.beginPath();
  for(let i=0;i<divisions;i++) {
    const a=i*tau/divisions, x=cos(a),y=sin(a);
    const short=r*(i%6===0 ? .91 : i%3===0 ? .956 : .978);
    c.moveTo(short*x,short*y);
    c.lineTo(r*x,r*y);
  }
  c.stroke();
  c.restore();
}

function eclipse(c,s,x,y,r) {
  const {theme,t,launch,hit,travel}=s;
  const amount=ramp(0,Math.max(.32,launch*.74),t);
  const gold=theme.secondary;
  c.save();
  c.translate(x,y);
  c.scale(.74+.26*amount,.74+.26*amount);
  const disc=r*(.75+travel*.48);
  glow(c,0,0,disc*2.6,disc*2.3,theme.primary,.55);
  for(let i=0;i<58;i++) {
    const angle=i*tau/58;
    const distance=disc*(1.13+.11*cos(angle*31+t)+.55*travel);
    c.strokeStyle=i%3===0?gold+"44":theme.primary+"57";
    c.lineWidth=i%3===0?2:1;
    c.beginPath(); c.moveTo(disc*cos(angle),disc*sin(angle));
    c.lineTo(distance*cos(angle),distance*sin(angle)); c.stroke();
  }
  const sky=c.createLinearGradient(0,-disc,0,disc);
  sky.addColorStop(0,"#080c17"); sky.addColorStop(.68,"#161c2a");
  sky.addColorStop(1,theme.primary+"77");
  c.fillStyle=sky;
  c.beginPath(); c.arc(0,0,disc,0,tau);
  c.fill(); c.strokeStyle=gold; c.lineWidth=1.25; c.stroke();
  orbit(c,disc*.966,-t*.17,gold+"7d",1,108);
  orbit(c,disc*1.085,t*.24,gold+"8c",1,12);
  // The two axes drift independently in depth.
  for(let i of [-1,1]) {
    c.save(); c.rotate(i*(.49+.16*t)); c.scale(1,.38+.12*cos(t));
    orbit(c,disc*(1.62+.15*travel),t*i*.55,theme.primary+"b0",1.25,48);
    c.fillStyle="#fff6d8";
    const a=t*i*1.15;
    c.beginPath(); c.arc(disc*1.62*cos(a),disc*1.62*sin(a),4,0,tau); c.fill();
    c.restore();
  }
  const a=-.6-Math.PI*.95*ramp(0,hit,t);
  const bx=disc*cos(a),by=disc*sin(a);
  c.globalCompositeOperation="lighter";
  glow(c,bx,by,r*.4,r*.4,gold,.85);
  glow(c,bx,by,r*.9,2.8,"#fff6da",.92);
  glow(c,bx,by,3,r*.27,"#fff6da",.95);
  c.restore();
}

// A separate light plane behind the skeletons keeps the characters legible.
export function drawDepth(c,w,h,s,units,project,zoom) {
  c.clearRect(0,0,w,h);
  const active=s?.source && !s.dot;
  if (active) {
    const {t,theme,intensity:i,ult,travel}=s;
    const p=project(s.source.x,s.source.y);
    const dim=s.reduced ? .13 : ult ? .87 : .25;
    c.fillStyle="rgba(7,9,16,"+dim*i+")";
    c.fillRect(0,0,w,h);
    if(!s.reduced) {
      c.save();
      c.globalAlpha=i;
      const size=clamp(s.source.height*zoom,h*.24,h*.7);
      if(ult) {
        const x=mix(p.x,w*.5,travel);
        const y=mix(p.y-h*.085,h*.39,travel);
        const horizon=h*(.725+(s.ascent||0));
        const g=c.createLinearGradient(0,0,0,h);
        g.addColorStop(0,"#03060e");
        g.addColorStop(.56,"#101726");
        g.addColorStop(.72,s.ascent ? "#151928" : theme.primary+"69");
        g.addColorStop(.727,s.ascent ? "#151928" : "#101421");
        g.addColorStop(1,"#020611");
        c.fillStyle=g; c.fillRect(0,0,w,h);
        if (s.ascent) {
          glow(c,w*.5,h*.5,w*.44,h*.58,theme.primary,.16*s.ascent);
          glow(c,w*.5,h*.5,h*.13,h*.13,theme.secondary,.47*s.ascent);
        }
        c.globalAlpha*=1-(s.ascent||0);
        glow(c,x,horizon,w*.62,h*.25,theme.primary,.5);
        c.fillStyle=theme.secondary+"94"; c.fillRect(0,horizon,w,1);
        c.strokeStyle=theme.primary+"3d";
        c.lineWidth=1;
        c.beginPath();
        for(let j=-21;j<=21;j++) {
          const dx=j*w/11;
          c.moveTo(x+dx*.2,horizon);
          c.lineTo(x+dx,h);
        }
        for(let j=0;j<15;j++) {
          const y=horizon+(h-horizon)*Math.pow((j+t*.83)%15/15,2.5);
          c.moveTo(0,y);c.lineTo(w,y);
        }
        c.stroke();
        if(s.style==="star" && s.heroId!=="3105") eclipse(c,s,x,y,Math.min(w*.32,h*.34));
        else drawRitualSet(c,s,x,y,horizon);
        // Angular luminous curtains stagger across the distant horizon.
        for(let j=0;j<18;j++) {
          const px=w*(.5+.57*sin(j*21.08+t*.083));
          const height=h*(.32+.28*cos(4*j+t*.75));
          glow(c,px,horizon,3+j%6,height,theme.primary,.21);
        }
      }
      if(travel<1) {
        c.globalAlpha=i*(1-travel);
        c.globalCompositeOperation="lighter";
        glow(c,p.x,p.y,size*.61,size*.71,theme.primary,ult ? .38 : .31);
        glow(c,p.x,p.y+size*.41,size*.62,size*.055,theme.primary,.55);
      }
      c.restore();
    }
  }
  // Anchor the feet even on the darker backgrounds.
  for(const u of units) {
    if(!u.spine?.visible||u.dead||u.spine.alpha<.05) continue;
    const p=project(u.visualX+u.spine.x-u.baseX,u.visualY);
    const r=u.visualHeight*zoom;
    glow(c,p.x,p.y,r*.46,r*.069,"#020107",u.spine.alpha*.83);
    if(active && !s.reduced && s.units.includes(u)) {
      const light=s.intensity*s.travel;
      glow(c,p.x,p.y-r*.30,r*.61,r*.79,s.theme.primary,.4*light);
      glow(c,p.x,p.y,r*.54,r*.053,s.theme.secondary,.57*light);
    }
  }
}

export function drawAtmosphere(c,w,h,s,phase,scene) {
  const i=s?.source && !s.reduced?s.intensity:0;
  const n=i && s.ult ? 95:36;
  const rain=scene.rain && !s?.ult;
  c.save();
  for(let j=0;j<n;j++) {
    const z=(j*37%101)/101;
    const v=.016+.046*z;
    const x=(.5+sin(j*91.83)*.48+.024*sin(j+phase*.65))*w;
    const y=(1-((j*7.811+v*phase)%1))*h;
    c.globalAlpha=(.12+.36*i)*(.65+.34*sin(tau*(phase*.31+j*.121)));
    if (rain) {
      c.strokeStyle="#e2eaf3"; c.lineWidth=.45+z*.86;
      c.beginPath(); c.moveTo(x,y); c.lineTo(x+z*3,y+z*24); c.stroke();
    } else {
      c.fillStyle=s?.theme?.secondary||"#ffe8bf";
      const r=.8+z*1.45;
      c.fillRect(x,y,r,r);
      if(i&&j%7===0) {
        c.fillRect(x+r*.45,y-r*2.6,.85,r*6.2);
        c.fillRect(x-r*2.6,y+r*.45,r*6.2,.85);
      }
    }
  }
  c.restore();
  if(!i) return;
  const age=s.t-(s.contact??s.hit);
  const impact=age<0||s.support||s.kind==="debuff"?0:Math.exp(-age*13);
  const color=s.theme.primary;
  if(impact) {
    const alpha=impact*(s.ult ? .22 : .08)*(s.t<s.hit ? .36 : 1);
    c.fillStyle=color;
    c.globalAlpha=alpha;
    c.fillRect(0,0,w,h);
    c.globalAlpha=1;
  }
  const g=c.createRadialGradient(w*.5,h*.48,Math.min(h,w)*.32,w*.5,h*.48,Math.hypot(w,h)*.52);
  g.addColorStop(0,"#05060b00");g.addColorStop(1,"#04040a");
  c.fillStyle=g;c.globalAlpha=.81*i;c.fillRect(0,0,w,h);
  const matte=h*i*(s.ult ? .089 : .044);
  c.fillStyle="#090809";c.globalAlpha=.94;
  c.fillRect(0,0,w,matte); c.fillRect(0,h-matte,w,matte);
  c.globalAlpha=1;
}
