// Capture the supplied Cubism models using the same renderer as the character page.
// Run against a local pipeline server after build_cubism42.py.
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const root = fileURLToPath(new URL("../", import.meta.url));
const deps = process.env.LIVE2D_RENDER_DEPS || path.join(root, ".deps", "live2d-render");
const { chromium } = createRequire(path.resolve(deps, "package.json"))("playwright");
if (process.platform === "win32") process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(homedir(), "AppData", "Local", "ms-playwright");
const origin = process.env.NINEPETS_TEST_URL || "http://127.0.0.1:8787";
const dest = path.join(root, "dist/reslib/cards");
await mkdir(dest, {recursive:true});
const browser = await chromium.launch({args:["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]});
try {
  for (const [skin, zoom, dx, dy] of [
    ["316101", 2.45, 45, 1115],
    ["316201", 2.45, 16, 1188],
    ["316701", 2.45, -50, 1265],
  ]) {
    const page = await browser.newPage();
    await page.route(origin + "/cards.html", route => route.fulfill({
      contentType:"text/html", body:'<!doctype html><div style="width:600px;height:800px"></div><span></span>'
    }));
    await page.goto(origin + "/cards.html");
    const data = await page.evaluate(async ({skin,zoom,dx,dy}) => {
      const {ModelStage} = await import("./js/viewer.js");
      const stage = new ModelStage(document.querySelector("div"), document.querySelector("span"));
      await stage.loadProfileLive2D("cubism42/"+skin+"/model.model3.json");
      stage.zoom = zoom;
      stage.panX = dx;
      stage.panY = dy;
      stage._applyTransform();
      for (let n=0; n<4; n++) await new Promise(requestAnimationFrame);
      return stage.live2dCanvas.toDataURL("image/webp", .96);
    }, {skin,zoom,dx,dy});
    const bytes = Buffer.from(data.split(",")[1], "base64");
    if (bytes.length < 10000) throw new Error("Empty frame for "+skin);
    await writeFile(path.join(dest,skin+".webp"),bytes);
    console.log(skin, bytes.length);
    await page.close();
  }
} finally {
  await browser.close();
}
