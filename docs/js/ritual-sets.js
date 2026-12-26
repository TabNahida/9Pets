// Backplates are rendered from the original skill prefab meshes. Only the
// active formation should hold decoded images, never the entire character list.
import { resUrl } from "./reslib.js";
import { clamp, ramp } from "./battle-direction.js";

let tables;
export function loadStageTables() {
  const json=key=>fetch(resUrl("scenery/"+key+".json")).then(r=>r.ok?r.json():{}).catch(()=>({}));
  return tables??=Promise.all([json("index"),json("staging")])
    .then(([scenes,tracks])=>({scenes,tracks}));
}

export function primeSet(pack, name) {
  const rows=pack.timelines[name]?.[1];
  if (!rows || !pack.scenes) return;
  for (const [type,,,path] of rows) {
    if(type<5 || type>8) continue;
    for (const key of [path,path+"#surface",path+"#summit"]) {
      const entry=pack.scenes[key];
      if (!entry || pack.art.has(key) || !/^[0-9a-f]{14}$/.test(entry[0])) continue;
      const image=new Image();
      pack.art.set(key,image);
      image.src=resUrl("scenery/"+entry[0]+".webp");
      image.decode().catch(()=>pack.art.delete(key));
    }
  }
}

export function staging(pack, name, offset, follow, split) {
  if (!pack.tracks) return {};
  const poses=[], masks=[], scene=[], plates=[];
  for (const key of [name,follow]) {
    if (!key || !pack.timelines[key]) continue;
    primeSet(pack,key);
    const shift=(key===name ? 0 : split)-offset;
    for (const [tag,t,d,a,b,c,p,ease] of pack.tracks[key] || []) {
      const start=t+shift;
      if (tag===0 && p && ["1","2","6"].includes(a)) {
        const [x,y,z=0]=p.split(",").map(Number);
        if (Number.isFinite(x+y+z)) poses.push({start,d,who:+a,mode:+b,x,y,z,ease});
      } else if (tag===13) {
        masks.push({start,end:start+d,allies:+a,opponents:+b});
      } else if (tag===20) {
        scene.push({start,end:start+d,keepMap:a==="1"});
      }
    }
    for (const [type,t,d,path] of pack.timelines[key][1]) {
      if (type<5 || type>8 || !pack.scenes?.[path]) continue;
      const start=t+shift;
      plates.push({start,end:start+d,path});
    }
  }
  return {poses,masks,scene,plates};
}

function backplate(c,s,key,opacity) {
  const image=s.native.pack.art?.get(key);
  if (!image?.naturalWidth || opacity<=.004) return;
  const {w,h,rig,travel}=s;
  const [pan,tilt,dolly]=rig;
  const theatre=s.heroId==="3144" && !s.native.video;
  const yard=s.heroId==="3145";
  const dancers=s.heroId==="3149";
  const focus=theatre ? ramp(2.42,3.4,s.clock)*(1-ramp(4.1,5.72,s.clock)) :
    yard ? 1-ramp(1.3,3.72,s.clock) : 0;
  const zoom=1.13+clamp(dolly,-3,8)*.021+.39*focus;
  // The original 16:9 setup contains more than a backdrop. Some cuts
  // frame a statue or another subject right at the edge. Limit overscan
  // on tall and ultrawide screens, as for the filmed cuts.
  const scale=Math.min(Math.max(w/image.width,h/image.height)*zoom,
    w*1.46/image.width,h*1.33/image.height);
  const wide=image.width*scale, high=image.height*scale;
  const mx=Math.max(0,(wide-w)*.5), my=Math.max(0,(high-h)*.5);
  const dx=clamp(theatre ? w*(-.116+.082*focus) : -pan*w*.016+(travel-.5)*w*.056,-mx,mx);
  const dy=clamp(tilt*h*.024,-my,my);
  c.save();
  c.globalAlpha=clamp(opacity);
  if (high<h) {
    const bar=(h-high)*.5;
    c.fillStyle="#06070a";
    c.fillRect(0,0,w,bar);
    c.fillRect(0,h-bar,w,bar);
  } else if (wide<w) {
    const bar=(w-wide)*.5;
    c.fillStyle="#06070a";
    c.fillRect(0,0,bar,h);
    c.fillRect(w-bar,0,bar,h);
  }
  if (high<h && s.theorem) {
    // Continue the sky and water through the portrait margins without
    // enlarging the principal image or moving the actor's contact point.
    c.save();
    c.globalAlpha*=.55;
    c.filter="blur(16px)";
    c.drawImage(image,-24,-24,w+48,h+48);
    c.restore();
  }
  if (dancers) {
    // The upward shot follows the dancers past the lit windows, without
    // showing the floor below the camera in the second half.
    const turn=ramp(3.14,6.6,s.clock);
    c.translate(w*.5,h*.5);
    c.rotate(-.07-.19*turn);
    c.scale(1.43+.28*turn,1.43+.28*turn);
    c.translate(-w*.5,-h*.5+high*(.1+.076*turn));
  }
  c.drawImage(image,(w-wide)*.5+dx,(h-high)*.5+dy,wide,high);
  if (yard || dancers) {
    c.fillStyle=yard ? "#081d17" : "#060e1c";
    c.globalAlpha*=yard ? .23 : .46;
    c.fillRect(0,0,w,h);
  }
  if (s.theorem && key==="v3a7_37/37_unique_01") {
    const reveal=ramp(3.85,4.65,s.clock)*(1-ramp(9.88,10.48,s.clock));
    const horizon=h/2+Math.min(h,w*.72)*(.12+.2*ramp(7.25,8.5,s.clock));
    const sky=c.createLinearGradient(0,0,0,horizon);
    sky.addColorStop(0,"#161329cc");
    sky.addColorStop(.81,"#30224399");
    sky.addColorStop(1,"#eedfff");
    c.globalAlpha*=reveal;
    c.fillStyle=sky;
    c.fillRect(0,0,w,horizon);
    const sea=c.createLinearGradient(0,horizon,0,h);
    sea.addColorStop(0,"#fffcffed");
    sea.addColorStop(1,"#c9e6fbb5");
    c.fillStyle=sea;
    c.fillRect(0,horizon,w,h-horizon);
  }
  c.restore();
}

