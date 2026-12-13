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
  await page.goto(origin+"/", {waitUntil:"domcontentloaded"});
  const cards = page.locator("#charGrid > .char-card");
  await page.waitForFunction(() => document.querySelectorAll("#charGrid > .char-card").length === Number(document.querySelector("#statChars").textContent));
  assert.equal(await page.locator(".profile-strip").count(),0);
  assert.equal(await page.locator('.char-card[data-id="3999"],.char-card[data-id="9998"]').count(),0);
  assert.equal(await page.locator('.char-card[data-id="3028"]').count(),1);
  for (const width of [1500,390]) {
    await page.setViewportSize({width,height:1060});
    const row = await cards.evaluateAll(async (nodes,count) => {
      await document.fonts.ready;
      const cards = nodes.slice(0,count);
      await Promise.all(cards.map(el => el.querySelector(".card-media img").decode()));
      return cards.map(el => {
        const img = el.querySelector(".card-media img");
        return [el.dataset.id,el.offsetWidth,el.offsetHeight,el.offsetTop,img.naturalWidth,img.naturalHeight];
      });
    },6);
    console.log(width,JSON.stringify(row));
    assert.deepEqual(row.slice(0,3).map(r=>r[0]),["3161","3162","3167"]);
    assert.ok(row.slice(0,3).every(r=>r[5]>r[4]));
    assert.ok(row.every(r=>Math.abs(r[1]-row[0][1])<=1 && Math.abs(r[2]-row[0][2])<=1));
    assert.equal(row.filter(r=>r[3]===row[0][3]).length,width===1500?6:2);
    if (process.env.NINEPETS_SCREENSHOTS) {
      await page.evaluate(()=>document.querySelector("#charGrid").scrollIntoView({behavior:"instant"}));
      await page.screenshot({path:path.join(process.env.NINEPETS_SCREENSHOTS,"grid-"+width+".png"),clip:{x:0,y:0,width,height:width===1500?460:1010}});
    }
  }
  for (const query of ["apple","3999","残留影像"]) {
    await page.fill("#searchInput",query);
    await page.waitForFunction(()=>document.querySelectorAll("#charGrid > .char-card").length===1);
    assert.equal(await cards.first().getAttribute("data-id"),"3028");
    assert.match(await cards.first().locator(".garment-count").textContent(),/4/);
  }
  await page.click("#langToggle");
  await page.selectOption("#sortSelect","id");
  assert.equal(await cards.count(),1);
  assert.equal(await cards.first().getAttribute("href"),"character.html?id=3028");
  assert.deepEqual(errors,[]);
  console.log("PASS unified portraits, APPLe and alias search");
} finally { await browser.close(); }
