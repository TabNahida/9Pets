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
 const page=await browser.newPage({locale:"zh-CN",hasTouch:true,isMobile:true,deviceScaleFactor:3,viewport:{width:390,height:844}});
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on("response",r=>{if(r.status()>=400 && r.url().includes('/reslib/'))errors.push(r.status()+" "+r.url())});
 const shot=async name=>{
   if(process.env.NINEPETS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+'.png'),scale:'css'});
 };
 const load=async query=>{
   await page.goto(origin+'/character.html?'+query,{waitUntil:"domcontentloaded"});
   await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
   await page.waitForSelector('#motionChips button',{state:"attached"});
 };
 const check=async (selector='#stageViewport canvas')=>{
   const c=await page.locator(selector).evaluate(c=>[c.width,c.height,c.clientWidth,c.clientHeight]);
   console.log('buffer',c);
   assert.ok(c[0]>=c[2]*1.49 && c[1]>=c[3]*1.49);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 };
 await load("id=3162");
 await check();
 await page.click('.skin-item:nth-child(2)');
 await page.waitForSelector('#motionChips button');
 assert.equal(await page.textContent('#selectedGarment'),'童年的呼吸');
 assert.match(await page.textContent('.dl-meta >> nth=0'),/9Pets-Live2D-Ogail-Her-Sprouting-Years-316202/);
 assert.ok(await page.locator('.skin-item img').first().evaluate(el=>el.clientWidth===el.parentElement.clientWidth));
 await page.evaluate(()=>window.scrollTo(0,0));
 await shot("wardrobe-phone");
 const canvas=page.locator('#stageViewport canvas');
 const rect=await canvas.boundingBox(), x=rect.x+rect.width/2, y=rect.y+rect.height/2;
 await page.mouse.move(x,y);
 await page.mouse.down();
 await page.mouse.move(x+64,y,{steps:4});
 await page.mouse.up();
 await page.waitForTimeout(240);
 await shot('wardrobe-drag');
 await page.click('#resetViewBtn');
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,gap)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:gap?[{id:0,x:x-gap,y},{id:1,x:x+gap,y}]:[]});
 await touch('touchStart',55);
 await touch('touchMove',76);
 await touch('touchMove',96);
 await touch('touchEnd');
 await page.waitForTimeout(300);
 await shot("wardrobe-zoom");
 assert.ok(await page.evaluate(()=>!hub.current));
 await page.click('#zoomOut');
 await page.click('#resetViewBtn');
 for (const i of [2,3]) {
   await page.click('#modeTabs button:nth-child('+i+')');
   await page.waitForSelector('#motionChips button');
   await check();
   await page.waitForTimeout(250);
   await shot("wardrobe-sd"+i);
 }
 await load("id=3136&skin=313603");
 await check();
 await shot("wardrobe-standing");
 if (process.env.NINEPETS_ALL_RIGS) {
   for (const sid of ["312505","313603","314203","315603","315703","316101","316102","316201","316202","316701","316702"]) {
     await load("id="+sid.slice(0,4)+"&skin="+sid+"&mode=room");
     await page.click('#modeTabs button:nth-child(3)');
     await page.waitForSelector('#motionChips button');
     console.log("Room and fight",sid);
   }
 }
 await load("id=3162&skin=316202&companion=1");
 await page.waitForSelector('#petTap option[value="1316237"]',{state:'attached'});
 await page.click('#petBar summary');
 await page.selectOption('#petTap','1316237');
 const playing=()=>page.waitForFunction(()=>hub.current?.audio===1316237 && hub.current?.element.currentTime>0);
 await playing();
 await shot("pet-settings");
 await page.reload({waitUntil:"domcontentloaded"});
 await page.evaluate(async()=>{window.hub=(await import("./js/audio-hub.js")).audioHub});
 await page.waitForSelector('#motionChips button',{state:"attached"});
 await page.waitForFunction(()=>document.querySelector('#petTap').value==='1316237');
 await canvas.tap();
 await playing();
 await page.evaluate(()=>hub.stopVoice());
 await page.mouse.move(145,390);
 await page.mouse.down();
 await page.mouse.move(202,409,{steps:5});
 await page.mouse.up();
 await page.waitForFunction(()=>hub.current?.element.currentTime>0);
 assert.equal(await page.evaluate(()=>hub.current.skinId),"316202");
 await page.click('#petMute');
 await canvas.tap();
 await page.waitForTimeout(250);
 assert.ok(await page.evaluate(()=>!hub.current));
 await load('id=3162&embed=1');
 await canvas.tap();
 assert.ok(await page.evaluate(()=>!hub.current && document.getElementById('petBar').hidden));
 console.log('PASS wardrobe, zoom gestures, SD, pet binding, mute, silent OBS');
 assert.deepEqual(errors,[]);
} finally { await browser.close(); }
