// Capture complete, real combat actions from the site's deterministic replay.
// Run with node tools/capture_battle.mjs from a built local checkout.
// --list displays replay event numbers. --frames "0:launch,0:hit+120,15:0.2"
// saves stills by cue or fraction instead of the MP4. --events "0,3,15"
// selects the actions for a video. Requires ffmpeg with libx264 on PATH.
// --hero 3066 [--skin 306604] or --skin 306604 selects a solo skill reel.
// Use --events s1,s2,ult or --frames "s1:launch,s1:hit1,s2:hit+120,ult:0.25,ult:3200ms".
// Cues: start, launch, hit1..hitN, hit (final contact), recover, end.
// --cut short selects the alternate ending for skin 315501.
// --team 308601,310702,307401,309502 compares a formation against one target.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { combatRoster, fightSkin } from "../docs/js/combat-roster.js";
import { previewRoster } from "../docs/js/aisling-preview.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = path.join(root, "docs");
const models = path.join(root, "dist", "canonical");
function flagValue(key) {
  const i = process.argv.indexOf(key);
  if (i < 0) return "";
  const value = process.argv[i+1];
  assert.ok(value && !value.startsWith("--"), "Missing value for " + key);
  return value;
}
function selectReel() {
  const id = flagValue("--hero");
  const requestedSkin = flagValue("--skin");
  const skin = requestedSkin && fightSkin(requestedSkin);
  const cut = flagValue("--cut");
  if (!id && !skin && !cut) return null;
  const {characters} = JSON.parse(readFileSync(path.join(docs,"registry/v1/combat/characters.json"), "utf8"));
  const ownsSkin = ch => ch.skins.some(s => s.skinId === skin);
  const hero = previewRoster(combatRoster(characters)).find(ch => id ? ch.id === id : ownsSkin(ch));
  assert.ok(hero, "Unknown combat hero or skin: " + (id || skin));
  assert.ok(!skin || ownsSkin(hero), "Skin " + skin + " is unavailable for " + id);
  const skinId = skin || hero.skins[0].skinId;
  assert.ok(!cut || (cut === "short" && skinId === "315501"), "Only --cut short for skin 315501 is available");
  return {mode:"skills",hero:hero.id,skin:skinId,...(cut ? {cut} : {})};
}
const reel = selectReel();
const team = flagValue("--team").split(",").filter(Boolean).map(s => fightSkin(s.trim()));
if (team.length) {
  assert.ok(!reel && [3,4].includes(team.length),"Use --team with three or four skins and no solo selection");
  const {characters} = JSON.parse(readFileSync(path.join(docs,"registry/v1/combat/characters.json"),"utf8"));
  const roles = combatRoster(characters);
  for (const id of team) assert.ok(roles.some(ch => ch.id===id.slice(0,4) &&
    ch.skins.some(s=>s.skinId===id)), "Unknown team skin: "+id);
  assert.equal(new Set(team.map(s=>s.slice(0,4))).size,team.length,"Each team member must be distinct");
}
const tag = reel ? [reel.hero,reel.skin,reel.cut].filter(Boolean).join("-") : team.join("-");
const width = Number(flagValue("--width") || 1280);
const height = Number(flagValue("--height") || 720);
assert.ok([width,height].every(v => Number.isInteger(v) && v >= 280 && v <= 3840), "Invalid viewport dimensions");
const output = path.join(root, ".tmp", "v2", "reel", width===1280 && height===720 ? "" : width+"x"+height, tag);
mkdirSync(output, { recursive: true });
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const cache = path.join(homedir(), "AppData", "Local", "ms-playwright");
if (process.platform === "win32" && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
const origin = "http://127.0.0.1:9127";
const config = {
  slots: (team.length ? team : ["306601", "307901", "300701"]).map(skinId => ({charId:skinId.slice(0,4),skinId})),
  enemySlots: team.length ? ["enemy_dummy_single"] : ["enemy_dummy_single", "enemy_dummy_aoe"],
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
      const local = path.join(root,"dist","reslib");
      const fallback = rel.startsWith("audio/") && !existsSync(path.join(local,rel));
      const dir = fallback ? path.join(root,"assets","audio-extracted") : local;
      const asset = path.resolve(dir,fallback ? rel.slice(6) : rel);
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
      const controls = "\nwindow.reel={state,setArenaMode,presentReplayAtIndex,resetDemoToStart};";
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
  await page.goto(origin + "/battle.html" + (reel ? "?" + new URLSearchParams(reel) : ""));
  async function waitForLoad(check, label) {
    for (let i = 0; i < 240; i++) {
      if (await check()) return;
      await page.clock.runFor(32);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
    throw Error(label + " did not load: " + errors.join("; "));
  }
  const ready = page.locator(reel ? "#skillPicker" : "#handCardsRow button");
  await waitForLoad(() => ready.count(), "Battle");
  const enemies = config.enemySlots.length, allies = reel ? 1 : config.slots.length;
  assert.match(await page.textContent("#arenaStageStatus"), new RegExp(enemies+"/"+enemies+".*"+allies+"/"+allies));
  if (team.length) assert.deepEqual(await page.evaluate(() => window.reel.state.members.map(m=>m.skinId)),team);
  if (reel) {
    if (reel.hero==="3161") {
      const preview=await page.evaluate(()=>window.reel.state.stage._effects[0]?.preview);
      assert.ok(preview,"Missing motion preview");
    } else assert.equal(await page.locator("[data-effect-actors]").getAttribute("data-effect-actors"), "1", "No local effect atlas");
    const selected = await page.evaluate(() => {
      window.reel.resetDemoToStart();
      const {id,skinId} = window.reel.state.members[0];
      return [id,skinId];
    });
    assert.deepEqual(selected, [reel.hero,reel.skin], "Unexpected role or fallback skin");
  }
  // Font loading can require another layout tick on the frozen clock.
  await waitForLoad(() => page.evaluate(() => document.fonts.status === "loaded"), "Fonts");
  assert.deepEqual(errors, []);
  if (process.argv.includes("--baseline")) {
    await page.clock.runFor(1400);
    if (team.length) console.log("Formation",await page.evaluate(() =>
      window.reel.state.stage.allyUnits.map(u => [u.member.skinId, u.visualX, u.visualY, Math.round(u.idleHeight), u.visualHeight])));
    await page.screenshot({ path:path.join(output, "baseline.png") });
  }
  const events = await page.evaluate(solo => {
    const {state,setArenaMode} = window.reel;
    if (!solo) setArenaMode("replay");
    return state.replayEvents.map(({turn,actorNameZh,skillNameZh,skillSlot,dmgTotal,actorId,skinId},i) =>
      [i,turn,actorNameZh,skillNameZh,skillSlot,dmgTotal,...(solo ? [actorId,skinId] : [])]);
  }, Boolean(reel));
  const slots = ["s1","s2","ult"];
  if (reel) assert.deepEqual(events.map(row => row[4]), slots, "Unexpected skill reel");
  function eventIndex(value) {
    const key = value.trim();
    const i = /^\d+$/.test(key) ? Number(key) : reel ? slots.indexOf(key) : -1;
    assert.ok(events[i], "Unknown event: " + key);
    return i;
  }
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
  // The browser's media clock continues even when JS time is frozen.
  // Wait with a real-time deadline, both after loading and after each seek.
  async function waitForMovie(key) {
    const deadline = Date.now() + 15000;
    do {
      if (await page.evaluate(() => {
        const video = window.reel.state.stage._shot?.movie;
        if (!video || video.error) throw Error("Local movie unavailable");
        return !video.seeking && video.readyState >= 2;
      })) return;
      await new Promise(resolve => setTimeout(resolve, 12));
    } while (Date.now() < deadline);
    throw Error("Timed out decoding local movie: " + key);
  }
  const begin = async i => {
    assert.ok(events[i], "Event not found: " + i);
    assert.ok([1,1.5,2].includes(speed), "Expected speed 1, 1.5 or 2");
    const timing = await page.evaluate(({i,speed,solo}) => {
      const {state,presentReplayAtIndex,syncAnimations} = window.reel;
      for (let n=0; n<3 && state.speed!==speed; n++) document.querySelector("#speedCycleBtn").click();
      const timing = presentReplayAtIndex(i);
      const shot = state.stage._shot;
      if (solo && !shot?.native) throw Error("No local timeline for " + state.replayEvents[i].skillSlot);
      timing.timeline = shot?.native?.name;
      if (shot?.native?.video) {
        if (!shot.movie) throw Error("No video decoder for " + shot.native.video.key);
        // Keep the site's clip boundaries and fades, but advance the video
        // by seeking on the virtual clock instead of playing in real time.
        shot.movie.play = async () => {};
        timing.movie = shot.native.video.key;
      }
      timing.hitMs = [...(shot?.beats || []).map(t => Math.round(1000*t/shot.rate)), timing.impactMs];
      syncAnimations();
      return timing;
    },{i,speed,solo:Boolean(reel)});
    if (timing.movie) await waitForMovie(timing.movie);
    if (reel) {
      console.log(events[i].join(" "), timing.timeline, timing.movie || "",
        "ms: launch", timing.launchMs, "hits", timing.hitMs.join(","), "recover", timing.recoverMs, "end", timing.totalMs);
    } else {
      console.log(events[i].join(" "), " · ", timing.launchMs, timing.impactMs, timing.totalMs, "ms");
    }
    return timing;
  };
  async function step(ms) {
    if (ms>0) await page.clock.runFor(ms);
    const movie = await page.evaluate(() => {
      const {state,syncAnimations} = window.reel;
      syncAnimations();
      const {stage} = state;
      const {app} = stage;
      if (Math.abs(performance.now() - app.ticker.lastTime) > 32) {
        throw Error("Pixi ticker stalled: "+performance.now()+" "+app.ticker.lastTime);
      }
      // A cue may fire between animation frames. Render the exact current
      // pose, including contact callbacks, before reading either canvas.
      stage._update(0);
      app.render();
      const shot = stage._shot;
      if (!shot?.movie) return;
      const {movie,native} = shot;
      const t = shot.t/shot.end*native.length - native.video.start;
      if (t >= 0 && t < native.video.duration) {
        movie.currentTime = Math.min(t, movie.duration - .001);
        return native.video.key;
      }
    });
    if (movie) await waitForMovie(movie);
  }
  function resolveCue(mark, timing) {
    const match = /^(start|launch|hit(?:[1-9]\d*)?|recover|end)([+-]\d+)?$/.exec(mark);
    const phases = {start:0,launch:timing.launchMs,hit:timing.impactMs,recover:timing.recoverMs,end:timing.totalMs};
    timing.hitMs.forEach((t,i) => { phases["hit"+(i+1)] = t; });
    if (match) assert.ok(Object.hasOwn(phases, match[1]), "No " + match[1] + " in this action. Available hits (ms): " + timing.hitMs.join(", "));
    const value = /^(\d*\.?\d+)(ms)?$/.exec(mark);
    const ms = match ? phases[match[1]] + Number(match[2] || 0)
      : value ? (!value[2] && +mark <= 1 ? timing.totalMs * +mark : Number(value[1])) : NaN;
    assert.ok(Number.isFinite(ms), "Expected phase, fraction or milliseconds: " + mark);
    return Math.max(0, Math.round(ms));
  }
  if (process.argv.includes("--list")) {
    if (reel) {
      for (const i of events.keys()) await begin(i);
    } else {
      console.log(events.map(row => row.join(" ")).join("\n"));
    }
  } else if (flagValue("--frames")) {
    const groups = new Map();
    for (const request of flagValue("--frames").split(",")) {
      const parts = request.split(":").map(s => s.trim());
      assert.ok(parts.length === 2 && parts[1], "Expected event:cue, got " + request);
      const index = eventIndex(parts[0]);
      if (!groups.has(index)) groups.set(index, []);
      groups.get(index).push(parts[1]);
    }
    for (const [index,marks] of groups) {
      const timing = await begin(index);
      let elapsed = 0;
      const frames = marks.map(mark => [resolveCue(mark,timing), mark]).sort((a,b)=>a[0]-b[0]);
      for (const [ms,mark] of frames) {
        await step(ms-elapsed);
        elapsed = ms;
        const file = path.join(output, (reel ? slots[index] : index)+"-"+mark+".png");
        await page.screenshot({path:file});
        console.log(file, ms+"ms");
      }
    }
  } else {
    const indices = (flagValue("--events") || (reel ? slots.join(",") : "0,3,15,36")).split(",").map(eventIndex);
    const name = flagValue("--name") || tag || "battle";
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
