// Exercise the real local recording, scene graph and model without external requests.
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const deps=process.env.LIVE2D_RENDER_DEPS || path.join(root,".deps","live2d-render");
const {chromium}=createRequire(path.resolve(deps,"package.json"))("playwright");
const cache=path.join(homedir(),"AppData","Local","ms-playwright");
if(process.platform==="win32"&&existsSync(cache))process.env.PLAYWRIGHT_BROWSERS_PATH??=cache;

const origin="http://127.0.0.1:9127";
const browser=await chromium.launch({headless:true,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--autoplay-policy=user-gesture-required"]});
try {
  const page=await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:1440,height:930}});
  page.setDefaultTimeout(30000);
  const errors=[];
  const media=[];
  page.on("request",r=>{if(r.url().includes("/reslib/audio/"))media.push(r.url())});
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    const mappings={"/reslib/audio/":"assets/audio-extracted","/reslib/":"dist/reslib","/models/":"dist/canonical","/":"docs"};
    const [prefix,folder]=Object.entries(mappings).find(([prefix])=>url.pathname.startsWith(prefix));
    const base=path.resolve(root,folder);
    const file=path.resolve(base,decodeURIComponent(url.pathname.slice(prefix.length)));
    return file.startsWith(base+path.sep)&&existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404});
  });
  const capture=async name=>{
    if(process.env.NINEPETS_SCREENSHOTS)await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,"story-"+name+".png")});
  };
  const playback=()=>page.evaluate(async()=>{
    const {audioHub}=await import("./js/audio-hub.js");
    const active=audioHub.current;
    return active?{id:active.audio,time:active.element.currentTime,paused:active.element.paused,
      duration:active.element.duration,track:active.clip.mouth,lang:active.clip.lang}:null;
  });
  const seek=n=>page.locator("#cueSeek").evaluate((el,n)=>{
    el.value=n;el.dispatchEvent(new Event("change"));
  },n);
  const story=origin+"/stories.html";
  const script=id=>JSON.parse(readFileSync(path.join(root,"dist/reslib/story/steps",id+".json"),"utf8")).frames;
  const opening=script(100001)[67];
  await page.goto(story);
  await page.waitForSelector("#perform");
  assert.ok(await page.isHidden("#archiveStatus"));
  await capture("catalog");
  await page.click("#perform");
  await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.15);
  assert.equal(await playback(),null);
  await page.click("#watch");
  await page.waitForSelector("#pause");
  assert.equal(await page.textContent("#text"),opening.text.zh);
  const intro=await playback();
  assert.equal(intro.id,610000222);
  assert.ok(intro.duration>0&&!intro.paused);
  await page.waitForSelector("#backdrop img");
  await capture("intro");
  await page.click("#auto");
  await page.waitForFunction(()=>document.querySelector("#position").textContent.startsWith("2 /"));
  await page.click("#auto");
  await page.click("#back");
  await page.waitForSelector("#pause");
  await page.click("#pause");
  assert.equal((await playback()).paused,true);
  await page.selectOption("#subtitles","en");
  assert.equal(await page.textContent("#text"),opening.text.en);
  await page.selectOption("#subtitles","zh");
  await page.evaluate(()=>{
    window.movieTracks=[];
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      const record={time:document.querySelector("#movie").currentTime,ended:false,duration:this.buffer?.duration,running:this.context.state==="running"};
      window.movieTracks.push(record);
      this.onended=()=>{record.ended=true};
      return start.apply(this,args);
    };
  });
  media.length=0;
  let releaseVoice;
  const slowClip=new Promise(resolve=>{releaseVoice=resolve});
  await page.route("**/660804898.ogg",async route=>{
    await slowClip;
    return route.fallback();
  },{times:1});
  await page.click("#watch");
  await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.1);
  assert.equal(await playback(),null);
  assert.ok(!media.some(url=>url.includes("660804898.ogg")),"Fetched later dialogue at the start");
  // Wait in real time beyond browser gesture expiry. A fresh Audio.play()
  // inside a delayed callback used to fail silently on the first cue.
  await page.waitForFunction(()=>{
    const v=document.querySelector("#movie");
    return v.paused&&v.currentTime>=11&&document.querySelector("#moviePause").disabled;
  });
  assert.match(await page.textContent("#movieMessage"),/缓冲|Buffering/);
  releaseVoice();
  await page.waitForFunction(()=>document.querySelector("#movieCaption").textContent);
  assert.equal(await page.textContent("#movieCaption"),opening.text.zh);
  assert.ok(media.some(url=>url.includes("660804898.ogg")));
  await page.waitForFunction(()=>window.movieTracks.some(t=>t.running&&t.time>=11&&t.time<11.3&&t.duration>1&&t.duration<2));
  await page.click("#moviePause");
  await page.waitForFunction(()=>document.querySelector("#movie").paused&&window.movieTracks.every(t=>t.ended));
  await capture("movie");
  await page.click("#moviePause");
  await page.click("#movieNext");
  await page.waitForFunction(()=>{
    const v=document.querySelector("#movie");
    return v.currentTime>0&&v.src.includes("zh-xuzhangkaichangpv2.webm");
  });
  await page.click("#movieNext");
  await page.waitForSelector("#pause");
  assert.ok(await page.isHidden("#cinema"));
  assert.equal((await playback()).id,610000593);
  await page.click("#close");
  await page.waitForFunction(async()=>!(await import("./js/audio-hub.js")).audioHub.current);
  await page.goto(story+"?story=100101");
  await page.waitForSelector("#cueSeek");
  await page.click("#forward");
  await seek(19);
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,610001434);
  assert.equal((await playback()).track[0].name,"idle");
  await page.waitForSelector("#cast canvas");
  await page.waitForSelector("#understudy",{state:"hidden"});
  assert.equal(await page.locator("#options button").count(),2);
  assert.equal(await page.isDisabled("#forward"),true);
  await capture("choice");
  await page.locator("#options button").nth(1).click();
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,610001283);
  assert.equal(await page.textContent("#text"),script(100101)[25].text.zh);
  await page.click("#close");
  await page.setViewportSize({width:390,height:844});
  await page.click("#continue");
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,610001283);
  await page.waitForSelector("#backdrop img");
  assert.ok(await page.locator("#reader").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await capture("mobile");
  await page.click("#close");
  await page.goto(story+"?story=306612");
  await page.waitForSelector("#startSound");
  assert.equal(await playback(),null);
  await capture("direct");
  await page.click("#startSound");
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,7208793);
  await page.click("#close");
  // Masked names should still use the original profile rig. Change speakers
  // rapidly during loading and check that only the final actor survives.
  await page.setViewportSize({width:1280,height:850});
  const profileRequests=[];
  page.on("request",r=>{if(r.url().includes("/profile/3161/"))profileRequests.push(r.url())});
  await page.goto(story+"?story=101435");
  await page.waitForSelector("#cueSeek");
  await page.click("#forward");
  await seek(83);
  await seek(0);
  await seek(83);
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,614001978);
  assert.equal(await page.textContent("#speaker"),script(101435)[87].names.zh);
  await page.waitForSelector("#cast canvas");
  await page.waitForSelector("#understudy",{state:"hidden"});
  assert.equal(await page.locator("#cast canvas").count(),1);
  assert.ok(profileRequests.some(p=>p.includes("model.model3.json")));
  await capture("profile");
  await page.click("#close");
  // One gesture, two videos, then two different speaking roles. Accelerate
  // only the video clock so each transition still outlasts user activation.
  await page.goto(story);
  await page.waitForSelector("#perform");
  await page.locator("#movie").evaluate(async v=>{
    v.addEventListener("playing",()=>{v.playbackRate=5});
    window.playbackHub=(await import("./js/audio-hub.js")).audioHub;
  });
  await page.click("#perform");
  for(const expected of [610000593,610001175]){
    await page.waitForFunction(id=>{
      const voice=window.playbackHub.current;
      return voice?.audio===id&&voice.element.currentTime>0&&!voice.element.paused;
    },expected,{timeout:45000});
  }
  assert.equal(await page.getAttribute("#auto","aria-pressed"),"true");
  await page.click("#close");
  await page.click("#audioSettings button");
  await page.selectOption(".audio-dialog select","en");
  await page.click(".audio-dialog form button");
  await page.goto(story+"?chapter=1");
  await page.locator("#entries button").first().click();
  await page.waitForSelector("#pause");
  assert.equal((await playback()).lang,"en");
  assert.equal((await playback()).id,610000222);
  await seek(22);
  assert.ok(await page.isHidden("#replay"));
  assert.equal(await playback(),null);
  assert.match(await page.textContent("#clipStatus"),/暂无|No recording/);
  await page.click("#close");
  await page.route("**/reslib/story/steps/100001.json",r=>r.fulfill({status:503}),{times:1});
  await page.locator("#entries button").first().click();
  await page.waitForSelector("#retryScene");
  assert.ok(await page.isHidden("#missing"));
  await page.click("#retryScene");
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,610000222);
  await page.click("#close");
  await page.route("**/reslib/story/index.json",route=>route.fulfill({status:404}));
  await page.goto(story+"?story=100001");
  await page.waitForSelector("#loadPack");
  assert.ok(await page.isHidden("#playback"));
  await page.click("#close");
  assert.deepEqual(errors,[]);
  console.log("PASS  direct stories, delayed VP9 audio sync, dialogue handoff, pause, choices, profile models, mobile resume, English voice, missing clips, retry and offline fallback");
} finally { await browser.close(); }
