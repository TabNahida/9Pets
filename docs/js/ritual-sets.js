// Screen-space proscenium painted beneath the skeletal actors.
const {PI,cos,sin,min,max} = Math, tau=PI*2;

function haze(c,x,y,w,h,ink) {
  c.save(); c.translate(x,y); c.scale(w,h);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,ink+"98"); g.addColorStop(.45,ink+"43"); g.addColorStop(1,ink+"00");
  c.fillStyle=g; c.fillRect(-1,-1,2,2); c.restore();
}

function polygon(c,sides,r,angle,ink,width=1) {
  c.beginPath();
  for(let i=0;i<sides;i++) {
    const a=angle+tau*i/sides;
    c.lineTo(r*cos(a),r*sin(a));
  }
  c.closePath(); c.strokeStyle=ink; c.lineWidth=width; c.stroke();
}

function lancet(c,r,h) {
  c.beginPath(); c.moveTo(-r,0); c.lineTo(-r,-h+r*1.75);
  c.bezierCurveTo(-r,-h+r,-r*.62,-h+r*.38,0,-h);
  c.bezierCurveTo(r*.62,-h+r*.38,r,-h+r,r,-h+r*1.75);
  c.lineTo(r,0); c.closePath();
}

function cloister(c,s,x,y,line,r) {
  const base=r*(1+s.travel*.2);
  for(let j=-4;j<=4;j++) {
    const u=Math.abs(j);
    const h=base*(1.82-u*.18);
    const w=base*(u===0 ? .47 : .285);
    const px=x+Math.sign(j)*base*(.21+.693*u);
    if(px+w<0||px-w>s.w)continue;
    c.save(); c.translate(px,line);
    c.globalAlpha*=u===0 ? .96 : .76;
    const glass=c.createLinearGradient(0,-h,0,0);
    glass.addColorStop(0,"#322456"); glass.addColorStop(.5,"#70529f");
    glass.addColorStop(1,"#221b42");
    lancet(c,w,h); c.fillStyle=glass; c.fill();
    c.strokeStyle="#d8beff"; c.lineWidth=1.4; c.stroke();
    c.save(); c.clip();
    c.beginPath();
    for(let k=-7;k<=7;k++) {
      const dx=w*k*.46;
      c.moveTo(dx+1.5*w,0); c.lineTo(dx-1.5*w,-h);
      c.moveTo(dx-1.5*w,0); c.lineTo(dx+1.5*w,-h);
    }
    c.strokeStyle="#25164194"; c.stroke();
    c.restore();
    lancet(c,w*.92,h-w*.21); c.strokeStyle="#bb9ce992"; c.stroke();
    for(const d of [-1,1]) {
      c.save(); c.translate(w*.395*d,0);
      lancet(c,w*.375,h-w*1.62); c.fillStyle="#110f2d88"; c.fill(); c.stroke(); c.restore();
      c.fillStyle="#c59aec7a"; c.fillRect(d*w*1.095,-h*.73,1,h*.73);
      c.fillStyle="#a288c368"; c.fillRect(d*w*1.095-w*.08,-h*.72,w*.16,h*.02);
    }
    c.translate(0,-h+w*1.31);
    haze(c,0,0,w,w,"#c39cff");
    c.rotate(.08*s.t);
    for(let k=0;k<10;k++) {
      c.rotate(tau/10); c.beginPath(); c.ellipse(0,w*.302,w*.1,w*.257,0,0,tau);
      c.fillStyle=k%2?"#86aef56e":"#edafe978"; c.fill(); c.stroke();
    }
    c.restore();
    const g=c.createLinearGradient(0,line-h*.74,0,line);
    g.addColorStop(0,"#f2cbff00"); g.addColorStop(.42,"#edccff29"); g.addColorStop(1,"#ffedff00");
    const drift=w*(.97+.19*sin(s.t*.65));
    c.fillStyle=g;
    c.beginPath(); c.moveTo(px-w*.18,line-h*.74);
    c.lineTo(px+w*.18,line-h*.74); c.lineTo(px-drift+w*.62,line);
    c.lineTo(px-drift-w*.62,line); c.fill();
  }
  haze(c,x,y,base,base,"#ad7de5");
}

