import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const root = fileURLToPath(new URL("../", import.meta.url));
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
if (process.platform === "win32") process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(homedir(), "AppData", "Local", "ms-playwright");
const origin = process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";

import {existsSync,readFileSync} from "node:fs";
const wardrobe=process.argv.includes("--wardrobe");
const out=path.join(root,wardrobe?"dist/reslib/wardrobe":"dist/pet-sheets");
await mkdir(out,{recursive:true});
const read=name=>JSON.parse(readFileSync(path.join(root,"docs/registry/v1",name),"utf8"));
const jobs=[];
for (const card of read("index.json").characters){
  if(["3999","9998"].includes(card.charId))continue;
  for(const skin of read("characters/"+card.charId+".json").character.skins) {
    const sid=skin.skinId, models=skin.models;
    for(const type of wardrobe?[models.live2d||models.standingSpine?"normal":"cute"]:["normal","cute"]){
      if(!wardrobe && skin.artifacts.some(a=>a.formatId==="codex-"+type))continue;
      const live=type==="normal" && models.live2d;
      const model=type==="normal" ? live || models.standingSpine :
        models.chibiSpine.variants.find(v=>v.name==="room") || models.chibiSpine.variants[0];
      if (!model) continue;
      const filename=wardrobe?sid:sid+"-"+type;
      if(wardrobe && process.env.REDRAW_PET!=="all" && !process.env.REDRAW_PET?.split(",").includes(filename) && existsSync(path.join(out,filename+".webp")))continue;
      const previous=path.join(out,filename+".json");
      let fit=1;
      if(existsSync(previous)){
        const audit=JSON.parse(readFileSync(previous));
        if(process.env.REDRAW_PET===filename)fit=1;
        else if(!audit.bounds.some(n=>n===0||n===447) && existsSync(path.join(out,filename+".webp")))continue;
        else fit=(audit.fit||1)*.68;
      }
      jobs.push({filename,model,type,live:!!live,sid,fit,wardrobe});
    }
  }
}
const fresh=JSON.parse(readFileSync(path.join(root,"pipeline/garments42.json"),"utf8"));
jobs.sort((a,b)=>Number(b.sid in fresh)-Number(a.sid in fresh));
console.log("Queued",jobs.length);
const browser=await chromium.launch({args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-timer-throttling"]});
async function render({model,live,type,sid,fit,wardrobe}){
  const {ModelStage}=await import("./js/viewer.js");
  let ctrl;
  const stage=new ModelStage(document.querySelector("div"),document.querySelector("span"),{onReady:c=>{ctrl=c}});
  stage._resolution=()=>wardrobe && live ? 3 : 1;
  if(live) await stage.loadLive2D({...model,resourcePath:null});
  else await stage.loadSpine(model,"",type==="normal");
  if(!ctrl)throw Error("Model unavailable");
  const l2=stage.live2dModel, sp=stage.spineObj;
  const source=stage.viewport.querySelector("canvas");
  const W=source.width,H=source.height;
  if(live){
    l2.updateTime=()=>{l2.deltaTime=.035};
    stage.fitPortrait(false);
    stage.zoomBy((wardrobe && sid==="312003" ? .60 : .78)*fit);
  }else{
    stage.spineApp.stop();
    sp.autoUpdate=false;
    const bounds=sp.getBounds();
    const scale=fit*Math.min(W*.66/bounds.width,H*.65/bounds.height);
    sp.x=W*.5+(sp.x-bounds.x-bounds.width*.5)*scale;
    sp.y=H*.51+(sp.y-bounds.y-bounds.height*.5)*scale;
    sp.scale.set(sp.scale.x*scale,sp.scale.y*scale);
  }
  const make=(w,h)=>Object.assign(document.createElement("canvas"),{width:w,height:h});
  const counts=wardrobe?[1]:[6,8,8,4,5,8,6,6,6];
  const picks=live?["b_idle|idle","ruchang|yaoqing|diantou|xingli","ruchang|yaoqing|diantou|xingli","baishou|huishou|shenshou|tanshou|yaoqing","yangtou|diantou|kaixin|gongji","nanguo|shengqi|haixiu|yaotou","waitou|yihuo|qidao|idle","sikao|sisuo|renshen|guancha|haoqi","yansu|renzhen|diantou|tan"] :
    ["^(b_)?idle$|stand","walk|move|run|posture","walk|move|run|posture","click|touch|wave|show","jump|birthday_up|walk|move","hit|hurt|giddy|sad","sleep|wait|idle2","birthday_loop|click|work","review|touch|posture|idle"];
  const pool=ctrl.motions.filter(m=>!live || m.label.startsWith("b_"));
  const frames=[],labels=[];
  let left=W,top=H,right=0,bottom=0;
  for(let i=0;i<counts.length;i++){
    // Sputnik's orbit moves entirely out of the frame during this short loop.
    const motion=(sid==="305502" && type==="normal" && [1,2,3].includes(i) && ctrl.motions.find(m=>m.label==="b_idle")) || ctrl.motions.find(m=>new RegExp(picks[i],"i").test(m.label)) || pool[i%pool.length] || ctrl.motions[0];
    labels.push(motion.label);
    await ctrl.playMotion(motion);
    const dt=live ? .145 :Math.min(.2,(sp.state.getCurrent(0).animation.duration||1)/counts[i]);
    for(let j=0;j<counts[i];j++){
      if(live){l2.updateTime=()=>{l2.deltaTime=dt};l2.update()}
      else {sp.update(dt);stage.spineApp.render()}
      const frame=make(W,H), ctx=frame.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(source,0,0);
      const rgba=ctx.getImageData(0,0,W,H).data;
      for(let p=3;p<rgba.length;p+=4)if(rgba[p]>38){
        const x=(p>>2)%W,y=Math.floor((p>>2)/W);
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      frames.push({i,j,frame});
    }
  }
  const w=right-left+1,h=bottom-top+1;
  if(w<10 || h<10)throw Error("Empty model "+sid);
  if(wardrobe){
    // Render every outfit from its own idle pose including wide non-human rigs.
    const side=Math.max(w*.86,h*.69), preview=make(240,240),ctx=preview.getContext("2d");
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(frames[0].frame,left+(w-side)/2,top-side*.055,side,side,0,0,240,240);
    return {image:preview.toDataURL("image/webp",.92),bounds:[left,top,right,bottom]};
  }
  const ratio=Math.min(178/w,196/h);
  const atlas=make(8*192,9*208),ctx=atlas.getContext("2d");
  ctx.imageSmoothingQuality="high";
  for(const {i,j,frame} of frames){
    ctx.save();
    ctx.translate(j*192+96,i*208+201);
    if(i===2)ctx.scale(-1,1);
    ctx.drawImage(frame,left,top,w,h,-w*ratio/2,-h*ratio,w*ratio,h*ratio);
    ctx.restore();
  }
  return {fit,image:atlas.toDataURL("image/webp",.94),bounds:[left,top,right,bottom],labels};
}
async function worker(){
  while(jobs.length){
    const job=jobs.shift(), page=await browser.newPage({viewport:{width:480,height:480}});
    try{
      await page.route("**/*",r=>{
        const url=new URL(r.request().url());
        if(url.origin!==origin)return r.abort();
        if(url.pathname==="/sheet.html")return r.fulfill({contentType:"text/html",body:'<!doctype html><div style="width:448px;height:448px"></div><span></span>'});
        return r.continue();
      });
      await page.goto(origin+"/sheet.html");
      const {image,...audit}=await page.evaluate(render,job);
      const bytes=Buffer.from(image.split(",")[1],"base64");
      if(!wardrobe)await writeFile(path.join(out,job.filename+".json"),JSON.stringify(audit));
      await writeFile(path.join(out,job.filename+".webp"),bytes);
      console.log(job.filename,bytes.length,audit.bounds);
    }catch(e){console.error("FAIL",job.filename,e.message);process.exitCode=1}
    finally{await page.close()}
  }
}
try{await Promise.all(Array.from({length:4},worker))}finally{await browser.close()}
