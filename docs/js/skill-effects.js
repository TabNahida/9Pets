import {anchors} from "./native-effects.js";
import {ramp,mix} from "./battle-direction.js";
// Timeline materials and animated rigs carry the action. Only compensate for
// unsupported optical geometry and give non-animated status events a brief light.
const TAU=Math.PI*2;
const {sin,cos,min,max}=Math;
const ivory="#fff6d9";
const clamp=x=>min(1,max(0,x));
const progress=(x,a,b)=>b<=a ? +(x>=b) : clamp((x-a)/(b-a));
const smooth=x=>x*x*(3-2*x);

function light(c, x, y, w, h, color, alpha) {
  if (alpha < .004 || w <= 0 || h <= 0) return;
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(.24, color + "80");
  g.addColorStop(.64, color + "1e");
  g.addColorStop(1, color + "00");
  c.fillStyle = g;
  c.globalAlpha *= clamp(alpha);
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function star(c, x, y, w, h, color) {
  c.beginPath();
  c.moveTo(x - w, y);
  c.quadraticCurveTo(x, y, x, y - h);
  c.quadraticCurveTo(x, y, x + w, y);
  c.quadraticCurveTo(x, y, x, y + h);
  c.quadraticCurveTo(x, y, x - w, y);
  c.fillStyle = color;
  c.fill();
}

// APPLe's light volume is a mesh in the stage prefab. Rebuild the facets in
// camera space between its launch, first refraction and final contact.
function refraction(c,shot,targets) {
  const {t,hit,w}=shot;
  const h=min(shot.h,shot.stageScale*12.4);
  const contact=shot.beats?.[0]??hit*.82;
  const reveal=smooth(progress(t,contact*.45,contact*.83));
  const collapse=smooth(progress(t,hit-.46,hit+.08));
  if (reveal<=0 || collapse>=1) return;
  const x=targets.reduce((v,p)=>v+p.x,0)/targets.length;
  const y=targets.reduce((v,p)=>v+p.y,0)/targets.length;
  const radius=min(w*.19,h*.23)*reveal*(1-.88*collapse);
  const shift=h*(.235-.22*collapse);
  const top=y-shift;
  const point=y+h*.065+collapse*h*.07;
  const angle=.52*t+collapse*.9;
  c.save();
  c.globalAlpha*=reveal;
  const verts=[];
  for(let i=0;i<4;i++) {
    const theta=angle+i*TAU/4;
    verts.push([x+radius*cos(theta),top+radius*.21*sin(theta)]);
  }
  light(c,x,top,radius*1.4,radius*.38,"#e7fcff",.8);
  for(let i=0;i<4;i++) {
    const a=verts[i],b=verts[(i+1)%4];
    const g=c.createLinearGradient(a[0],a[1],x,point);
    g.addColorStop(0,["#9eeaff72","#fffdee96","#ffc6ee5c","#c5eeff99"][i]);
    g.addColorStop(.75,"#f5ffff42");
    g.addColorStop(1,"#ffffff");
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(x,point); c.closePath();
    c.fillStyle=g; c.fill();
    c.strokeStyle="#f6fbff";
    c.lineWidth=max(1,radius*.014); c.stroke();
    star(c,...a,radius*.1,radius*.18,ivory);
  }
  const burst=smooth(progress(t,contact-.08,contact+.13));
  light(c,x,point,radius*.89,radius*.12,ivory,.86);
  if (burst>0) {
    for(const p of targets) {
      const beam=c.createLinearGradient(x,point,p.x,p.feet);
      beam.addColorStop(0,"#ffffff");beam.addColorStop(1,"#9cf4ff22");
      c.beginPath();c.moveTo(x,point);c.lineTo(p.x-.32*radius,p.feet);
      c.lineTo(p.x+.32*radius,p.feet);c.closePath();
      c.globalAlpha=burst*.8; c.fillStyle=beam;c.fill();
    }
  }
  c.restore();
}

// Reconstruct the refractive surfaces that are absent from the particle atlas.
// Work in stage coordinates so the prism and the animated rig share a camera.
function theorem(c,s) {
  const {x,y,height:h}=s.source;
  const t=s.clock;
  const gate=(a,b)=>smooth(progress(t,a,b));
  const opacity=gate(.28,.94)*(1-gate(10.03,10.57));
  if (!opacity) return;
  const charge=gate(1.5,2.32)*(1-gate(4.35,5.15));
  const rise=gate(7.25,8.52);
  const flash=gate(9.29,9.85)*(1-gate(9.93,10.46));
  const violet=s.native.name.includes("306605");
  const hue=violet?"#bca0ff":"#6ddaff";
  c.save();
  c.translate(x,y);
  c.scale(h,h);
  c.globalAlpha=opacity;
  const triangle=(r,rotation,alpha,stroke,width)=>{
    c.save();
    c.globalAlpha*=alpha;
    c.rotate(rotation);
    c.beginPath();
    for(let n=0;n<3;n++) {
      const a=n*TAU/3;
      c.lineTo(sin(a)*r,cos(a)*r);
    }
    c.closePath();
    c.strokeStyle=stroke;
    c.lineWidth=width;
    c.stroke();
    c.restore();
  };
  const size=.54+.25*charge+.26*(1-gate(1.99,2.26));
  const spin=Math.PI*(1-gate(1.92,4.75));
  const reveal=1-gate(4.6,5.24);
  light(c,0,0,1.14,1.14,hue,.44+charge*.48);
  for(let n=0;n<5;n++) {
    triangle(size*(1+n*.13),spin+n*.22*charge,reveal*(n===0?.93:.56/n),n%2?hue:ivory,n===0?.014:.004);
  }
  const facet=gate(5.72,6.82);
  for(let n=0;n<3;n++) triangle(.42-n*.096,0,facet*(.88-.16*n),n===0?ivory:hue,.009);
  for(let n=0;n<26;n++) {
    const p=(n*.618+t*.24)%1,a=n*2.4+t*.41,r=.33+p*(.82+charge);
    star(c,cos(a)*r,sin(a)*r,.006,.024*(1-p),n%3?hue:ivory);
  }
  light(c,0,0,.42,.42,ivory,charge+facet*.85);
  if(rise>0) {
    const top=-1.37*rise;
    light(c,0,top/2,.12,.97*rise,ivory,.98*rise);
    c.fillStyle=ivory;
    c.fillRect(-.009,top,.018,-top);
    c.translate(0,top);
    c.scale(1,.48+.52*flash);
    for(let i=1;i<=9;i++) triangle((.13*i+.035*t)*rise,.16*i+t*.36,.7*rise,i%2?hue:ivory,.005);
    light(c,0,0,1.1+flash*4,.94+flash*4,ivory,rise);
    star(c,0,0,1.6*rise,.14,ivory);
    star(c,0,0,.07,1.08*rise,ivory);
    if (flash) light(c,0,0,8,8,ivory,flash);
  }
  c.restore();
}

function formula(c,s) {
  const h=s.source.height;
  const t=s.clock;
  for(const layer of s.native.layers) {
    const u=(t-layer.start)/layer.dur;
    if(layer.type!==6 || u<0 || u>1) continue;
    for (const p of anchors(layer,s,t-layer.start,s.stageScale)) {
      c.save();
      c.translate(...p);
      c.rotate((u-.55)*2.8);
      c.globalAlpha*=sin(Math.PI*u);
      const r=h*(s.slot==="s1"?.13:.23);
      light(c,0,0,r*2.5,r*2.5,"#95bbff",.88);
      c.strokeStyle=ivory;
      c.lineWidth=max(1,h*.012);
      c.beginPath();
      c.moveTo(-r,0);c.lineTo(.5*r,-.866*r);c.lineTo(.5*r,.866*r);
      c.closePath();c.stroke();
      star(c,0,0,r*.46,r*.46,ivory);
      c.restore();
    }
  }
  if (!s.targets.length || s.slot==="s1") return;
  const echo=s.slot==="extra";
  const x=s.targets.reduce((a,p)=>a+p.x,0)/s.targets.length;
  const y=s.targets.reduce((a,p)=>a+p.feet,0)/s.targets.length;
  const r=Math.max(h*.47,...s.targets.map(p=>Math.abs(p.x-x)+p.height*.37));
  const begin=echo?.27:.84;
  const opacity=ramp(begin,begin+.31,t)*(1-ramp(s.hit+.09,s.hit+.48,t));
  if (!opacity) return;
  c.save();
  c.translate(x,y);
  c.scale(r,r);
  c.globalAlpha=opacity;
  if (echo) {
    // The five additional strikes are announced by a suspended triangular
    // lattice. Its lower points are tied to the recipients, not the caster.
    const turn=.3*t;
    for(let n=0;n<5;n++) {
      c.beginPath();
      for(let i=0;i<=3;i++) {
        const a=turn+(i%3)*TAU/3+.33*n;
        c.lineTo(.94*sin(a),-1.67+.58*cos(a)-.14*n);
      }
      c.lineWidth=.009;
      c.strokeStyle=n%2?"#ffcdbb88":"#ebd7ffb0";
      c.stroke();
    }
    light(c,0,-2,.64,.62,"#bd84f3",.47);
  } else {
    c.scale(1,.22);
    for(let n=0;n<4;n++) {
      c.beginPath();
      c.arc(0,0,.63+n*.115,t*4+n,t*4+n+4.8);
      c.lineWidth=.012+.005*n;
      c.strokeStyle=n%2?"#ffe2ac":"#afa2ff";
      c.stroke();
    }
    light(c,0,0,1.25,1.25,"#b58af5",.42);
  }
  c.restore();
}

// Shader-only strokes, written in projected coordinates. The stage and
// duration are still controlled by the Timeline, including pause and seek.
function optics(c,s) {
  const {clock:t,w,h,camera:cam,heroId:id}=s;
  const size=min(h,w*.76);
  const project=p=>[w/2+(p.x-w/2)*cam.zoom+cam.x,h/2+(p.y-h/2)*cam.zoom+cam.y];
  const gate=(a,b,d,e)=>ramp(a,b,t)*(1-ramp(d,e,t));
  const victims=s.targets.map(project);
  const [cx,cy]=project(s.body);
  const [tx,ty]=victims.length ? [0,1].map(i=>victims.reduce((sum,p)=>sum+p[i],0)/victims.length) : [w*.32,h*.5];
  c.save();
  c.translate(w/2,h/2);
  c.scale(1/cam.zoom,1/cam.zoom);
  c.translate(-w/2-cam.x,-h/2-cam.y);
  const ray=(x,y,u,v,width,hue,alpha)=>{
    if (alpha<.005) return;
    c.save();
    c.translate(x,y);
    c.rotate(Math.atan2(v-y,u-x));
    const len=Math.hypot(u-x,v-y);
    const g=c.createLinearGradient(0,-width,0,width);
    g.addColorStop(0,hue+"00");g.addColorStop(.38,hue+"94");
    g.addColorStop(.5,ivory);g.addColorStop(.62,hue+"bd");g.addColorStop(1,hue+"00");
    c.fillStyle=g;
    c.globalAlpha=alpha;
    c.beginPath();
    c.moveTo(0,-width);c.lineTo(len,0);c.lineTo(0,width);c.closePath();c.fill();
    c.restore();
  };
  const sparkBurst=(x,y,power,r,color)=>{
    if (power<=0) return;
    light(c,x,y,r,r,color,power*.94);
    for(let i=0;i<33;i++) {
      const a=2.39996*i+sin(t*.5)*.09;
      const d=r*(.3+(i*13%31)*.065);
      ray(x,y,x+d*cos(a),y+d*sin(a),r*(.014+.007*(i%6)),color,power*(.33+.15*(i%5)));
    }
  };
  if (id==="3094") {
    const ride=gate(1.4,2.2,3.07,3.62);
    if (ride) {
      const rise=ramp(3.11,4.13,t);
      const y=cy+(.146-.29*rise)*size;
      for(let i=0;i<7;i++) {
        const dy=size*(.09*sin(i*6.71+t*2.6)+rise*.36);
        ray(cx+size*.14,y+dy*.12,w*1.08,y+dy,(.007+.044/(i+1))*size,"#ff3016",ride*.31);
      }
      light(c,cx,y,size*.41,size*.105,"#ff2713",ride);
    }
    const swing=gate(4.66,5.08,7.86,9.29);
    if (swing) {
      const hit=gate(6.32,7.22,7.97,9.1);
      const x=tx,y=ty+size*.063;
      const heat=c.createLinearGradient(0,0,0,h);
      heat.addColorStop(0,"#ff3a2318");heat.addColorStop(.68,"#ff382419");heat.addColorStop(1,"#ff211649");
      c.globalAlpha=swing;c.fillStyle=heat;c.fillRect(0,0,w,h);
      c.globalAlpha=1;
      ray(w*.22,0,x,y,size*.018,"#ff3016",swing);
      ray(x,y,w*1.03,y+size*.26,size*.045,"#ff6a34",swing);
      for (let i=0;i<8;i++) {
        const k=(t*.93+.618*i)%1;
        const px=w*(1.17-.19*(i%5)), py=h*(i%3===1?.85:-.18);
        ray(px,py,x+size*.21*cos(i*13),y,size*(.04+.12*k),
          i%3 ? "#ff3015":"#b391ff",hit*Math.sin(k*Math.PI)*.87);
      }
      for(let i=0;i<57;i++) {
        const k=(t*(1.16+.067*(i%8))+i*.618)%1;
        const a=3.23+(i*2.4)%2.91;
        const r=size*(.04+.63*k),dx=cos(a),dy=sin(a)+.43*k;
        const px=x+r*dx,py=y+r*dy;
        if (i%3) ray(px,py,px-.075*size*dx,py-.075*size*dy,size*.006,"#ff863c",hit*(1-k));
        else {
          c.save();
          c.globalCompositeOperation="source-over";c.globalAlpha=hit*(1-k);
          c.translate(px,py);c.rotate(i+7*k);c.fillStyle="#190e13";
          c.fillRect(0,0,r*.042,r*.083);c.restore();
        }
      }
      light(c,x,y,size*.62,size*.29,"#ff321a",swing*.6);
      light(c,x,y,size*.21,size*.31,"#ffa849",hit);
      light(c,x,y,size*.76,size*.059,ivory,hit);
      light(c,x,y,size*.08,size*.184,ivory,hit);
    }
  } else if (id==="3144") {
    const strings=gate(2.13,2.93,7.7,8.27);
    if (strings) {
      const close=ramp(6.31,7.68,t);
      const x=mix(cx,w*.5,close), y=mix(cy,h*.5,close);
      const width=mix(w*.69,size*.52,close);
      for(let i=0;i<12;i++) {
        const orb=i>4;
        const a=i*2.4+6*t;
        const hue=i%4===0 ? "#ffbd52" : "#498aff";
        c.globalAlpha=strings*(orb?.7:.62);
        let glint;
        c.beginPath();
        for(let k=0;k<=56;k++) {
          const p=k/56;
          const radius=width*p;
          const turn=a+p*5.6;
          const px=x+radius*mix(-1,cos(turn),close);
          const py=y+size*.31*p*mix(sin(6*p+2*t+i*.11),sin(turn),close);
          c.lineTo(px,py);
          if (!orb && k===27) glint=[px,py];
        }
        c.lineWidth=size*(i%3?.0025:.012);
        c.strokeStyle=hue;
        c.stroke();
        if (glint) star(c,...glint,size*.012,size*.032,ivory);
      }
      c.globalAlpha=1;
      light(c,x,y,size*.3,size*.27,"#ffca62",strings*(.43+.56*close));
      sparkBurst(x,y,strings*close,size*.14,"#ffe184");
    }
  } else if (id==="3149") {
    const contact=s.native.hits[0]??9.5;
    const power=gate(5.46,6.21,contact-.26,contact);
    if (power) {
      const x=w*.5,y=h*.49;
      const cold=ramp(contact-1.56,contact-.6,t);
      const color=cold>.5 ? "#5caaff":"#ffbc53";
      const r=size*(.052+.073*ramp(6.73,contact-.6,t));
      light(c,x,y,r*4,r*4,color,power);
      c.globalAlpha=power;
      for (let i=0;i<4;i++) {
        c.beginPath();
        c.ellipse(x,y,r*(2.23+i*.21),r*.98,i*1.17+t*.29,0,TAU);
        c.lineWidth=size*.002;
        c.strokeStyle=i%2 ? color:ivory;
        c.stroke();
      }
      c.globalCompositeOperation="source-over";
      c.fillStyle="#10131b";c.beginPath();c.arc(x,y,r,0,TAU);c.fill();
      c.globalCompositeOperation="lighter";
      for(let i=0;i<8;i++) {
        const a=t*2.6+TAU*i/8;
        ray(x+cos(a)*r,y+sin(a)*r,x+cos(a)*r*6,y+sin(a)*r*6,
          r*.32,color,power*(.33+cold*.67));
      }
      c.globalAlpha=1;
    }
    const hit=gate(contact-.11,contact+.15,s.hit+.16,s.hit+.82);
    if (hit) {
      for(let i=0;i<9;i++) {
        const y=h*(.08+.043*i);
        ray(w,y,tx,ty,size*(.07+.013*sin(i+t*8)),"#357eff",hit*.76);
      }
      sparkBurst(tx,ty,hit,size*.3,"#4cafff");
    }
  } else if (id==="3145") {
    const up=gate(2.1,4.02,7.04,7.9);
    const globe=gate(5.12,6.76,7.53,8.04);
    const x=w*.5,y=h*.5,r=size*.14;
    if (up) {
      for(let i=0;i<33;i++) {
        const k=(i*.748+t*.31)%1;
        const a=t+i*2.4;
        const px=x+cos(a)*size*(.08+.75*k),py=h*(.49+.47*k)+size*k*sin(a)*.55;
        const d=size*.046*k*k;
        c.globalAlpha=up*sin(Math.PI*k);
        star(c,px,py,d,d*1.34,"#ffe89b");
        light(c,px,py,d*3,d*3,"#ffcb61",.7);
      }
      c.globalAlpha=1;
    }
    if (globe) {
      light(c,x,y,r*2.66,r*2.66,"#ffe5ba",globe);
      c.beginPath();c.arc(x,y,r,0,TAU);
      c.strokeStyle=ivory;c.lineWidth=1.5;c.globalAlpha=globe;c.stroke();
      c.globalAlpha=1;
    }
    sparkBurst(tx,ty,gate(9.85,10.94,11.05,11.84),size*.42,"#ffd47c");
  } else if (id==="3146" && s.slot==="s2") {
    // This field is cast over the allies. Its gold mesh blooms on top of
    // the blue base, a full beat after the star at the staff tip.
    const phase=gate(2.18,3.52,4.25,4.91);
    if (phase) {
      const team=s.targets.length ? s.targets : [s.source];
      const xs=team.map(p=>project(p)[0]);
      const feet=team.reduce((sum,p)=>sum+project({...p,y:p.feet})[1],0)/team.length;
      const unit=Math.max(...team.map(p=>p.height))*cam.zoom;
      const x=(min(...xs)+Math.max(...xs))*.5;
      const r=min(size*.43,unit*.83+(Math.max(...xs)-min(...xs))*.47);
      const y=feet-r*.12;
      light(c,x,y-r*.42,r*1.13,r*.78,"#ffbf59",phase*.71);
      c.save();
      c.translate(x,y);c.scale(r,r);
      c.beginPath();
      c.rect(-1.1,-1.1,2.2,1.27);
      c.clip();
      for (let i=0;i<13;i++) {
        const a=i*2.4+t*.76;
        c.beginPath();
        c.ellipse(0,0,1,.93*cos(a)**2+.06,a,-Math.PI,Math.PI);
        c.globalAlpha=phase*(i%3?.25:.53);
        c.lineWidth=.006;
        c.strokeStyle=i%2 ? "#ffd06a" : ivory;
        c.stroke();
      }
      for (let i=0;i<128;i++) {
        const a=(i*.618+t*.101)%1*Math.PI;
        const k=.66+.34*sin(i*31+t*1.71);
        c.globalAlpha=phase*k;
        star(c,cos(a)*k,-sin(a)*k,.012,.027,i%4 ? "#ffdc80":ivory);
      }
      c.restore();
    }
  } else if (id==="3155" && s.ult) {
    const hit=gate(s.hit-.09,s.hit+.07,s.hit+.26,s.hit+.97);
    sparkBurst(tx,ty,hit,size*.22,"#ffbf55");
  } else if (id==="3155" && s.slot==="s1") {
    const at=s.beats?.[0]??s.hit;
    const trace=gate(at-.29,at-.05,at+.08,at+.34);
    for (const [x,y] of victims) ray(cx,cy,x,y,.011*size,"#fca653",trace);
  }
  c.restore();
}

export function drawSkillEffects(ctx,shot) {
  const {source,t,hit,end,theme,heroId}=shot;
  if (!source || t>=end) return;
  const targets=shot.targets.length ? shot.targets : [source];
  ctx.save();
  ctx.globalCompositeOperation="lighter";
  if (shot.theorem) {
    theorem(ctx,shot);
  } else if (heroId==="3066" && !shot.ult && !shot.reduced && shot.native) {
    formula(ctx,shot);
  } else if (!shot.reduced && shot.ult && (heroId==="3028" || heroId==="3999")) {
    refraction(ctx,shot,targets);
  } else if (!shot.native || shot.reduced || shot.dot) {
    const life=progress(t,hit,Math.min(end,hit+.33));
    const power=life<=0 ? 0 : (1-life)**2;
    for (const p of targets) {
      light(ctx,p.x,p.y,p.height*.57,p.height*.61,theme.primary,.43*power);
    }
  }
  if (shot.native && !shot.reduced && shot.camera &&
      (heroId==="3155" || heroId==="3146" && shot.slot==="s2" ||
       shot.ult && ["3144","3145","3149","3094"].includes(heroId))) {
    optics(ctx,shot);
  }
  ctx.restore();
}
