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

export function drawSkillEffects(ctx,shot) {
  const {source,t,hit,end,theme,heroId}=shot;
  if (!source || t>=end) return;
  const targets=shot.targets.length ? shot.targets : [source];
  ctx.save();
  ctx.globalCompositeOperation="lighter";
  if (!shot.reduced && shot.ult && (heroId==="3028" || heroId==="3999")) {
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
