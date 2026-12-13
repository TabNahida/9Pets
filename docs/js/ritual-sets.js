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
  const zoom=1.13+clamp(dolly,-3,8)*.021;
  // The original 16:9 setup contains more than a backdrop. Some cuts
  // frame a statue or another subject right at the edge. Limit overscan
  // on tall and ultrawide screens, as for the filmed cuts.
  const scale=Math.min(Math.max(w/image.width,h/image.height)*zoom,
    w*1.46/image.width,h*1.33/image.height);
  const wide=image.width*scale, high=image.height*scale;
  const mx=Math.max(0,(wide-w)*.5), my=Math.max(0,(high-h)*.5);
  const dx=clamp(-pan*w*.016+(travel-.5)*w*.056,-mx,mx);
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
  c.drawImage(image,(w-wide)*.5+dx,(h-high)*.5+dy,wide,high);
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

export function drawRitualSet(c,s) {
  const {native,clock,intensity}=s;
  if (!native?.plates?.length || s.reduced) return;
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
