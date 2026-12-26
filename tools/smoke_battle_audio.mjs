// Run with a local directory holding the deployed events.json and sound.json.gz.
// The browser never leaves this machine. Stall the cold HQ endpoint deliberately
// so success requires the actual OGG fallback while the spell is still on screen.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {createRequire} from "node:module";
import {homedir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const cache=path.join(homedir(),"AppData","Local","ms-playwright");
if (process.platform==="win32" && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH??=cache;
const {chromium}=createRequire(path.join(root,".deps/live2d-render/package.json"))("playwright");
const fixture=path.resolve(process.argv[2] || "dist/edition/reslib");
const origin="http://127.0.0.1:9132";
const browser=await chromium.launch({headless:true,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:960,height:600},locale:"zh-CN"});
  const errors=[];
  let stalled=0;
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{
    localStorage.setItem("ninepets-lang","en");
    localStorage.setItem("9pets-audio-v1",JSON.stringify({music:0,hq:true}));
  });
  await page.route("**/*", async route=>{
    const url=new URL(route.request().url());
    if (url.origin!==origin) {
      if (url.pathname.endsWith(".mp3")) {
        stalled++;
        await new Promise(resolve=>setTimeout(resolve,4000));
      }
      return route.abort().catch(()=>{});
    }
    const rel=decodeURIComponent(url.pathname.slice(1));
    const dirs=rel.startsWith("reslib/")?[fixture,path.join(root,"dist/reslib")]:
      rel.startsWith("models/")?[path.join(root,"dist/canonical")]:[path.join(root,"docs")];
    const key=rel.replace(/^(?:reslib|models)\//,"");
    for (const dir of dirs) {
      const file=path.resolve(dir,key);
      if (file.startsWith(dir+path.sep) && existsSync(file)) return route.fulfill({path:file});
    }
    if (rel.startsWith("reslib/audio/")) errors.push("Missing clip "+rel);
    return route.fulfill({status:404});
  });
  for (const [skin,slot,id,effect] of [
    ["306605","ult","4306631","4306631"], ["314601","s1","431460112","431460111"],
    ["315501","ult","431550133","431550131"], ["314901","ult","431490132","431490131"],
    ["314401","s1","431440112","431440111"], ["314501","s2","431450122","431450121"],
    ["309401","ult","430940132","430940131"], ["303901","ult","1303929","4303931"],
    ["316301","ult","431360332","431360331"], ["307905","s2","430790523","43079052"],
    ["306601","s1","4306611","4306611"], ["312003","ult","431200334","431200332"],
    ["308801","s1","430880113","430880111"], ["312501","s2","431250122","431250121"],
    ["312601","s1","431260113","431260111"], ["316101","s1","431610112","431610111"],
    ["316102","s2","431610122","431610121"], ["316102","ult","431610132","431610131"],
  ]) {
    await page.goto(origin+"/battle.html?mode=skills&hero="+skin.slice(0,4)+"&skin="+skin);
    await page.waitForSelector(".reel-skills");
    await page.evaluate(async ()=>{
      const {audioHub}=await import("./js/audio-hub.js");
      window.starts=[];
      window.hub=audioHub;
      audioHub.on("voice",v=>starts.push([String(v.audio),v.clip.path,performance.now(),v.heroId,v.skinId]));
      document.querySelector(".reel-skills").addEventListener("click",()=>{
        starts.length=0;
        window.at=performance.now();
      },true);
    });
    await page.click('.reel-skills [data-slot="'+slot+'"]');
    await page.waitForFunction(([id,effect])=>starts.some(v=>v[0]===id) &&
      [...hub.effects].some(e=>String(e.eventId).startsWith(effect)&&e.currentTime>0&&!e.paused),
      [id,effect],{timeout:6500});
    const [voice,clip,t,actor,outfit]=await page.evaluate(()=>{
      const [id,path,time,actor,outfit]=starts[0];
      return [id,path,Math.round(time-at),actor,outfit];
    });
    assert.equal(voice,id);
    assert.equal(actor,skin.slice(0,4));
    assert.equal(outfit,skin);
    if(skin!=="316301")assert.ok(clip.startsWith("en/"),clip);
    assert.ok(t<3000,"The voice started too late at "+t);
    console.log("PASS",skin,slot,id,t+"ms",clip);
    if (skin==="306601") {
      assert.notEqual(clip,"en/hero3066_skill/659161544.ogg","Follow-up grunt used on a regular cast");
    }
    if (skin==="312003") {
      await page.waitForFunction(()=>[...hub.effects].some(e=>String(e.eventId)==="431200333"&&
        e.currentTime>0&&!e.paused),null,{timeout:8500});
      const [voices,elapsed]=await page.evaluate(()=>[starts.length,performance.now()-at]);
      assert.equal(voices,1,"A second voice interrupted the original cast");
      assert.ok(elapsed>3500,"The release played during the prologue");
      console.log("PASS  split ultimate release",Math.round(elapsed)+"ms");
    }
    if (skin==="306605") {
      await page.evaluate(()=>{ starts.length=0; hub.setVoiceLanguage("ja"); });
      await page.click("#skillChinese");
      await page.waitForFunction(()=>starts.some(([id,path])=>id==="4306631" && path.startsWith("zh/")));
      console.log("PASS  missing Japanese voice, explicit Chinese replay");
    }
  }
  assert.ok(stalled>0);
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
