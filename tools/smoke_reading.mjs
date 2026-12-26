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
 const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
 const errors=[];
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 page.on('response',r=>{if(r.status()>=400&&r.url().startsWith(origin+'/reslib/'))console.log(r.status(),r.url())});
 const shot=async name=>{
   if(process.env.NINEPETS_SCREENSHOTS)await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+'.png')});
 };
 const enter=async url=>{
   await page.goto(origin+url,{waitUntil:'domcontentloaded'});
   await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
 };
 const hq=async()=>{
    await page.waitForFunction(()=>hub.current?.element.currentTime>.06);
    console.log(await page.evaluate(()=>[hub.current.clip.lang,hub.current.element.currentSrc.split('/').pop(),hub.current.element.currentTime,hub.current.element.duration]));
    assert.ok(await page.evaluate(()=>hub.current.element.hq));
 };
 if(process.argv.includes('--subtitles')){
   for(const [id,pattern,source] of [
     [306612,/Zone C/,/Story Compendium/],
     [101401,/1935/,/game data/],
     [204106,/不。/,/Chinese original/],
     [100001,/raining/,/^$/]
   ]){
     await enter('/stories.html?story='+id);
     await page.waitForSelector('#startSound');
     assert.match(await page.textContent('#text'),pattern);
     assert.match(await page.textContent('#translationNote'),source);
     await page.selectOption('#subtitles','zh');
     assert.match(await page.textContent('#text'),/[\u4e00-\u9fff]/);
     assert.equal(await page.textContent('#translationNote'),'');
     await page.selectOption('#subtitles','');
     assert.match(await page.textContent('#text'),pattern);
     await page.setViewportSize({width:390,height:844});
   }
   assert.deepEqual(errors,[]);
   console.log('PASS Global subtitles, transcript, bundled EN and Chinese fallback');
 }else{
 await enter('/character.html?id=3162');
 await page.waitForSelector('.profile-intro');
 assert.match(await page.textContent('.profile-intro'),/apprentice/);
 assert.match(await page.textContent('#profileSkills'),/Cape Town/);
 await page.waitForSelector('.voice-row[data-audio]',{state:'attached'});
 await page.locator('.voice-row[data-audio]').first().click();
 await hq();
 await shot('hq-ogail');
 await page.evaluate(()=>hub.stopVoice());
 await page.click('#langToggle');
 await page.waitForFunction(()=>document.querySelector('.profile-intro').textContent.includes('学徒'));
 await page.click('#langToggle');
 await enter('/stories.html?birthday=3162');
 await page.click('#readStory');
 assert.match(await page.textContent('#text'),/Ògail/);
 await page.click('#forward');
 assert.match(await page.textContent('#text'),/garden/);
 await page.click('#close');
 await enter('/stories.html?story=306612');
 await page.waitForSelector('#startSound');
 console.log(await page.textContent('#text'));
 assert.match(await page.textContent('#text'),/Zone C/);
 assert.match(await page.textContent('#translationNote'),/Story Compendium/);
 await page.evaluate(()=>{
    const play=hub.playEvent.bind(hub), start=performance.now();
    window.trace=[];
    hub.playEvent=(id,options)=>{trace.push([id,(performance.now()-start)/1000]);return play(id,options)};
 });
 await page.click('#startSound');
 await page.waitForSelector("#sceneCard");
 await page.waitForTimeout(1250);
 await shot("hq-card");
 await page.waitForFunction(()=>hub.current?.element.currentTime>.02,null,{timeout:45000});
 await hq();
 await shot('hq-dialogue');
 await page.click('#close');
 await page.waitForFunction(()=>!hub.current&&!hub.bgm&&hub.effects.size===0,null,{timeout:2000});
 const trace=await page.evaluate(()=>window.trace);
 console.log(trace);
 for(const [id,at] of [[520058,0],[500484,10.93],[500482,17.93]]){
   assert.ok(trace.some(([audio,t])=>audio===id && Math.abs(t-at)<1.2));
 }
 await enter("/stories.html?story=100001");
 await page.click("#startSound");
 await page.waitForFunction(()=>document.querySelector("#movie").currentTime>.1);
 await page.click("#watch");
 await hq();
 await page.click("#close");
 await page.setViewportSize({width:390,height:844});
 await enter("/stories.html?story=306612");
 await page.waitForSelector("#startSound");
 await page.selectOption("#subtitles","zh");
 assert.match(await page.textContent("#text"),/特别展区/);
 await page.selectOption("#subtitles","");
 assert.match(await page.textContent("#text"),/Zone C/);
 await page.click("#startSound");
 await page.waitForSelector("#sceneCard");
 await page.click("#forward");
 await page.waitForSelector("#sceneCard",{state:"hidden"});
 await hq();
 await shot('hq-mobile');
 assert.deepEqual(errors,[]);
 console.log('PASS reading edition, HQ, playback cleanup');
 }
}finally{await browser.close()}
