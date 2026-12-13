// Test playback and Cubism loading without a manually imported media pack.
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
try {
 const page=await browser.newPage({locale:"en-US",viewport:{width:1300,height:820}});
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("response",r=>{if(r.status()>=400 && r.url().includes('/reslib/'))errors.push(r.status()+" "+r.url())});
 page.setDefaultTimeout(30000);
 const enter=async skin=>{
   await page.goto(origin+'/character.html?id='+skin.slice(0,4)+'&skin='+skin,{waitUntil:'domcontentloaded'});
   await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
 };
 const capture=async name=>{
   if(process.env.NINEPETS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+".png")});
 };
 const play=async lang=>{
   await page.locator('#voiceLanguages button[data-lang="'+lang+'"]').click();
   const file={ja:"jp",ko:"kr"}[lang]||lang;
   await page.waitForFunction(()=>document.querySelector('#voiceArchive .voice-row:enabled[data-audio^="13"]'));
   await page.locator('#voiceArchive .voice-row:enabled[data-audio^="13"]').first().click();
   await page.waitForFunction(f=>{const a=hub.current?.element;return a?.currentTime>.025 && a.currentSrc.includes('/audio/'+f+'/')},file);
   console.log('Playing',lang,await page.evaluate(()=>hub.current.audio));
   await page.evaluate(()=>hub.stopVoice());
 };
 try {
   for(const skin of ["316101","316102","316201","316202","316701","316702","312505","314203","315603","315703"]){
     await enter(skin);
     await page.waitForSelector('#motionChips button');
     await page.waitForSelector('#exprChips button');
     assert.equal(await page.locator('#stageViewport canvas').count(),1);
     console.log('Cubism',skin,await page.locator('#motionChips button').count(),await page.locator('#exprChips button').count());
     await page.click('#exprChips button');
     await page.locator('#motionChips button').last().click();
     await page.evaluate(()=>window.scrollTo(0,0));
     await capture(skin);
     if(skin.startsWith('316')&&skin.endsWith('01')){await play('en');await play('zh')}
   }
   await enter("314901");
   await play("ja");await play("ko");
   await enter("306601");
   await play("en");
   await page.goto(origin+"/index.html",{waitUntil:"domcontentloaded"});
   await page.waitForSelector('img[src*="cubism42/316101"]');
   await capture('cast42');
   await page.goto(origin+"/stories.html?story=101501",{waitUntil:"domcontentloaded"});
   await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
   await page.click('#startSound');
   await page.waitForFunction(()=>hub.current?.clip?.lang==='en' && hub.current?.element?.currentTime>.02);
   console.log("Chapter 15",await page.evaluate(()=>hub.current.audio));
   await capture('story42');
   assert.deepEqual(errors,[]);
 }catch(e){
   console.log(errors.slice(0,5),await page.locator('#stageOverlay').textContent(),await page.locator('#voiceNotice').textContent());
   await capture('issue');throw e;
 }
} finally {await browser.close()}
