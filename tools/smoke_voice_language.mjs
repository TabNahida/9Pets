// No local media imports. Runs against pipeline serve or NINEPETS_TEST_URL.
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const deps=process.env.LIVE2D_RENDER_DEPS || path.join(root,".deps","live2d-render");
const {chromium}=createRequire(path.resolve(deps,"package.json"))("playwright");
if(process.platform==="win32") process.env.PLAYWRIGHT_BROWSERS_PATH??=path.join(homedir(),"AppData","Local","ms-playwright");
const origin=process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";
const browser=await chromium.launch({headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--autoplay-policy=user-gesture-required"]});
try {
  const page=await browser.newPage({locale:"en-US",viewport:{width:1366,height:860}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{
    if(r.status()>=400 && r.url().startsWith(origin+"/reslib/")) errors.push(r.status()+" "+r.url());
  });
  page.setDefaultTimeout(30000);
  const enter=async path=>{
    await page.goto(origin+path,{waitUntil:"domcontentloaded"});
    await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
  };
  const capture=async name=>{
    if(process.env.NINEPETS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+".png")});
  };
  const current=async (lang,audio)=>{
    await page.waitForFunction(({lang,audio})=>{
      const a=window.hub.current;
      return a && (!audio || String(a.audio)===String(audio)) && a.clip.lang===lang && !a.element.paused &&
        a.element.currentTime>.02 && (a.element.currentSrc.includes('/audio/'+lang+'/') || a.element.hq && a.element.currentSrc.includes('/assets-sound-v1/'));
    },{lang,audio});
  };
  const select=async (panel,lang)=>{
    await page.click(panel+" .audio-open");
    await page.selectOption(".audio-dialog select",lang);
    await page.click(".audio-dialog form button");
  };

  await enter("/character.html?id=3066&skin=306601&mode=live2d");
  const shop="play_systemvoc_shop3066_1";
  const row='.voice-row[data-audio="'+shop+'"]';
  assert.equal(await page.evaluate(()=>hub.settings.lang),"auto");
  await page.click(row);
  await current("en",shop);
  assert.equal(await page.locator("#voiceLanguages [data-lang=en]").isEnabled(),true);
  await capture("shop-en");
  await page.click("#langToggle");
  await page.waitForFunction(()=>hub.lang==="zh"&&!hub.current);
  await page.click(row);
  await current("zh",shop);
  await page.click("#langToggle");
  await page.click("[data-audio='1306601']");
  await current("en",1306601);
  await page.click("#voiceLanguages [data-lang=zh]");
  await page.click("[data-audio='1306601']");
  await current("zh",1306601);
  assert.equal(await page.locator("html").getAttribute("lang"),"en");
  await enter("/character.html?id=3066");
  assert.equal(await page.evaluate(()=>hub.lang),"zh");
  await select("#voiceSettings","auto");
  assert.equal(await page.evaluate(()=>hub.lang),"en");
  console.log("PASS language follow, shop voice, explicit Chinese, reload and back to automatic");

  await enter("/character.html?id=3004");
  await page.locator("#roleDialogue summary").click();
  await page.locator("#dialogueList [data-audio='610002407']").click();
  await current("en",610002407);
  assert.ok(await page.textContent("#voiceSubtitle"));
  await capture("dialogue-en");
  await enter("/stories.html?story=306612");
  await page.click("#startSound");
  await current("en",7208793);
  await page.click("#close");
  await select("#audioSettings","ja");
  await enter("/stories.html?story=306612");
  await page.waitForSelector("#lineChinese");
  assert.ok(await page.evaluate(()=>!hub.current));
  await capture("no-ja");
  await page.click("#lineChinese");
  await current("zh",7208793);
  await page.click("#close");
  await select("#audioSettings","auto");
  await enter("/stories.html?story=100001");
  await page.click("#startSound");
  await page.waitForFunction(()=>document.getElementById("movie").currentTime>.1);
  await page.click("#watch");
  await current("en",610000222);
  console.log("PASS linked dialogue, Japanese gap, Chinese playback and original English prologue");

  await enter("/battle.html?mode=skills&hero=3066&skin=306601&skill=ult");
  await current("en");
  await capture("battle-en");
  await page.waitForSelector("#skillChinese",{state:"hidden"});
  assert.equal(await page.evaluate(()=>hub.lang),"en");
  console.log("PASS English skill replay");
  await page.evaluate(()=>localStorage.setItem("9pets-audio-v1",JSON.stringify({voice:.65,lang:"zh"})));
  await enter("/character.html?id=3161");
  assert.deepEqual(await page.evaluate(()=>[hub.lang,hub.settings.voice]),["en",.65]);
  await page.locator("#roleDialogue summary").click();
  await page.locator("#dialogueList [data-audio='614001978']").click();
  await current("en",614001978);
  await enter("/character.html?id=3014");
  await page.click("[data-audio='play_hero3014_mainstory_39']");
  await current("en","play_hero3014_mainstory_39");
  await enter("/character.html?id=3003");
  await page.click("#voiceLanguages [data-lang=zh]");
  await page.click("[data-audio='play_plotvoc_hero3003_2389_2']");
  await current("zh","play_plotvoc_hero3003_2389_2");
  console.log("PASS bonus recordings shared with scenes and alternate takes");
  assert.deepEqual(errors,[]);
  console.log("PASS legacy defaults preserve volume, Aisling dialogue follows page");
} finally { await browser.close(); }
