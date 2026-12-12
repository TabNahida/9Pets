// Run with node tools/smoke_voice.mjs after building the local 306601 Live2D model.
// All media, browser state and requests stay in a fresh test context.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = path.join(root, "docs");
const models = path.join(root, "dist", "canonical");
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const browserCache = path.join(homedir(), "AppData", "Local", "ms-playwright");
if (process.platform === "win32" && existsSync(browserCache)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= browserCache;
}
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
const origin = "http://127.0.0.1:9127";
const modelFile = path.join(models, "live2d", "306601", "v1a4_306601_37.model3.json");
assert.ok(existsSync(modelFile), "Missing local fixture " + modelFile);

function makeWave() {
  const rate = 22050;
  const size = 4 * rate * 2;
  const wave = Buffer.alloc(44 + size);
  wave.write("RIFF", 0);
  wave.writeUInt32LE(36 + size, 4);
  wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20); // PCM, mono
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(size, 40);
  for (let n = 0; n < size / 2; n++) {
    wave.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * n / rate) * 2100), 44 + 2 * n);
  }
  return { name: "tone.wav", mimeType: "audio/wav", buffer: wave };
}

function manifest(json) {
  return { name: "test.json", mimeType: "application/json", buffer: Buffer.from(json) };
}

const clips = [
  {
    audio: 1306603, file: "tone.wav", subtitle: "Local test",
    motion: [{ at: 0, name: "b_diantou" }],
    face: [{ at: 0.2, name: "e_kaixin", end: 3 }],
    mouth: [{ at: 0, name: "t_kaixin" }, { at: 2, name: "t_kaixin_bizui" }],
  },
  { audio: 1306604, file: "tone.wav" },
];

