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
const browser=await chromium.launch({headless:true,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:1440,height:930}});
  page.setDefaultTimeout(15000);
  const errors=[];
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
  await page.click("#perform");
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
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(this instanceof HTMLAudioElement&&!window.movieTracks.includes(this))window.movieTracks.push(this);
      return play.call(this);
    };
  });
  await page.click("#watch");
  await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.1);
  assert.equal(await playback(),null);
  await page.locator("#movie").evaluate(el=>{el.currentTime=10.85});
  await page.waitForFunction(()=>document.querySelector("#movieCaption").textContent);
  assert.equal(await page.textContent("#movieCaption"),opening.text.zh);
  await page.waitForFunction(()=>window.movieTracks.some(t=>!t.paused&&t.src.includes("660804898.ogg")));
  await page.click("#moviePause");
  assert.ok(await page.evaluate(()=>document.querySelector("#movie").paused&&window.movieTracks.every(t=>t.paused)));
  await capture("movie");
  await page.click("#moviePause");
  await page.click("#movieNext");
  await page.waitForFunction(()=>{
    const v=document.querySelector("#movie");
    return v.currentTime>0&&v.src.includes("zh-xuzhangkaichangpv2.webm");
  });
  await page.click("#watch");
  await page.waitForSelector("#pause");
  assert.ok(await page.isHidden("#cinema"));
  await page.click("#close");
  await page.waitForFunction(async()=>!(await import("./js/audio-hub.js")).audioHub.current);
  await page.goto(story+"?story=100101");
  await page.waitForSelector("#cueSeek");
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
  await page.click("#replay");
  await page.waitForSelector("#pause");
  assert.equal((await playback()).id,7208793);
  await page.click("#close");
  await page.click("#audioSettings button");
  await page.selectOption(".audio-dialog select","en");
  await page.click(".audio-dialog form button");
  await page.goto(story+"?chapter=1");
  await page.click("#perform");
  await page.waitForSelector("#pause");
  assert.equal((await playback()).lang,"en");
  assert.equal((await playback()).id,610000222);
  await page.click("#close");
  await page.route("**/reslib/story/index.json",route=>route.fulfill({status:404}));
  await page.goto(story+"?story=100001");
  await page.waitForSelector("#loadPack");
  assert.ok(await page.isHidden("#playback"));
  await page.click("#close");
  assert.deepEqual(errors,[]);
  console.log("PASS  story recordings, VP9 cutscene and audio clock, backgrounds, auto advance, pause, subtitles, choices, motion cues, mobile resume, character episode, English voice, missing pack");
} finally { await browser.close(); }
