// Capture complete, real combat actions from the site's deterministic replay.
// Run with node tools/capture_battle.mjs from a built local checkout.
// --list displays replay event numbers. --frames "0:launch,0:hit+120,15:0.2"
// saves stills by cue or fraction instead of the MP4. --events "0,3,15"
// selects the actions for a video. Requires ffmpeg with libx264 on PATH.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = path.join(root, "docs");
const models = path.join(root, "dist", "canonical");
const flagValue = key => process.argv.includes(key) ? process.argv[process.argv.indexOf(key)+1] : "";
const width = Number(flagValue("--width") || 1280);
const height = Number(flagValue("--height") || 720);
assert.ok([width,height].every(v => Number.isInteger(v) && v >= 280 && v <= 3840), "Invalid viewport dimensions");
const output = path.join(root, ".tmp", "v2", "reel", width===1280 && height===720 ? "" : width+"x"+height);
mkdirSync(output, { recursive: true });
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const cache = path.join(homedir(), "AppData", "Local", "ms-playwright");
if (process.platform === "win32" && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
const origin = "http://127.0.0.1:9127";
const config = {
  slots: ["3066", "3079", "3007"].map(charId => ({ charId, skinId: charId + "01" })),
  enemySlots: ["enemy_dummy_single", "enemy_dummy_aoe"],
  turns: 12, enemyAttacks: true, seed: 1999,
};

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
});
try {
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block", viewport: {width,height} });
  const errors = [];
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push("Blocked external request: " + url.origin);
      return route.abort();
    }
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
    if (url.pathname === "/js/battle.js") {
      // Expose the site's replay controls to this isolated browser only.
      const controls = "\nwindow.reel={state,setArenaMode,presentReplayAtIndex};";
      return route.fulfill({ body:readFileSync(file, "utf8")+controls, contentType:"application/javascript" });
    }
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(cfg => localStorage.setItem("ninepets-battle-config-v1", JSON.stringify(cfg)), config);
  const epoch = new Date("2026-01-01T00:00:00.000Z");
  await page.clock.install({ time:epoch });
  // Stop the virtual clock before loading Pixi so bootstrap and playback
  // share one epoch. Advance frames while the local textures decode.
  await page.clock.pauseAt(new Date(epoch.getTime() + 10_000));
  await page.goto(origin + "/battle.html");
  for (let i = 0; i < 240 && !(await page.locator("#handCardsRow button").count()); i++) {
    await page.clock.runFor(32);
    await new Promise(resolve => setTimeout(resolve, 16));
  }
  assert.ok(await page.locator("#handCardsRow button").count(), "Battle did not load: "+errors.join("; "));
  assert.match(await page.textContent("#arenaStageStatus"), /2\/2.*3\/3/);
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(errors, []);
  if (process.argv.includes("--baseline")) {
    await page.clock.runFor(1400);
    await page.screenshot({ path:path.join(output, "baseline.png") });
  }
  const events = await page.evaluate(() => {
    const {state,setArenaMode} = window.reel;
    setArenaMode("replay");
    return state.replayEvents.map(({turn,actorNameZh,skillNameZh,skillSlot,dmgTotal},i) =>
      [i,turn,actorNameZh,skillNameZh,skillSlot,dmgTotal]);
  });
  await page.clock.runFor(100);
  await page.evaluate(() => {
    // The JS clock alone doesn't stop the browser compositor. Step CSS
    // transitions and keyframes against the same virtual time as Pixi.
    const starts = new WeakMap();
    window.reel.syncAnimations = () => {
      for (const anim of document.getAnimations()) {
        if (!starts.has(anim)) {
          starts.set(anim,performance.now());
          anim.pause();
        }
        const t = performance.now() - starts.get(anim);
        anim.currentTime = Math.min(t, anim.effect.getComputedTiming().endTime);
      }
    };
    const tick = () => {
      window.reel.syncAnimations();
      requestAnimationFrame(tick);
    };
    tick();
  });
  const speed = +flagValue("--speed") || 1;
  const begin = async i => {
    assert.ok(events[i], "Event not found: " + i);
    assert.ok([1,1.5,2].includes(speed), "Expected speed 1, 1.5 or 2");
    const timing = await page.evaluate(({i,speed}) => {
      const {state,presentReplayAtIndex,syncAnimations} = window.reel;
      for (let n=0; n<3 && state.speed!==speed; n++) document.querySelector("#speedCycleBtn").click();
      const timing = presentReplayAtIndex(i);
      syncAnimations();
      return timing;
    },{i,speed});
    console.log(events[i].join(" "), " · ", timing.launchMs, timing.impactMs, timing.totalMs, "ms");
    return timing;
  };
  async function step(ms) {
    if (ms>0) await page.clock.runFor(ms);
    await page.evaluate(() => {
      const {state,syncAnimations} = window.reel;
      syncAnimations();
      const {stage} = state;
      const {app} = stage;
      if (Math.abs(performance.now() - app.ticker.lastTime) > 32) {
        throw Error("Pixi ticker stalled: "+performance.now()+" "+app.ticker.lastTime);
      }
    });
  }
  function resolveCue(mark, timing) {
    const match = /^(hit|launch|end)([+-]\d+)?$/.exec(mark);
    const ms = match ? timing[{hit:"impactMs",launch:"launchMs",end:"totalMs"}[match[1]]] + Number(match[2] || 0)
      : (+mark <= 1 ? timing.totalMs * +mark : +mark);
    assert.ok(Number.isFinite(ms), "Expected phase, fraction or milliseconds: " + mark);
    return Math.max(0, Math.round(ms));
  }
  if (process.argv.includes("--list")) {
    console.log(events.map(row => row.join(" ")).join("\n"));
  } else if (flagValue("--frames")) {
    const groups = new Map();
    for (const request of flagValue("--frames").split(",")) {
      const [index, mark] = request.split(":");
      if (!groups.has(+index)) groups.set(+index, []);
      groups.get(+index).push(mark);
    }
    for (const [index,marks] of groups) {
      const timing = await begin(index);
      let elapsed = 0;
      const frames = marks.map(mark => [resolveCue(mark,timing), mark]).sort((a,b)=>a[0]-b[0]);
      for (const [ms,mark] of frames) {
        await step(ms-elapsed);
        elapsed = ms;
        const file = path.join(output, index+"-"+mark+".png");
        await page.screenshot({path:file});
        console.log(file);
      }
    }
  } else {
    const indices = (flagValue("--events") || "0,3,15,36").split(",").map(Number);
    assert.ok(indices.every(n => events[n]), "Unknown event number");
    const name = flagValue("--name") || "battle";
    assert.ok(/^[A-Za-z0-9_-]+$/.test(name), "Invalid output name");
    const file = path.join(output, name+".mp4");
    const fps = 30;
    // CDP avoids re-encoding each full game frame in Playwright. Use a
    // lossless pipe to keep text, fine lines and fast particles intact.
    const cdp = await context.newCDPSession(page);
    const encoder = spawn("ffmpeg", [
      "-hide_banner","-loglevel","error","-y","-f","image2pipe","-framerate",String(fps),"-vcodec","png","-i","pipe:0",
      "-an","-c:v","libx264","-threads","3","-preset","fast","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",file,
    ], {windowsHide:true,stdio:["pipe","ignore","inherit"]});
    await once(encoder,"spawn");
    const closed = once(encoder,"close");
    let frameCount = 0;
    let failure;
    encoder.stdin.on("error",err => { failure = err; });
    try {
      for (const i of indices) {
        const {totalMs} = await begin(i);
        const count = Math.ceil((totalMs+140)*fps/1000);
        let elapsed = 0;
        for (let n=1;n<=count;n++) {
          if (failure) throw failure;
          const t = Math.round(n*1000/fps);
          await step(t-elapsed);
          elapsed = t;
          const {data} = await cdp.send("Page.captureScreenshot", {
            format:"png", optimizeForSpeed:true, captureBeyondViewport:false,
          });
          if (!encoder.stdin.write(Buffer.from(data, "base64"))) await once(encoder.stdin,"drain");
          frameCount++;
        }
        console.log("Captured",frameCount,"frames");
      }
    } finally {
      encoder.stdin.end();
      const [code] = await closed;
      assert.equal(code,0,"ffmpeg failed");
    }
    console.log(file, (frameCount/fps).toFixed(2)+"s");
  }
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  await browser.close();
}