function gate(c,s,x,y,line,r) {
  const h=s.h*.19;
  c.save(); c.translate(x,y);
  haze(c,0,0,r*1.6,r*1.5,"#ed8b2c");
  for(const side of [-1,1]) {
    for(let j=0;j<4;j++) {
      const x1=side*r*(1.15+j*.36);
      const w=r*(.11+.016*j), h=r*(1.32+j*.31);
      const g=c.createLinearGradient(x1-w*.5,0,x1+w*.5,0);
      g.addColorStop(0,"#140d18"); g.addColorStop(.18,"#956536");
      g.addColorStop(.26,"#302020"); g.addColorStop(.94,"#191421"); g.addColorStop(1,"#ffd784");
      c.fillStyle=g; c.fillRect(x1-w*.5,line-y-h,w,h);
      c.fillStyle="#ffdb948a"; c.fillRect(x1-w*.7,line-y-h,w*1.4,3);
      c.fillRect(x1-w*.65,line-y-h+5,w*1.3,1);
    }
  }
  for(let j=0;j<6;j++) {
    const k=(j+s.t*.87)%6;
    const size=r*(.42+.13*k);
    const alpha=c.globalAlpha;
    c.globalAlpha*=sin(PI*k/6);
    polygon(c,6,size,PI/2,"#f9d592",1.7);
    polygon(c,6,size*.981,PI/2,"#f49c4b80");
    c.globalAlpha=alpha;
  }
  for(let j=0;j<90;j++) {
    c.rotate(tau/90);
    c.fillStyle=j%5?"#ffc15964":"#ffe8a7bb";
    c.fillRect(r*.4,-.7,r*(j%5 ? .11 : .46),1.4);
  }
  c.beginPath(); c.arc(0,0,r*.38,0,tau);
  const sun=c.createLinearGradient(0,-r*.38,0,r*.38);
  sun.addColorStop(0,"#ffdc85"); sun.addColorStop(.7,"#ed843b"); sun.addColorStop(1,"#a43526");
  c.fillStyle=sun; c.fill();
  c.save(); c.clip();
  for(let j=0;j<10;j++) {
    c.fillStyle="#381624ce";
    c.fillRect(-r*.42,r*(.028*j+.082),r*.84,.37+j*.33);
  }
  c.restore();
  haze(c,0,-.11*r,1.28*r,.026*r,"#ffe5ad");
  c.restore();
  for(let j=0;j<16;j++) {
    const t=(j+(s.t*1.37)%1)/16;
    const w=r*(.19+.92*t*t), py=line-h*(1-t);
    c.fillStyle="#2d1b16"; c.fillRect(x-w,py,w*2,h/16);
    c.fillStyle="#ffd992a7"; c.fillRect(x-w,py,w*2,1);
  }
}

function grove(c,s,x,y,line,r) {
  const blue=s.heroId==="3105";
  haze(c,x,y,r*1.7,r,blue?"#609dd1":"#7beec0");
  for(let i=0;i<10;i++) {
    const h=r*(.67+.52*cos(i*1.9+s.t*.4));
    const px=x+r*(2.06*cos(i*2.4)+.11*s.t);
    haze(c,px,line-h*.34,r*.63,h,blue?"#5a98c5":"#1f6a54");
  }
  // A breeze unfurls strips of paper or the folds of an aurora.
  for(let j=0;j<3;j++) {
    const path=[];
    for(let i=0;i<=48;i++) {
      const u=i/48;
      const z=sin(8*u+s.t*.51+j*.69);
      path.push([s.w*u,y+r*(j*.25-.63+.23*z+.14*cos(16*u-s.t*.53)),r*(.16+.14*z)]);
    }
    const color=blue?"#a7dcff":"#8affca";
    c.beginPath(); for(const [px,py] of path)c.lineTo(px,py);
    c.strokeStyle=color+"66"; c.lineWidth=1.2; c.stroke();
    for(let k=48;k>=0;k--) {
      const [px,py,dy]=path[k];
      c.lineTo(px,py+dy);
    }
    const g=c.createLinearGradient(0,y-r*.7,0,y+r*.58);
    g.addColorStop(0,color+"05"); g.addColorStop(.6,color+"3b"); g.addColorStop(1,color+"08");
    c.fillStyle=g; c.fill();
  }
  for(let j=0;j<24;j++) {
    const t=s.t*.48+4.13*j;
    const px=s.w*(.5+.48*cos(j*11.27)+.05*sin(t));
    const py=line-r*(.77+.66*cos(j*6.86)+.12*cos(t));
    const a=r*(.02+.048*cos(7*j)**2);
    c.save(); c.translate(px,py); c.rotate(.93*sin(t));
    if(blue) {
      c.fillStyle="#ffdebdbb"; c.beginPath();
      c.moveTo(-a*2,0); c.lineTo(a,-a); c.lineTo(a*.43,0); c.fill();
      c.fillStyle="#a6d7ffd3"; c.beginPath();
      c.moveTo(-a*2,0); c.lineTo(a*.43,0); c.lineTo(a,a*.81); c.fill();
      c.strokeStyle="#ffdcab69"; c.lineWidth=.65;
      c.beginPath();c.moveTo(a*.43,0);c.quadraticCurveTo(a*3,2*a,a*5,a*cos(t)); c.stroke();
    } else {
      c.fillStyle="#caffdb74"; c.beginPath();
      c.ellipse(0,0,a*.41,a,.86,0,tau); c.fill();
    }
    c.restore();
  }
}

