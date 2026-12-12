// Run against python -m pipeline serve after building local models and media.
import assert from "node:assert/strict";
import { combatRoster } from "../docs/js/combat-roster.js";
import path from "node:path";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../",import.meta.url));
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root,".deps","live2d-render");
const {chromium} = createRequire(path.resolve(deps,"package.json"))("playwright");
const cache = path.join(homedir(),"AppData","Local","ms-playwright");
if (process.platform==="win32" && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;

const origin = process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";
const browser = await chromium.launch({headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--autoplay-policy=user-gesture-required"]});
try {
  const page = await browser.newPage({locale:"zh-CN",viewport:{width:1400,height:840}});
  const errors = [];
  const observeVoice = () => page.evaluate(async () => {
    window.playbackHub = (await import("./js/audio-hub.js")).audioHub;
  });
  page.on("pageerror", e=>errors.push(e.message));
  page.on("response", r=>{ if (r.status()>=400) errors.push(r.status()+" "+r.url()); });
  page.setDefaultTimeout(30000);
  if(process.argv.includes("--roster")){
    const roster=await (await page.request.get(origin+"/registry/v1/combat/characters.json")).json();
    const ids=process.argv.filter(x=>/^3\d{3}$/.test(x));
    const people=combatRoster(roster.characters).filter(ch=>!ids.length||ids.includes(ch.id));
    assert.ok(people.length);
    const results=[];
    for(const hero of people){
      await page.goto(origin+"/battle.html?mode=skills&hero="+hero.id);
      await page.waitForSelector("[data-timeline]");
      const actions=[];
      for(const key of ["s1","s2","ult"]){
        await page.locator(".reel-skills [data-slot='"+key+"']").click();
        const timeline=await page.locator("[data-timeline]").getAttribute("data-timeline");
        assert.ok(timeline,hero.id+" "+key);
        actions.push(timeline);
      }
      assert.equal(await page.locator("img.fallback-portrait.ally").count(),0,hero.id);
      results.push([hero.id,...actions]);
      if(results.length%20===0) console.log("Battle previews",results.length,people.length);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS",results.length,"characters",results.length*3,"skill triggers");
  }
  if(process.argv.includes("--videos")){
    const cues=await (await page.request.get(origin+"/reslib/video/cues.json")).json();
    const failed=[];
    for(const [timeline,[key]] of Object.entries(cues.videos)){
      const skin=timeline.match(/_(3\d{5})/)[1];
      const cut=timeline==="sxnwhnj_315501_unique_1"?"&cut=short":"";
      await page.goto(origin+"/battle.html?mode=skills&hero="+skin.slice(0,4)+"&skin="+skin+"&skill=ult"+cut);
      try {
        await page.waitForFunction(key=>[...document.querySelectorAll("video")].some(v=>
          v.dataset.clip===key && v.currentTime>.15 && v.videoWidth>0 && !v.paused
        ),key,{timeout:18000});
        console.log("PASS",timeline,key);
      } catch { failed.push(timeline); console.log("FAIL",timeline,await page.locator("[data-timeline]").first().getAttribute("data-timeline",{timeout:500}).catch(()=>null)); }
    }
    assert.deepEqual(failed,[]);
    assert.deepEqual(errors,[]);
  }
  await page.goto(origin+"/character.html?id=3066&skin=306601&mode=live2d");
  await observeVoice();
  await page.click(".voice-row:enabled[data-audio='1306601']");
  await page.waitForFunction(()=>{
    const a=window.playbackHub.current;
    return a?.audio===1306601 && a.element.currentTime>0 && !a.element.paused && !!a.analyser;
  });
  await page.waitForSelector("#motionChips button");
  console.log("PASS  37 Live2D, voice 1306601 and Web Audio analyser");
  await page.waitForSelector("#skillLink");
  await page.goto(origin+"/battle.html?mode=skills&hero=3066&skin=306604&skill=ult");
  await page.waitForSelector("[data-timeline='37_306604_unique']");
  if (await page.locator("#playWithSound").isVisible()) await page.click("#playWithSound");
  await page.waitForFunction(()=>[...document.querySelectorAll("video")].some(v=>v.currentTime>0.2 && v.videoWidth>0));
  await page.click("#skillPicker");
  assert.equal(await page.locator(".reel-list section").count(),140);
  assert.equal(await page.locator(".reel-list a[data-skin]").count(),430);
  await page.locator(".reel-picker input").fill("306604");
  assert.equal(await page.locator(".reel-list a[data-skin]").count(),1);
  await page.click(".reel-picker header button");
  await page.click(".reel-skills [data-slot='s2']");
  await page.waitForSelector("[data-timeline*='skill2']");
  await page.click(".reel-skills [data-slot='s1']");
  await page.waitForSelector("[data-timeline*='skill1']");
  console.log("PASS  140 characters, 430 distinct outfits, skill selector, decoded cinematic and interrupts");
  await page.goto(origin+"/battle.html?mode=showcase");
  await observeVoice();
  await page.waitForSelector("[data-timeline]");
  assert.equal(await page.locator("img.fallback-portrait.ally").count(),0);
  if (await page.locator("#playWithSound").isVisible()) await page.click("#playWithSound");
  else await page.click("#replaySource");
  await page.click("#nextRitual");
  await page.waitForFunction(()=>{
    const a=window.playbackHub;
    return a.current?.element.currentTime>0 && a.bgm?.currentTime>0 &&
      [...a.effects].some(el=>el.currentTime>0 && el.duration>1);
  });
  const result = await page.evaluate(async()=>{
    const {audioHub:a}=await import("./js/audio-hub.js");
    return {timeline:document.querySelector("[data-timeline]").dataset.timeline, voice:a.current.audio,
      voiceUrl:a.current.element.currentSrc, fx:[...a.effects].map(e=>e.currentSrc), bgm:a.bgm.currentSrc};
  });
  assert.ok(result.voiceUrl.includes("/reslib/audio/zh/"));
  assert.ok(result.fx.some(u=>u.includes("/reslib/audio/")));
  console.log("PASS  active timeline with simultaneous recording, effects and music",result);
  assert.deepEqual(errors, []);
  await page.goto(origin+"/stories.html");
  await page.click("#perform");
  await page.waitForFunction(()=>{
    const v=document.querySelector("#movie");
    return v.currentTime>.15&&v.videoWidth>0&&!v.paused;
  });
  await page.click("#watch");
  await page.waitForSelector("#pause");
  await observeVoice();
  await page.waitForFunction(()=>{
    const voice=window.playbackHub.current;
    return voice?.audio===610000222 && voice.element.currentTime>0 && !voice.element.paused;
  });
  console.log("PASS  prologue cinematic and recording 610000222");
  await page.goto(origin+"/character.html?id=3161");
  await observeVoice();
  await page.waitForSelector(".profile-dialogue .voice-row");
  assert.equal(await page.locator(".profile-dialogue .voice-row").count(),17);
  await page.waitForSelector("#motionChips button");
  assert.equal(await page.locator("#motionChips button").count(),14);
  await page.locator(".profile-dialogue .voice-row").first().click();
  await page.waitForFunction(()=>window.playbackHub.current?.element.currentTime>.1);
  console.log("PASS  Aisling story model, 14 motions and playback from 17 lines");
  assert.deepEqual(errors, []);
  if (process.env.NINEPETS_TEST_URL) process.exitCode=0;
  else {
    // Use a clean site with no network reslib mount. Persist ZIPs, then reload.
    await page.route("**/reslib/**", route=>route.fulfill({status:404}));
    await page.goto(origin+"/character.html?id=3066&skin=306601");
    await page.evaluate(async()=> (await import("./js/reslib.js")).openMediaPacks());
    const packs=["core","battle"].map(g=>path.join(root,"release-assets","assets-media-v2","9pets-"+g+"-01.zip"));
    await page.locator("dialog[open] input[accept='.zip']").setInputFiles(packs);
    await page.waitForFunction(()=>/已保存|Saved/.test(document.querySelector("dialog[open]").textContent));
    await page.reload();
    await page.locator("#voiceSettings button").click();
    const played=await page.evaluate(async()=>{
      const {audioHub:a}=await import("./js/audio-hub.js");
      await a.loadResAudio();
      if (!a.hasEvent(4306621) || a.hasEvent(1306601)) return false;
      await a.playEvent(4306621);
      return a.current?.element.currentSrc.startsWith("blob:") && a.current.element.duration>0;
    });
    assert.equal(played,true);
    console.log("PASS  release ZIPs, persistence, offline playback and partial pack detection");
  }
} finally { await browser.close(); }