async function checkArchive(context) {
  const errors = [];
  const assets = new Set();
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push("External request " + url.origin);
      return route.abort();
    }
    if (/\/(?:callouts|radio|narration)\//.test(url.pathname)) errors.push("Unexpected audio: " + url.pathname);
    if (url.pathname === '/reslib/events.json') return route.fulfill({json:{events:{}}});
    if (['/reslib/story/index.json','/reslib/bonus/index.json'].includes(url.pathname)) return route.fulfill({status:404});
    if (url.pathname.startsWith("/reslib/")) {
      const rel = decodeURIComponent(url.pathname.slice(8));
      const dir = rel.startsWith("audio/") ? path.join(root,"assets","audio-extracted") : path.join(root,"dist","reslib");
      const asset = path.resolve(dir,rel.replace(/^audio\//,""));
      return asset.startsWith(dir + path.sep) && existsSync(asset)
        ? route.fulfill({path:asset}) : route.fulfill({status:404});
    }
    const base = url.pathname.startsWith("/models/") ? models : docs;
    const file = path.join(base, decodeURIComponent(url.pathname.replace(/^\/models\//, "/")));
    if (!file.startsWith(base + path.sep) || !existsSync(file)) return route.fulfill({ status: 404 });
    assets.add(path.basename(file));
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  const capture = async (name) => {
    if (process.env.NINEPETS_SCREENSHOTS) {
      await page.screenshot({path: path.join(process.env.NINEPETS_SCREENSHOTS, name + ".png")});
    }
  };
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => {
    // Shorten only the idle delay. Audio timing and animation frames run in real time.
    const timeout = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 60_000 ? 600 : ms, ...args);
  });
  const playable = page.locator(".voice-row:enabled");
  const settings = page.locator("#voiceSettings button");
  const fileInput = page.locator(".audio-dialog input[type=file]");
  const close = page.locator(".audio-dialog form button");
  const player = page.locator("#voicePlayer");

  await page.goto(origin + "/character.html?id=3066&skin=306601&mode=live2d");
  await page.locator("#voiceCount").filter({hasText:/^0 \/ /}).waitFor();
  assert.equal(await playable.count(), 0);
  assert.equal(await page.locator('[data-i18n="navStories"]').getAttribute("href"), "stories.html?hero=3066");
  assert.ok(await page.locator("#voiceNext").isHidden());
  assert.ok(await page.locator("#voiceTouch").isDisabled());
  assert.ok(await page.locator("#voiceIdle").isDisabled());
  await page.locator("#stageViewport canvas").first().waitFor();
  await page.click("#stageViewport");
  assert.ok(await player.isHidden());
  await capture("character-no-clips");
  await settings.click();
  await fileInput.setInputFiles([makeWave(), manifest(JSON.stringify({ clips }))]);
  await playable.nth(1).waitFor();
  assert.equal(await playable.count(), 2);
  await fileInput.setInputFiles(manifest('{"clips": ['));
  await page.locator('dialog [role=status]').filter({ hasText: /失败|failed/ }).waitFor();
  assert.equal(await playable.count(), 2, "Bad JSON replaced the in-memory library");
  await close.click();

  await page.reload();
  await playable.nth(1).waitFor();
  assert.equal(await playable.count(), 2, "IndexedDB did not retain both clips after reload");
  await page.locator("#motionChips button").first().waitFor();
  await page.click("#voiceNext");
  await player.waitFor();
  await page.click("#voicePause");
  assert.match(await page.locator("#voicePause").textContent(), /继续|Resume/);
  await page.click("#voicePause");
  await page.locator("#voiceSeek").fill("350");
  assert.ok(await page.evaluate(async () => (await import("./js/audio-hub.js")).audioHub.current.element.currentTime > 1));
  await capture("character-local");
  await page.click("#voiceStop");
  await page.selectOption("#voiceType", "13");
  await page.fill("#voiceSearch", "Local");
  assert.equal(await page.locator(".voice-row").count(), 1);
  console.log("PASS  empty library, local import, invalid JSON rollback, reload, search");

  // Observe actual parameter values just before Cubism draws the transient voice pose.
  await page.evaluate(async () => {
    const { ModelStage } = await import("./js/viewer.js");
    const original = ModelStage.prototype.followVoice;
    ModelStage.prototype.followVoice = function (event, ctrl) {
      ModelStage.prototype.followVoice = original;
      const core = this.live2dModel;
      const update = core.model.update;
      const observed = window.voiceProbe = { open: false, face: false, closed: false };
      core.model.update = function () {
        const now = event.element.currentTime;
        const y = core.getParameterValue("ParamMouthOpenY");
        if (now > 0.5 && now < 2 && y > 0.05) observed.open = true;
        if (now > 0.5 && now < 3 && core.getParameterValue("Param2") > 1) observed.face = true;
        if (now > 2.3 && now < 3.8 && y === 0) observed.closed = true;
        if (event.element.ended) core.model.update = update;
        return update.call(this);
      };
      return original.call(this, event, ctrl);
    };
  });

  await playable.click();
  await player.waitFor();
  assert.equal(await page.locator("#voiceSubtitle").textContent(), "Local test");
  await player.waitFor({ state: "hidden" });
  const values = await page.evaluate(() => window.voiceProbe);
  assert.deepEqual(values, { open: true, face: true, closed: true });
  for (const file of ["b_diantou.motion3.json", "e_kaixin.exp3.json", "t_kaixin.motion3.json", "t_kaixin_bizui.motion3.json"]) {
    assert.ok(assets.has(file), "Missing timeline request for " + file);
  }
  console.log("PASS  subtitle, body and face cues, RMS mouth opening, closed-mouth cue, natural end");

  const stage = page.locator("#stageViewport");
  const box = await stage.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 135, box.y + 90);
  await page.mouse.up();
  const isPlaying = () => page.evaluate(async () => !!(await import("./js/audio-hub.js")).audioHub.current);
  assert.equal(await isPlaying(), false, "Dragging triggered a touch voice");
  await page.check("#voiceIdle");
  await player.waitFor();
  assert.match(await page.locator("#voiceTitle").textContent(), /1306604/);
  await page.uncheck("#voiceIdle");
  await page.locator("#voiceStop").click();
  assert.equal(await isPlaying(), false);
  await stage.click();
  await player.waitFor();
  assert.match(await page.locator("#voiceTitle").textContent(), /1306603/);

  await settings.click();
  await page.locator(".audio-dialog input[type=checkbox]").first().uncheck();
  await page.locator("#voiceSubtitle").waitFor({ state: "hidden" });
  const audio = await page.evaluateHandle(async () => (await import("./js/audio-hub.js")).audioHub.current.element);
  const language = page.locator(".audio-dialog select");
  await language.selectOption("en");
  await player.waitFor({ state: "hidden" });
  assert.equal(await audio.evaluate((el) => el.paused && !el.ended), true);
  assert.equal(await isPlaying(), false);
  await page.locator("#voiceCount").filter({ hasText: /^0 \/ / }).waitFor();
  assert.equal(await playable.count(), 0);
  await language.selectOption("zh");
  await close.click();
  await playable.click();
  await player.waitFor();
  await page.locator(".skin-item").nth(1).click();
  assert.equal(await isPlaying(), false);
  assert.equal(await player.isVisible(), false);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log("PASS  drag, idle, touch, stop, captions, voice language switch, garment switch, mobile width");

  await page.goto(origin + "/stories.html?hero=3066");
  await page.locator("#entries button").first().waitFor();
  assert.equal(await page.locator("#entries button").count(), 8);
  assert.equal(await page.locator("#profile").getAttribute("href"), "character.html?id=3066");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator("#entries button").first().click();
  await page.click("#advancedStory summary");
  await page.locator("#template").waitFor();
  await page.click("#import");
  const pack = { stories: [{entry: 191701, lines:[
    {speaker: "Test", heroId:3066, skinId:306601, audio:1306603, text:{zh:"第一行", en:"First"}},
    {speaker: "Reader", text:"Second line"}
  ]}, {entry:305101,lines:[{text:"Entry test"}]}, {storyId:305101,lines:[{text:"Script test"}]}]};
  await page.locator(".audio-dialog input[type=file]").setInputFiles(manifest(JSON.stringify(pack)));
  await page.locator("#entries .ready").waitFor();
  await page.click(".audio-dialog form button");
  await capture("story-archive");
  await page.locator("#entries button").first().click();
  await page.locator("#cast canvas").waitFor();
  assert.equal(await page.locator("#text").textContent(), "第一行");
  assert.equal(await isPlaying(), true, "Voice from the character page not shared with story");
  await page.selectOption("#rate","1.5");
  await page.selectOption("#subtitles","en");
  assert.equal(await page.locator("#text").textContent(),"First");
  assert.equal(await page.locator("#log span").textContent(),"First");
  assert.equal(await isPlaying(),true,"Subtitle change interrupted the voice");
  await page.click("#auto");
  await page.locator("#position").filter({ hasText: "2 / 2" }).waitFor();
  assert.equal(await isPlaying(), false);
  await page.click("#history summary");
  assert.equal(await page.locator("#log button").count(), 2);
  await page.click("#close");
  await page.reload();
  await page.click("#continue");
  assert.equal(await page.locator("#text").textContent(), "Second line");
  assert.equal(await page.locator("#subtitles").inputValue(), "en");
  await page.click("#close");
  await page.click("#sections button:first-child");
  await page.fill("#find","100501");
  assert.equal(await page.locator("#entries button").count(), 1);
  assert.match(await page.locator("#entries").innerText(), /100501/);
  await page.fill("#find","305101");
  for (const [id,text] of [[190901,"Script test"],[305101,"Entry test"]]) {
    await page.locator("#chapters button").nth(id===190901?0:1).click();
    await page.locator("#entries button").first().click();
    assert.equal(await page.locator("#text").textContent(),text);
    await page.click("#close");
  }
  assert.deepEqual(errors, []);
  console.log("PASS  story navigation, import, shared playback, subtitles, history, resume, search, overlapping IDs");
  await page.goto(origin + "/stories.html?birthday=3066");
  await page.click("#readStory");
  await page.locator("#cast canvas").waitFor();
  assert.equal(await page.locator("#position").innerText(),"1 / 5");
  assert.ok(await page.locator("#subtitles").isHidden());
  assert.equal(await isPlaying(),false);
  assert.ok(await page.locator("#pause").isHidden());
  assert.ok(await page.locator("#replay").isHidden());
  await capture("birthday-reader");
  for (const width of [390,320]) {
    await page.setViewportSize({ width, height: width===390?844:640 });
    assert.equal(await page.locator("#reader").evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await capture("birthday-reader-"+width);
  }
  await page.click("#forward");
  assert.equal(await isPlaying(),false);
  assert.equal(await page.locator("#position").innerText(),"2 / 5");
  await page.click("#close");
  await page.locator("#sections button").nth(1).click();
  assert.equal(await page.locator("#find").inputValue(),"");
  assert.ok(await page.locator("#entries button").count());
  await page.fill("#find","100501");
  await page.locator("#sections button").first().click();
  assert.equal(await page.locator("#find").inputValue(),"100501");
  await page.setViewportSize({ width:1280, height:900 });
  await page.goto(origin + "/stories.html?chapter=1");
  await page.click("#readStory");
  assert.ok(await page.locator("#pause").isHidden());
  assert.equal(await isPlaying(),false);
  await page.click("#close");
  await capture("chapter-source");
  await page.locator("#entries button").first().click();
  assert.match(await page.locator("#sources a").last().getAttribute("href"),/100001/);
  await page.fill("#pastedStory","37：第一句 [1306603]\n旁白：第二句");
  await page.click("#readText");
  await page.locator("#cast canvas").waitFor();
  assert.equal(await page.locator("#text").innerText(),"第一句");
  assert.equal(await isPlaying(),true);
  assert.equal(await page.evaluate(async () => (await import("./js/audio-hub.js")).audioHub.current.element.playbackRate),1.5);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#text").innerText(),"第二句");
  await page.reload();
  await page.click("#continue");
  await page.click("#editStory");
  assert.equal(await page.locator("#pastedStory").inputValue(),"37：第一句 [1306603]\n旁白：第二句");
  await page.fill("#pastedStory","旁白：修改后");
  await page.click("#readText");
  await page.locator("#playback").waitFor();
  assert.equal(await page.locator("#text").innerText(),"修改后");
  await page.click("#close");
  await page.goto(origin + "/character.html?id=3066");
  const slot = page.locator('.missing-voice:has([data-audio="1306601"]) .attach-voice');
  const dialog=page.waitForEvent("filechooser");
  await slot.click();
  await (await dialog).setFiles(makeWave());
  await player.waitFor();
  assert.match(await page.locator("#voiceTitle").innerText(),/1306601/);
  const folder = mkdtempSync(path.join(tmpdir(),"9pets-recordings-"));
  const en = path.join(folder,"en");
  mkdirSync(en);
  const fixtures = ["1306620.wav","1306621.zh.wav","unnumbered.wav"].map(f=>path.join(en,f));
  try {
    for(const name of fixtures)writeFileSync(name,makeWave().buffer);
    await settings.click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button",{name:"音频目录"}).click();
    await (await chooser).setFiles(folder);
    await page.locator(".audio-dialog [role=status]").filter({hasText:/已导入 2 · 跳过 1/}).waitFor();
    await page.reload();
    assert.ok(await page.evaluate(async()=>{
      const {audioHub} = await import("./js/audio-hub.js");
      await audioHub.ready;
      return audioHub.items.has("voice:en:1306620:0") && audioHub.items.has("voice:zh:1306621:0");
    }));
  } finally {
    for(const name of fixtures)if(existsSync(name))unlinkSync(name);
    rmdirSync(en);
    rmdirSync(folder);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS  silent reading without recordings, mobile reader, direct and folder import, editable dialogue, Wiki links and auto-matched speaking model");
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block" });
  await checkArchive(context);
  await context.close();
} finally {
  await browser.close();
}
