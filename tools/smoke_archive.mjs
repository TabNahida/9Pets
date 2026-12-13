import assert from 'node:assert/strict';
import { createRequire } from "node:module";
import path from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL("../",import.meta.url));
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root,".deps","live2d-render");
const {chromium} = createRequire(path.resolve(deps,"package.json"))("playwright");
if(process.platform==="win32") process.env.PLAYWRIGHT_BROWSERS_PATH??=path.join(homedir(),"AppData","Local","ms-playwright");
const origin=process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";
const browser=await chromium.launch({headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--mute-audio"]});

import {readFileSync} from "node:fs";
const source = file=>JSON.parse(readFileSync(path.join(root,"docs/registry/v1",file),"utf8"));
const garments=source("index.json").characters.filter(c=>!["3999","9998"].includes(c.charId))
  .flatMap(c=>source("characters/"+c.charId+".json").character.skins.map(s=>{
    const formats=s.artifacts.map(a=>a.formatId);
    for(const f of ["codex-normal","codex-cute","spine-sd"])assert.ok(formats.includes(f),s.skinId);
    assert.ok(formats.includes("live2d-std")||formats.includes("spine-standing"));
    return [c.charId,s.skinId];
  }));
try {
 const page=await browser.newPage({locale:"zh-CN",viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];
 page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
 page.on("response",r=>{if(r.status()>=400&&r.url().startsWith(origin+"/reslib/"))errors.push(r.status()+" "+r.url())});
 const enter=async url=>{
   await page.goto(origin+url,{waitUntil:"domcontentloaded"});
   await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
 };
 const shot=async name=>{
   if(process.env.NINEPETS_SCREENSHOTS)await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+".png")});
 };
 const sound=async lang=>page.waitForFunction(lang=>hub.current?.clip.lang===lang&&hub.current.element.currentTime>0&&!hub.current.element.paused,lang);
 await enter("/stories.html?story=306612");
 await page.waitForSelector("#startSound");
 assert.equal(await page.inputValue("#storyVoice"),"auto");
 await page.selectOption("#storyVoice","en");
 await sound("en");
 assert.equal(await page.evaluate(()=>hub.current.audio),7208793);
 assert.match(await page.textContent("#text"),/特别展区/);
 assert.ok(await page.evaluate(()=>document.querySelector("#reader").scrollWidth<=document.querySelector("#reader").clientWidth));
 await shot("reader-english");
 await page.selectOption("#storyVoice","zh");
 await sound("zh");
 await page.click("#close");
 await page.selectOption("#voiceFilter","full");
 assert.match(await page.locator("#entries").textContent(),/英文配音/);
 await shot("filtered");
 await enter("/stories.html?story=200104");
 await page.waitForSelector("#startSound");
 assert.match(await page.textContent("#voiceCount"),/^0\//);
 await page.selectOption("#storyVoice","en");
 assert.match(await page.textContent("#clipStatus"),/尚未收录/);
 assert.ok(!await page.evaluate(()=>hub.current));
 await enter("/stories.html?story=100001");
 await page.click("#startSound");
 await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.1);
 await page.selectOption("#storyVoice","zh");
 await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.1&&hub.lang==="zh");
 await page.click("#watch");
 await sound("zh");
 await page.selectOption("#storyVoice","en");
 await sound("en");
 await page.click("#close");
 const cuePaths=await page.evaluate(()=>[520012,500316].map(audio=>hub.getClip({audio,script:100316},"zh","en")?.url));
 assert.ok(cuePaths[0]?.includes("Media/en/998699318"));
 for(const url of cuePaths){
   assert.ok(url);
   assert.ok(await page.evaluate(async url=>{
     const context=new AudioContext();
     try{return (await context.decodeAudioData(await (await fetch(url)).arrayBuffer())).duration>0}
     finally{await context.close()}
   },url));
 }
 console.log("PASS English audio, separate Chinese text, language switch, film and missing cues");
 const result=await page.evaluate(async pairs=>{
    const {triggers}=await import("./js/pet-voices.js");
    const gaps=[];
    for(const [heroId,skinId] of pairs){
      const rows=await hub.list(heroId,skinId);
      for(const lang of ["zh","en"]){
        const valid=rows.filter(r=>hub.getClip({heroId,skinId,audio:r.audio},"zh",lang));
        for(const [event,types] of Object.entries(triggers))if(!valid.some(r=>types.includes(r.type)))gaps.push([skinId,event,lang]);
      }
    }
    return [gaps.length,gaps.slice(0,12)];
 },garments);
 console.log("Binding gaps",result);
 for(const id of ["3160","3162","3161","3167","3059"]){
   await enter("/character.html?id="+id);
   await page.click(".skin-item:nth-child(2)");
   await page.waitForFunction(()=>[...document.querySelectorAll(".skin-item img")].every(img=>img.naturalWidth===240&&img.currentSrc.includes("/wardrobe/")));
   assert.equal(await page.locator(".dl-meta").count(),4);
   await page.locator(".skin-item").first().scrollIntoViewIfNeeded();
   if(process.env.NINEPETS_SCREENSHOTS)await page.locator(".skin-item").first().locator("..").screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,id+".png")});
 }
 console.log("PASS wardrobe renders and four downloads");
 for(const [sid,mode] of [["305903","standing"],["316202","live2d"],["316202","room"],["316202","fight"],["30660001","standing"]]){
   await enter("/character.html?id="+sid.slice(0,4)+"&skin="+sid+"&mode="+mode+"&companion=1");
   await page.waitForSelector("#motionChips button",{state:"attached"});
   await page.waitForFunction(()=>document.querySelector("#petTap").options.length>2);
   await page.tap("#stageViewport canvas");
   await sound("en");
   assert.equal(await page.evaluate(()=>hub.current.skinId),sid);
   console.log("PASS pet",sid,mode);
 }
 assert.deepEqual(errors,[]);
 assert.equal(result[0],0);
}finally{await browser.close()}