// Before the winged outfit's filmed sequence, the hand reaches towards
// the marked enemies. The original field uses a rotating distortion shader.
function whirlpool(c,s) {
  const {w,h,clock:t}=s;
  const opacity=ramp(1.01,1.48,t)*(1-ramp(4.08,4.3,t));
  if (!opacity) return;
  c.save();
  c.translate(w*.542,h*.5);
  const unit=Math.min(w*.77,h);
  c.globalAlpha=opacity;
  c.fillStyle="#100c18";
  c.fillRect(-w,-h,w*2,h*2);
  c.globalCompositeOperation="lighter";
  for (let i=0;i<28;i++) {
    const age=(i*.618+2-t*.31)%1;
    const r=age*unit*1.13;
    const a=i*2.4+t*.87;
    c.save();
    c.rotate(a);
    c.translate(r,0);
    c.scale(unit*.22+r*.08,unit*.29+r*.54);
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,i%5 ? "#918baf":"#fb3047");
    g.addColorStop(1,"#160e1c00");
    c.globalAlpha=opacity*(.072+.14*age);
    c.fillStyle=g;
    c.fillRect(-1,-1,2,2);
    c.restore();
  }
  for (let i=0;i<48;i++) {
    const a=i*2.39996+t*.68;
    const k=(i*.618+2-t*.31)%1;
    const radius=unit*(.09+k*.82);
    c.beginPath();
    c.arc(0,0,radius,a,a+.41+.35*Math.sin(i*2.77));
    c.lineWidth=unit*(.002+.029*k);
    c.strokeStyle=i%5 ? "#d8c7d8":"#f33034";
    c.globalAlpha=opacity*Math.sin(k*Math.PI)*(i%5?.055:.244);
    c.stroke();
  }
  c.restore();
}

export function drawRitualSet(c,s) {
  const {native,clock,intensity}=s;
  if (!s.reduced && native?.name==="ndk_312003_unique_1ex") whirlpool(c,s);
  if (!s.reduced && native?.preview && s.heroId==="3161" && s.ult) {
    const veil=ramp(.51,2.18,clock)*(1-ramp(11.93,13.27,clock));
    const g=c.createLinearGradient(0,0,0,s.h);
    g.addColorStop(0,"#040619");g.addColorStop(.67,"#191a3b");g.addColorStop(1,"#060615");
    c.save();c.fillStyle=g;c.globalAlpha=.95*veil;c.fillRect(0,0,s.w,s.h);c.restore();
  }
  if (!native?.plates?.length || s.reduced) return;
  if (s.heroId==="3123" && native.name.endsWith("_unique_pre") && clock>3.9 && clock<6.12) {
    // Hide the battlefield across the splice, from the last rooftop frame
    // until the street set has completed its fade-in.
    const fade=ramp(3.9,4.35,clock)*(1-ramp(5.82,6.12,clock));
    c.save();
    c.globalCompositeOperation="source-over";
    c.fillStyle="#160f10";
    c.globalAlpha=fade;
    c.fillRect(0,0,s.w,s.h);
    c.restore();
    backplate(c,s,"s01_ajaadtl/ajaadtl_unique_13bg",fade*ramp(4.8,5.84,clock));
  }
  for (const {start,end,path} of native.plates) {
    if (clock<start || clock>end) continue;
    const blend=Math.min(.22,(end-start)*.16);
    const amount=ramp(start,start+blend,clock)*(1-ramp(end-blend,end,clock))*intensity;
    backplate(c,s,path,amount);
    if (native.pack.art.has(path+"#surface")) {
      const submerge=ramp(1.96,2.23,clock)*(1-ramp(9.4,9.8,clock));
      backplate(c,s,path+"#surface",amount*(1-submerge));
    }
    if (native.pack.art.has(path+"#summit")) {
      backplate(c,s,path+"#summit",amount*s.ascent);
    }
  }
}
