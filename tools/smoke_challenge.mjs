// Exercise the static simulator with local files only, including imported rosters.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {existsSync} from "node:fs";
const root = fileURLToPath(new URL("../", import.meta.url));
const docs = path.join(root, "docs");
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps/live2d-render");
const {chromium} = createRequire(path.resolve(deps,"package.json"))("playwright");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({locale:"zh-CN",viewport:{width:1440,height:960}});
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on("pageerror", e => { console.error(e); errors.push(e.message); });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = path.join(docs, decodeURIComponent(url.pathname));
    if (url.origin === "http://localhost" && file.startsWith(docs + path.sep) && existsSync(file)) {
      return route.fulfill({path:file});
    }
    return route.abort();
  });
  await page.goto("http://localhost/simulator.html", {waitUntil:"domcontentloaded"});
  const cfg=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("ninepets-battle-config-v1")));
  const click = selector => page.locator(selector).first().click();
  const roster = ["3066","3004","3155"].map((charId,i)=>({charId,insight:2,level:20+i,portray:i,resonance:8}));
  const upload = data => page.setInputFiles("#accountRoster [type=file]", {name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
  await page.waitForSelector(".res-board");
  await upload(roster.slice(0,2));
  await page.waitForSelector("#rosterWarning:not(:empty)");
  assert.ok(await page.isDisabled("#launchBattleBtn"));
  await upload(roster);
  await page.waitForSelector("#squadSize4Btn:disabled");
  assert.equal(await page.locator(".form-wave-card").count(),3);
  assert.equal((await cfg()).slots.find(s=>s.charId==="3066").level,20);
  await click(".js-insp-swap");
  assert.equal(await page.locator("#pickerGrid > button").count(),3);
  await click("#pickerCloseBtn");
  await click("[data-mode=bulletin]");
  assert.equal((await cfg()).scenario.stage,"era");
  assert.ok(await page.isDisabled("#scenarioRules .btn"));
  await click("[data-stage-id=myth]");
  assert.equal((await cfg()).enemySlots[0],"m_670410");
  await click("[data-stage-id=hunger]");
  assert.equal((await cfg()).enemySlots[0],"m_620409");
  await click("[data-stage-id=custom]");
  await click("#scenarioRules summary");
  await page.locator('[name=concealment]').fill("81");
  await page.locator('[name=concealment]').press("Tab");
  await click("[data-mode=standard]");
  await click("[data-mode=bulletin]");
  assert.equal(await page.inputValue('[name=concealment]'),"81");
  await click("[data-wstab=analytics]");
  await click("[data-iter='300']");
  await page.waitForSelector("#challengeResult:not(:empty)");
  assert.ok((await page.textContent("#challengeResult")).match(/首领|Boss/));
  await click("[data-wstab=optimizer]");
  await page.uncheck("#optRequireSustain");
  await click("#runOptBtn");
  await click(".js-apply-opt");
  const applied = (await cfg()).slots;
  for (const original of roster) {
    const slot = applied.find(s=>s.charId===original.charId);
    for (const [key,val] of Object.entries(original)) assert.equal(slot[key],val);
  }
  await click("[data-mode=flashback]");
  await click("[data-wstab=training]");
  await click(".training-row button");
  assert.ok(await page.isVisible("#formationBench"));
  await click("[data-clear]");
  if (process.argv[2]) await page.setInputFiles("#accountRoster [type=file]", process.argv[2]);
  await click("[data-stage-id=trauma3]");
  assert.equal((await cfg()).enemyOverrides.hp,14105700);
  assert.deepEqual((await cfg()).enemySlots,["m_620166","m_620169"]);
  await click("[data-stage-id=trauma2]");
  await click("#scenarioRules .btn");
  assert.deepEqual((await cfg()).slots.map(s=>s.charId),["3141","3039","3053","3117"]);
  await click("#squadSize4Btn");
  await click("[data-wstab=optimizer]");
  if (process.argv[2]) await page.check("#optOnlyI3");
  await click("#runThreeBtn");
  await page.waitForSelector("#optResults .opt-card:nth-child(3)");
  const names = await page.locator(".opt-member-chip").allTextContents();
  assert.equal(new Set(names.map(s=>s.trim())).size,12);
  await page.locator(".js-apply-opt").nth(2).click();
  assert.equal((await cfg()).scenario.stage,"trauma3");
  await click("[data-wstab=analytics]");
  await page.waitForFunction(()=>/满星|full clears/.test(document.querySelector("#challengeResult").textContent));
  await page.setViewportSize({width:390,height:844});
  for (const tab of ["analytics","squad","training","optimizer"]) {
    await click("[data-wstab="+tab+"]");
    assert.ok(await page.evaluate(()=>document.body.scrollWidth <= innerWidth),tab+" mobile overflow");
    if (process.env.NINEPETS_SCREENSHOTS) {
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,tab+"-challenge.png")});
    }
  }
  assert.deepEqual(errors,[]);
  console.log("PASS roster filtering, imported builds, challenge scores, training, three teams, mobile");
} finally { await browser.close(); }
