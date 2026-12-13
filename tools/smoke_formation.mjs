// Regression checks for the archive's single grid and shared records.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import path from "node:path";
const root = fileURLToPath(new URL("../",import.meta.url));
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root,".deps","live2d-render");
const {chromium} = createRequire(path.resolve(deps,"package.json"))("playwright");
if (process.platform==="win32") process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(homedir(),"AppData","Local","ms-playwright");
const origin = process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({locale:"en-US",viewport:{width:1500,height:1060}});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  page.on('console',msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,110))});
  const key="ninepets-battle-config-v1";
  const cfg=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const shot=async name=>{
    if (process.env.NINEPETS_SCREENSHOTS) await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,name+".png")});
  };
  await page.goto(origin+"/simulator.html",{waitUntil:"domcontentloaded"});
  await page.waitForSelector(".res-board");
  const members=(await cfg()).slots;
  assert.deepEqual(members.map(m=>m.charId),["3155","3066","3146","3159"]);
  assert.equal(members[1].euphoriaLevel,4);
  await page.click("#langToggle");
  await page.locator("#formationBench .form-wave-card").nth(1).click();
  await page.evaluate(async()=>{await document.fonts.ready});
  await shot("team");
  const stat=()=>page.locator(".slot-stats-bar").textContent();
  const full=await stat();
  await page.click("[data-action=clear]");
  const empty=await stat();
  assert.notEqual(empty,full);
  await page.click("[data-piece='62']");
  await page.click("[data-action=rotate]");
  await page.click("[data-cell='48']");
  assert.equal((await cfg()).slots[1].resTiles.length,0);
  await page.click("[data-cell='0']");
  assert.equal(await page.locator(".res-board .filled").count(),5);
  assert.notEqual(await stat(),empty);
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#formationBench .form-wave-card").nth(1).click();
  assert.equal(await page.locator(".res-board .filled").count(),5);
  await page.click("[data-cell='1']");
  await page.click("[data-action=remove]");
  assert.equal(await stat(),empty);
  await page.click("[data-action=auto]");
  assert.equal(await stat(),full);
  await page.locator(".res-head select").selectOption("5");
  assert.equal(await page.locator(".res-board button").count(),25);
  for (const btn of await page.locator(".preset-btn").all()) {
    await btn.click();
    assert.equal(await page.locator(".form-wave-card").count(),4);
  }
  await page.locator(".preset-btn").first().click();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.scrollTo(0,0));
  await shot("team-phone");
  await page.locator(".resonance-panel").scrollIntoViewIfNeeded();
  await shot("board-phone");
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);
  console.log("PASS presets, Euphoria 37, placement, stats, save, remove, reset, level and mobile");
} finally { await browser.close(); }
