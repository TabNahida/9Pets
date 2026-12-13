import {anchors} from "./native-effects.js";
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
  ctx.restore();
}
