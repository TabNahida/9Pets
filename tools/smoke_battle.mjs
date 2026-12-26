// Run with node tools/smoke_battle.mjs. Uses local models, a generated tone and an isolated browser.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = path.join(root, "docs");
const models = path.join(root, "dist", "canonical");
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const cache = path.join(homedir(), "AppData", "Local", "ms-playwright");
if (process.platform === "win32" && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
const origin = "http://127.0.0.1:9127";
const config = {
  slots: ["3066", "3079", "3007"].map(charId => ({ charId, skinId: charId + "01" })),
  enemySlots: ["enemy_dummy_single", "enemy_dummy_aoe"],
  turns: 3, enemyAttacks: true, seed: 1999,
};
const clips = config.slots.flatMap(({ charId, skinId }) => [2, 3, 6].map(type => ({
  heroId: Number(charId), skinId: Number(skinId), type, audio: Number(charId) * 100 + type,
  file: "cue.wav", subtitle: "test-" + charId + "-" + type,
})));

// Replay must retain the chosen line even when more than one clip matches.
clips.push({ ...clips[1], audio:987655, subtitle:"test-3066-3-b" });

function json(value) {
  return { name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) };
}

function tone() {
  const rate = 16000;
  const size = rate * 2;
  const pcm = Buffer.alloc(44 + size);
  pcm.write("RIFF", 0);
  pcm.writeUInt32LE(size + 36, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24);
  pcm.writeUInt32LE(rate * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(size, 40);
  for (let n = 0; n < rate; n++) {
    pcm.writeInt16LE(Math.round(1800 * Math.sin(2 * Math.PI * 440 * n / rate)), 44 + n * 2);
  }
  return { name: "cue.wav", mimeType: "audio/wav", buffer: pcm };
}

async function checkBattle(context) {
  const errors = [];
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push("Blocked external request: " + url.origin);
      return route.abort();
    }
    if (url.pathname === '/reslib/events.json') return route.fulfill({json:{events:{}}});
    if (url.pathname.startsWith("/reslib/")) {
      const rel = decodeURIComponent(url.pathname.slice(8));
      const dir = rel.startsWith("audio/") ? path.join(root,"assets","audio-extracted") : path.join(root,"dist","reslib");
      const asset = path.resolve(dir,rel.replace(/^audio\//,""));
      return asset.startsWith(dir + path.sep) && existsSync(asset)
        ? route.fulfill({path:asset}) : route.fulfill({status:404});
    }
    const base = url.pathname.startsWith("/models/") ? models : docs;
    const file = path.join(base, decodeURIComponent(url.pathname.replace(/^\/models\//, "/")));
    if (!file.startsWith(base + path.sep) || !existsSync(file)) {
      errors.push("Missing local file: " + file);
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(cfg => localStorage.setItem("ninepets-battle-config-v1", JSON.stringify(cfg)), config);
  await page.goto(origin + "/battle.html");
  const cards = page.locator("#handCardsRow button");
  await cards.first().waitFor();
  assert.deepEqual(errors, []);
  assert.match(await page.textContent("#arenaStageStatus"), /2\/2.*3\/3/);
  const hand = () => cards.evaluateAll(nodes => nodes.map(n => [n.querySelector(".r1999-card-title").textContent, n.className]));
  const initial = await hand();
  const energy = () => page.textContent("#tuningEnergyBadge");
  assert.equal(await page.isDisabled("#actTurnBtn"), true);
  assert.equal(await page.isChecked("#autoOnFullAp"), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#turnHint").filter({ hasText: /滑动|Swipe/ }).waitFor();
  await page.locator(".unit-target").nth(1).click();
  assert.equal(await page.locator(".unit-target").nth(1).getAttribute("aria-pressed"), "true");
  await cards.last().click();
  assert.match(await page.textContent("#turnHint"), /撤回|undo/);
  await page.click("#undoQueueBtn");
  assert.deepEqual(await hand(), initial);
  await page.click("#moveModeBtn");
  await cards.first().click();
  await page.keyboard.press("Escape");
  assert.equal(await page.getAttribute("#moveModeBtn", "aria-pressed"), "false");
  await page.click("#autoQueueBtn");
  assert.equal(await page.locator("#apSlotsRow button").count(), 3);
  await page.waitForTimeout(850); // Wait beyond the opt-in 700ms auto-action delay.
  assert.equal(await page.isEnabled("#actTurnBtn"), true);
  await page.click("#undoQueueBtn");
  assert.equal(await page.locator("#apSlotsRow button").count(), 2);
  await page.click("#restartBattleBtn");
  assert.ok(await page.locator(".audio-caption").isHidden());
  assert.ok(await page.evaluate(async () => {
    const { audioHub } = await import("./js/audio-hub.js");
    const ok = await audioHub.cue({heroId:"3066",skinId:"306601",type:3,battleEvent:{skillNameZh:"曲线映射"}});
    return !ok && !audioHub.current;
  }));
  await page.click("#settingsToggleBtn");
  await page.check("#autoOnFullAp");
  await page.keyboard.press("Escape");
  await page.click("#autoQueueBtn");
  await page.locator("body.is-executing").waitFor();
  await page.click("#restartBattleBtn");
  await page.click("#settingsToggleBtn");
  await page.uncheck("#autoOnFullAp");
  await page.click("#settingsToggleBtn");
  await page.setViewportSize({ width: 1366, height: 850 });
  assert.deepEqual(await hand(), initial);
  console.log("PASS  narrow layout, enemy targeting, hints, manual confirmation, optional auto-action, mid-action restart");
  await page.click("#tuningRerollBtn");
  assert.equal(await energy(), "25");
  assert.notDeepEqual(await hand(), initial);
  await page.click("#restartBattleBtn");
  assert.deepEqual(await hand(), initial);
  await page.click("#tuningRankUpBtn");
  assert.equal(await energy(), "0");
  assert.match((await hand())[0][1], /rank-2/);
  await page.click("#restartBattleBtn");
  await page.click("#moveModeBtn");
  await cards.nth(0).click();
  await cards.nth(1).click();
  assert.equal(await energy(), "65");
  await page.click("#apSlotsRow .filled");
  assert.equal(await energy(), "50");
  assert.deepEqual(await hand(), initial);
  const attack = cards.filter({ hasText: "曲线映射" });
  await attack.click();
  await page.click("#undoQueueBtn");
  assert.equal(await energy(), "50");
  assert.deepEqual(await hand(), initial);
  console.log("PASS  5 local Spine models, seed, reroll, upgrade, undo move and undo card");

  await page.click("#settingsToggleBtn");
  await page.click(".timing-settings summary");
  await page.setInputFiles("#battleTimings", json({ 30660121: { durationMs: 1700, launchMs: 500, impactMs: 800, voiceMs: 80 } }));
  await page.locator("#timingStatus").filter({ hasText: /1/ }).waitFor();
  await page.click("#battleAudio button");
  await page.setInputFiles(".audio-dialog input[type=file]", [tone(), json({ clips })]);
  await page.locator(".audio-dialog [role=status]").filter({ hasText: /10/ }).waitFor();
  await page.click(".audio-dialog form button");
  await page.evaluate(async () => {
    const { audioHub } = await import("./js/audio-hub.js");
    window.trace = { voices: [], hits: [] };
    audioHub.on("voice", v => window.trace.voices.push({
      type: v.type, heroId: v.heroId, skinId: v.skinId, playing: !v.element.paused,
      caption: document.querySelector(".audio-caption").textContent,
    }));
    // Observe what the browser displays at each impact, including changes to individual HP bars.
    new MutationObserver(records => {
      const floats = records.flatMap(r => [...r.addedNodes]).filter(n => n.classList?.contains("float-dmg"));
      if (floats.length) window.trace.hits.push({
        skill: document.querySelector("#calloutName").textContent,
        floats: floats.map(el => el.textContent),
        health: [...document.querySelectorAll(".js-hp-txt")].map(el => el.textContent),
        damage: document.querySelector("#liveDmgCounter").textContent,
      });
    }).observe(document.querySelector("#battleFxLayer"), { childList: true });
  });
  await page.click("#restartBattleBtn");
  await page.waitForFunction(() => window.trace.voices.length === 1);
  const intro = await page.evaluate(() => window.trace.voices.shift());
  assert.deepEqual(intro, { type: 2, heroId: "3066", skinId: "306601", playing: true, caption: "test-3066-2" });
  await page.click("#speedCycleBtn");
  await attack.click();
  await page.waitForFunction(() => window.trace.voices.length === 1);
  const selected = await page.evaluate(() => window.trace.voices.shift());
  assert.equal(selected.type, 3);
  assert.equal(selected.heroId, "3066");
  assert.ok(selected.playing);
  await page.click("#actTurnBtn");
  await page.locator("body.is-executing").waitFor();
  await page.locator("#arenaTurnBadge").filter({ hasText: "2/3" }).waitFor();
  const live = await page.evaluate(() => window.trace);
  assert.deepEqual(live.voices.map(v => v.type), [3, 6, 6]);
  assert.ok(live.voices.every(v => v.playing && v.caption.startsWith("test-" + v.heroId + "-" + v.type)));
  assert.equal(live.hits[0].skill, "曲线映射");
  assert.equal(live.hits[0].floats.length, 2);
  assert.notEqual(live.hits[0].floats[0], live.hits[0].floats[1]);
  assert.equal(live.hits.length, 3);
  const log = () => page.locator("#battleLog .log-row").allTextContents();
  const recorded = await log();
  assert.equal(recorded.length, 3);
  const nextHand = await hand();
  console.log("PASS  timing import, entrance, cast, two target hits, enemy actions, hurt voices and captions");

  await page.click("#modeTogglePill");
  assert.match(await page.textContent("#replaySource"), /本局回放|Your battle/);
  assert.equal(await page.textContent("#replayProgress"), "0 / 3");
  assert.deepEqual(await log(), recorded);
  await page.click("#stepDemoBtn");
  assert.equal(await page.textContent("#replayProgress"), "1 / 3");
  await page.click("#logDrawerToggleBtn");
  await page.locator("#battleLog .log-row").nth(2).click();
  assert.equal(await page.getAttribute("#logDrawerToggleBtn", "aria-expanded"), "false");
  assert.equal(await page.textContent("#replayProgress"), "3 / 3");
  assert.equal(await page.isDisabled("#stepDemoBtn"), true);
  await page.click("#resetDemoBtn");
  assert.equal(await page.textContent("#replayProgress"), "0 / 3");
  await page.evaluate(() => { window.trace = { voices: [], hits: [] }; });
  await page.click("#playDemoBtn");
  await page.waitForFunction(() => window.trace.hits.length === 3 && window.trace.voices.length === 3);
  const replay = await page.evaluate(() => window.trace);
  assert.deepEqual(replay, live);
  await page.click("#modeTogglePill");
  assert.equal(await page.textContent("#arenaTurnBadge"), "Round: 2/3");
  assert.deepEqual(await hand(), nextHand);
  assert.deepEqual(await log(), recorded);
  assert.deepEqual(errors, []);
  console.log("PASS  manual turn replay matches each HP update, damage, floating numbers, log and voice; return preserves hand");

  await page.click("#speedCycleBtn");
  for (let turn = 2; turn <= config.turns; turn++) {
    await cards.first().click();
    await page.click("#actTurnBtn");
    if (turn === config.turns) await page.locator("#battleResultOverlay.open").waitFor();
    else await page.locator("#arenaTurnBadge").filter({ hasText: `${turn + 1}/${config.turns}` }).waitFor();
  }
  const results = await page.textContent("#resultSummaryLine");
  await page.click("#resultReplayBtn");
  await page.click("#playDemoBtn");
  assert.equal(await page.getAttribute("#playDemoBtn", "aria-pressed"), "false");
  await page.click("#modeTogglePill");
  await page.locator("#battleResultOverlay.open").waitFor();
  assert.equal(await page.textContent("#resultSummaryLine"), results);
  await page.click("#resultAgainBtn");
  assert.deepEqual(await hand(), initial);
  assert.deepEqual(errors, []);
  console.log("PASS  replay seek, progress, pause, return to results and restart");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + "/battle.html?mode=showcase");
  await page.locator("#replaySource").filter({ hasText: /演出精选|Highlights/ }).waitFor();
  await page.locator("#nextRitual").waitFor();
  await page.click("#resetDemoBtn");
  await page.click("#playDemoBtn");
  await page.click("#playDemoBtn");
  await page.locator("#battleViewport.shot-paused.in-shot:not(.at-contact)").waitFor();
  const before = await page.textContent("#liveDmgCounter");
  await page.waitForTimeout(1700);
  assert.equal(await page.textContent("#liveDmgCounter"), before);
  assert.equal(await page.textContent("#replayProgress"), "1 / 7");
  await page.click("#playDemoBtn");
  await page.locator("#battleViewport.at-contact:not(.shot-paused)").waitFor();
  assert.notEqual(await page.textContent("#liveDmgCounter"), before);
  assert.equal(await page.textContent("#replayProgress"), "1 / 7");
  console.log("PASS  pausing before impact freezes the shot and resuming resolves the same action");
  const titles = [];
  for (let i = 0; i < 4; i++) {
    await page.click("#nextRitual");
    const title = page.locator("#battleViewport.in-ultimate .ritual-title strong");
    await title.waitFor();
    titles.push(await title.textContent());
    assert.equal(await page.locator(".battle-depth").count(), 1);
  }
  assert.deepEqual(titles, ["公元七七八年后", "亘古亘今的启示", "数与几何的王国", "公元七七八年后"]);
  const bar = await page.locator("#replayControlsBar").boundingBox();
  assert(bar.x >= 0 && bar.x + bar.width <= 390 && bar.y + bar.height <= 844);
  await page.click("#resetDemoBtn");
  assert.equal(await page.locator(".in-shot, .ritual-title, .float-dmg").count(), 0);
  assert.equal(await page.textContent("#replayProgress"), "0 / 7");
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("ninepets-battle-config-v1"))), config);
  assert.deepEqual(errors, []);
  console.log("PASS  mobile highlights, ultimate seek and wrap, stage cleanup and preserved formation");
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block", viewport: { width: 1366, height: 850 } });
  await checkBattle(context);
  await context.close();
} finally {
  await browser.close();
}
