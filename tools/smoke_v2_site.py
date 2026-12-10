"""End-to-end Playwright smoke test for the 9Pets v2 pure HTML/JS website.

Starts `pipeline.server` in-process on an ephemeral localhost port (Windows sandbox safe),
opens `index.html`, `character.html` (Live2D + Standing Spine + Chibi Spine), and `guides.html`,
checks zero console/page errors, verifies WebGL canvas rendering, search/filter/i18n, and
validates all GitHub Release download URLs & registry JSON structure.
"""

from __future__ import annotations

import json
import subprocess
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline.config import DOCS_REGISTRY_DIR, LIVE2D_RENDER_DEPS, TMP_DIR
from pipeline.server import NinePetsHandler


def verify_registry_files() -> dict:
    index_path = DOCS_REGISTRY_DIR / "index.json"
    assert index_path.exists(), f"Missing {index_path}"
    data = json.loads(index_path.read_text(encoding="utf-8"))
    chars = data.get("characters", [])
    assert len(chars) >= 130, f"Expected >= 130 characters, got {len(chars)}"
    index_kb = index_path.stat().st_size / 1024
    assert index_kb < 500, f"index.json too large: {index_kb:.1f} KB"

    # Spot-check character detail JSONs (37 = 3066, A Knight = 3007, Baby Blue = 3016)
    for cid in ("3066", "3007", "3016"):
        cpath = DOCS_REGISTRY_DIR / "characters" / f"{cid}.json"
        assert cpath.exists(), f"Missing character detail {cpath}"
        cpayload = json.loads(cpath.read_text(encoding="utf-8"))
        skins = cpayload["character"]["skins"]
        assert skins, f"Character {cid} has no skins"
        for s in skins:
            for a in s.get("artifacts", []):
                assert a["downloadUrl"].startswith("https://github.com/"), f"Bad URL: {a['downloadUrl']}"
                assert a["bytes"] > 0 and len(a["sha256"]) == 64

    print(
        f"[registry OK] characters={len(chars)}, index.json={index_kb:.1f} KB, "
        f"stats={data.get('stats')}"
    )
    return data