function ridge(c,s,x,y,line,r) {
  haze(c,x,y,r*1.85,r*1.32,"#d05837");
  const angle=s.t*.15;
  for(let i=0;i<7;i++) {
    c.beginPath(); c.strokeStyle=i%2?"#ed884e94":"#f4bd7345"; c.lineWidth=i%2?1:4;
    c.arc(x,y,r*(.74+.059*i),angle+i*.78,angle+i*.78+3.5); c.stroke();
  }
  for(let j=0;j<54;j++) {
    const a=angle+j*tau/54;
    const inner=r*(1+.063*cos(j*2.34));
    const outer=inner+r*(.3+.52*cos(j*.77)**2);
    c.beginPath(); c.moveTo(x+inner*cos(a),y+inner*sin(a));
    c.lineTo(x+outer*cos(a+.1),y+outer*sin(a+.1));
    c.lineTo(x+inner*cos(a+.043),y+inner*sin(a+.043));
    c.fillStyle=j%3?"#ef733115":"#ffb37444"; c.fill();
  }
  for(let j=-13;j<=13;j++) {
    const px=x+j*r*.218, top=line-r*(.25+.68*cos(2.17*j)**2+.22*s.travel);
    c.beginPath(); c.moveTo(px-r*.21,line); c.lineTo(px,top); c.lineTo(px+r*.3,line);
    c.fillStyle="#1d1323d9"; c.fill();
    c.strokeStyle="#fca57863"; c.stroke();
    c.beginPath(); c.moveTo(px,top); c.lineTo(px-r*.1,line); c.lineTo(px-r*.21,line);
    c.fillStyle="#f4966948"; c.fill();
  }
}

export function drawRitualSet(c,s,x,y,horizon) {
  const r=min(s.w*.35,s.h*.35);
  const draw=s.style==="spirit"?cloister:s.style==="intellect"?gate:
    s.style==="plant"||s.style==="star"?grove:ridge;
  c.save();
  c.beginPath(); c.rect(0,0,s.w,horizon); c.clip();
  draw(c,s,x,y,horizon,r);
  const dust=s.style==="spirit"?"#e4caff":"#ffe29c";
  for(let j=0;j<44;j++) {
    const age=(j*.619+s.t*.085)%1;
    const px=x+r*(1.91*sin(j*21.11)+.06*sin(s.t+j));
    const py=horizon*(1-age);
    const k=sin(age*PI)*r*(.003+.007*cos(j*1.53)**2);
    c.fillStyle=dust+"bc";
    c.beginPath();c.moveTo(px,py-k*2.5);c.lineTo(px+k,py);
    c.lineTo(px,py+k*2.5);c.lineTo(px-k,py);c.fill();
  }
  if(!s.enemy) {
    const scrim=c.createLinearGradient(0,0,s.w*.51,0);
    scrim.addColorStop(0,"#070915ef"); scrim.addColorStop(.59,"#070915aa"); scrim.addColorStop(1,"#07091500");
    c.fillStyle=scrim; c.fillRect(0,0,s.w*.51,horizon);
  }
  c.restore();
}