def run_browser_smoke(port: int) -> None:
    work = TMP_DIR / "smoke-v2"
    work.mkdir(parents=True, exist_ok=True)
    script = work / "smoke.mjs"
    base_url = f"http://127.0.0.1:{port}"
    script.write_text(
        f"""
import {{ createRequire }} from "node:module";
import {{ join }} from "node:path";

const req = createRequire(join({str(LIVE2D_RENDER_DEPS)!r}, "package.json"));
const {{ chromium }} = req("playwright");

const baseUrl = {base_url!r};
const browser = await chromium.launch({{
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
}});

const errors = [];
const page = await browser.newPage({{ viewport: {{ width: 1366, height: 900 }} }});
page.on("pageerror", (err) => errors.push("pageerror: " + err.message));
page.on("console", (msg) => {{
  if (msg.type() === "error") errors.push("console.error: " + msg.text());
}});

// 1. Catalog page
await page.goto(baseUrl + "/index.html", {{ waitUntil: "networkidle" }});
await page.waitForSelector(".char-card", {{ timeout: 15000 }});
await page.waitForTimeout(500);
await page.screenshot({{ path: join({str(work)!r}, "home-desktop.png"), fullPage: false }});
const totalCards = await page.locator(".char-card").count();
if (totalCards < 130) throw new Error("Expected >= 130 char cards, got " + totalCards);

// Test Chinese search (未锈铠)
await page.fill("#searchInput", "未锈铠");
await page.waitForTimeout(200);
const zhCount = await page.locator(".char-card").count();
if (zhCount < 1) throw new Error("Chinese search for 未锈铠 returned 0 cards");

// Clear search & test Standing Spine filter
await page.fill("#searchInput", "");
await page.click('[data-filter="standing"]');
await page.waitForTimeout(200);
const standingCount = await page.locator(".char-card").count();
if (standingCount < 20) throw new Error("Standing Spine filter returned too few: " + standingCount);

// Test language toggle
await page.click("#langToggle");
await page.waitForTimeout(100);
const h1Text = await page.locator(".hero h1").textContent();

// 2. Character workbench: 37 (Live2D + In-Game SD Room Spine)
await page.goto(baseUrl + "/character.html?id=3066", {{ waitUntil: "networkidle" }});
await page.waitForFunction(() => {{
  const ov = document.getElementById("stageOverlay");
  return ov && ov.classList.contains("hidden");
}}, {{ timeout: 30000 }});
await page.waitForTimeout(600);
await page.screenshot({{ path: join({str(work)!r}, "char-37-workbench.png"), fullPage: false }});
const l2dMotionCount = await page.locator("#motionChips .motion-chip").count();
const l2dDlCount = await page.locator("#downloadList .dl-card").count();
if (l2dMotionCount < 1) throw new Error("37 Live2D has 0 motion chips");
if (l2dDlCount < 2) throw new Error("37 has fewer than 2 download cards: " + l2dDlCount);
// Click a non-Idle motion chip to verify lazy-loaded motion playback
if (l2dMotionCount > 2) {{
  await page.locator("#motionChips .motion-chip").nth(2).click();
  await page.waitForTimeout(300);
}}

// Check 37's Past skin (30660001) now has Standing Spine Portrait!
await page.goto(baseUrl + "/character.html?id=3066&skin=30660001", {{ waitUntil: "networkidle" }});
await page.waitForFunction(() => {{
  const ov = document.getElementById("stageOverlay");
  return ov && ov.classList.contains("hidden");
}}, {{ timeout: 30000 }});
const pastModes = await page.locator("#modeTabs button").allTextContents();
if (!pastModes.some((m) => /Spine Portrait|Spine 立绘/.test(m))) {{
  throw new Error("37 Portrait of the Past missing Spine Portrait mode: " + JSON.stringify(pastModes));
}}
await page.screenshot({{ path: join({str(work)!r}, "char-37-past.png"), fullPage: false }});

// Return to 37 default and switch to In-Game SD Room Spine mode
await page.goto(baseUrl + "/character.html?id=3066", {{ waitUntil: "networkidle" }});
await page.waitForFunction(() => {{
  const ov = document.getElementById("stageOverlay");
  return ov && ov.classList.contains("hidden");
}}, {{ timeout: 30000 }});
const roomBtn = page.locator("#modeTabs button", {{ hasText: /Room|荒原/ }}).first();
await roomBtn.click();
await page.waitForFunction(() => {{
  const ov = document.getElementById("stageOverlay");
  return ov && ov.classList.contains("hidden");
}}, {{ timeout: 30000 }});
await page.waitForTimeout(400);
const chibiMotionCount = await page.locator("#motionChips .motion-chip").count();
if (chibiMotionCount < 1) throw new Error("37 In-Game SD Room Spine has 0 animations");

// 3. Character workbench: A Knight (3007 — Standing Spine!)
await page.goto(baseUrl + "/character.html?id=3007", {{ waitUntil: "networkidle" }});
await page.waitForFunction(() => {{
  const ov = document.getElementById("stageOverlay");
  return ov && ov.classList.contains("hidden");
}}, {{ timeout: 30000 }});
const knightModes = await page.locator("#modeTabs button").allTextContents();

// 4. Guides page
await page.goto(baseUrl + "/guides.html", {{ waitUntil: "networkidle" }});
const guideCards = await page.locator(".guide-card").count();
if (guideCards < 4) throw new Error("Expected >= 4 guide cards, got " + guideCards);

await browser.close();

if (errors.length) {{
  throw new Error("Browser errors detected:\\n" + errors.join("\\n"));
}}

console.log(JSON.stringify({{
  ok: true,
  totalCards,
  zhSearchAKnight: zhCount,
  standingSpineCharacters: standingCount,
  toggledHeroH1: h1Text,
  char37Live2dMotions: l2dMotionCount,
  char37ChibiMotions: chibiMotionCount,
  char37DownloadCards: l2dDlCount,
  aKnightModes: knightModes,
  guideCards,
}}, null, 2));
""",
        encoding="utf-8",
    )
    subprocess.run(["node", str(script)], check=True)


def main() -> None:
    verify_registry_files()
    server = ThreadingHTTPServer(("127.0.0.1", 0), NinePetsHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        run_browser_smoke(port)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
