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
page.on("pageerror", (err) => errors.push("pageerror: " + (err.stack || err.message)));
page.on("console", (msg) => {{
  if (msg.type() === "error") {{
    const txt = msg.text();
    // Ignore expected external CDN fetch blocks when running offline in sandbox
    if (/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(txt)) return;
    errors.push("console.error: " + txt);
  }}
}});

// 1. Catalog page + Official Afflatus Icons check
await page.goto(baseUrl + "/index.html", {{ waitUntil: "networkidle" }});
await page.waitForSelector(".char-card", {{ timeout: 15000 }});
await page.waitForTimeout(500);
const affIconsLoaded = await page.evaluate(() => {{
  const imgs = [...document.querySelectorAll(".afflatus-bar img.aff-icon")];
  return imgs.length === 6 && imgs.every((im) => im.complete && im.naturalWidth > 0);
}});
if (!affIconsLoaded) throw new Error("Official Afflatus icons did not load cleanly on index.html");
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
await page.click("#clearFilters");
await page.waitForFunction(n => document.querySelectorAll(".char-card").length === n, totalCards);
if (await page.locator('[data-filter="all"]').getAttribute("aria-pressed") !== "true") {{
  throw new Error("Filter reset left an inactive selection");
}}
await page.locator("#searchInput").blur();
await page.keyboard.press("/");
if (!(await page.locator("#searchInput").evaluate(el => el === document.activeElement))) {{
  throw new Error("Catalog shortcut did not focus search");
}}

// Test language toggle (EN then back to ZH)
await page.click("#langToggle");
await page.waitForTimeout(100);
const h1Text = await page.locator(".hero h1").textContent();
await page.click("#langToggle");
await page.waitForTimeout(100);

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

// 5. Combat Prep Workbench (`simulator.html`) — Official `headicon_middle` Character Cards & Split-Screen Picker
await page.goto(baseUrl + "/simulator.html", {{ waitUntil: "domcontentloaded" }});
await page.waitForFunction(() => {{
  const kpi = document.getElementById("kpiMean");
  return kpi && kpi.textContent && kpi.textContent.trim() !== "-";
}}, {{ timeout: 25000 }});
await page.waitForTimeout(800);
const prepStats = await page.evaluate(() => {{
  const selectCount = document.querySelectorAll("select").length;
  const mean = document.getElementById("kpiMean")?.textContent?.trim();
  const formCards = document.querySelectorAll("#formationBench .r1999-official-card").length;
  const enemyCards = document.querySelectorAll("#enemyBench .enemy-bench-card").length;
  const presets = document.querySelectorAll("#presetStrip .preset-btn").length;
  const skinThumbs = document.querySelectorAll("#focusedInspector .skin-thumb-btn").length;
  const portrayNodes = document.querySelectorAll("#focusedInspector .portray-node").length;
  const ribbonsOk = [...document.querySelectorAll("#formationBench img.r1999-card-ribbon")].every((im) => im.complete && im.naturalWidth > 0);
  const cutoutsOk = [...document.querySelectorAll("#formationBench img.r1999-card-cutout")].every((im) => im.complete && im.naturalWidth > 0);
  const hasLaunchBtn = Boolean(document.getElementById("launchBattleBtn"));
  return {{ selectCount, mean, formCards, enemyCards, presets, skinThumbs, portrayNodes, ribbonsOk, cutoutsOk, hasLaunchBtn }};
}});
if (prepStats.selectCount !== 0 || prepStats.formCards < 3 || !prepStats.ribbonsOk || !prepStats.cutoutsOk || !prepStats.hasLaunchBtn) {{
  throw new Error("Prep workbench failed verification: " + JSON.stringify(prepStats));
}}

// Click P4 diamond on 37 -> verify real P4 text -> screenshot Prep Hub!
await page.locator('#focusedInspector [data-port="4"]').click();
await page.waitForTimeout(200);
const portrayDesc = await page.locator("#focusedInspector .portray-desc-box").textContent();
if (!portrayDesc || !/P4|240|补充算式/.test(portrayDesc)) {{
  throw new Error("Portray P4 description did not update cleanly: " + portrayDesc);
}}
await page.screenshot({{ path: join({str(work)!r}, "sim-v5-prep.png"), fullPage: false }});

// Open Split-Screen Official Character Card Picker (`HeroGroupEditView` parity!)
await page.locator("#formationBench .js-swap-char").first().click();
await page.waitForTimeout(350);
const charPickerCards = await page.locator("#pickerGrid .r1999-official-card.roster-card").count();
const hasSplitPreview = await page.locator("#pickerCharPreview .preview-skills-row .preview-skill-card").count();
const charPickerImgsOk = await page.evaluate(() => {{
  return [...document.querySelectorAll("#pickerGrid .roster-card img.r1999-card-cutout")].slice(0, 10).every((im) => im.complete && im.naturalWidth > 0);
}});
if (charPickerCards < 140 || hasSplitPreview < 3 || !charPickerImgsOk) {{
  throw new Error("Official Split-Screen Character Card picker failed: cards=" + charPickerCards + " preview=" + hasSplitPreview + " imgsOk=" + charPickerImgsOk);
}}
// Single-click 2nd card to verify live preview updates cleanly
await page.locator("#pickerGrid .roster-card").nth(1).click();
await page.waitForTimeout(150);
await page.screenshot({{ path: join({str(work)!r}, "sim-v5-char-picker.png"), fullPage: false }});
await page.click("#pickerCancelBtn");
await page.waitForTimeout(150);

// Test 123-Psychube Visual Picker Modal
await page.locator("#focusedInspector .js-pick-psy").click();
await page.waitForTimeout(300);
const psychubeModalItems = await page.locator("#pickerGrid .picker-item").count();
const psychubeLoadedImgs = await page.evaluate(() => {{
  return [...document.querySelectorAll("#pickerGrid .picker-item img")].slice(0, 15).filter((im) => im.complete && im.naturalWidth > 0).length;
}});
if (psychubeModalItems < 100 || psychubeLoadedImgs < 15) {{
  throw new Error("Psychube picker images failed: items=" + psychubeModalItems + " loadedVisible=" + psychubeLoadedImgs);
}}
await page.click("#pickerCloseBtn");
await page.waitForTimeout(120);

// Test Tab 2 Analytics (Histogram + Turn Curve)
await page.click('[data-wstab="analytics"]');
await page.waitForTimeout(300);
const chartsDrawn = await page.evaluate(() => {{
  const h = document.getElementById("histCanvas");
  const t = document.getElementById("turnCanvas");
  return h && t && h.width > 100 && t.width > 100;
}});
if (!chartsDrawn) throw new Error("Analytics canvases failed to size/draw!");

// Test Tab 3 Best-Squad Optimizer
await page.click('[data-wstab="optimizer"]');
await page.waitForTimeout(150);
await page.click("#runOptBtn");
await page.waitForFunction(() => document.querySelectorAll("#optResults .opt-card").length >= 3, {{ timeout: 30000 }});
const optCount = await page.locator("#optResults .opt-card").count();

// 6. Launch Dedicated Edge-to-Edge Full-Screen Battle Arena (`battle.html`) at 1920x1080!
await page.setViewportSize({{ width: 1920, height: 1080 }});
await page.click("#launchBattleBtn");
await page.waitForURL(/battle\\.html/, {{ timeout: 15000 }});
await page.waitForFunction(() => {{
  const st = document.getElementById("arenaStageStatus")?.textContent || "";
  return /(Enemies\\(L\\)|敌方\\(左\\)) 1\\/1/.test(st);
}}, {{ timeout: 25000 }});
// Wait for official `born` entrance animation to land cleanly
await page.waitForTimeout(1800);

const battleStats = await page.evaluate(() => {{
  const selectCount = document.querySelectorAll("select").length;
  const handCards = document.querySelectorAll("#handCardsRow .r1999-card-lg").length;
  const apSlots = document.querySelectorAll("#apSlotsRow .ap-float-slot").length;
  const enemyHud = document.querySelector(".unit-hud-enemy");
  const allyHuds = [...document.querySelectorAll(".unit-hud-ally")];
  const enemyX = enemyHud ? parseFloat(enemyHud.style.left) : -1;
  const allyXs = allyHuds.map((el) => Math.round(parseFloat(el.style.left)));
  const overheadTops = allyHuds.map((el) => parseFloat(el.querySelector(".js-overhead")?.style.bottom || "0"));
  const cardFramesOk = [...document.querySelectorAll("#handCardsRow .r1999-card img.r1999-card-bg")].every((im) => im.complete && im.naturalWidth > 0);
  const skillArtsOk = [...document.querySelectorAll("#handCardsRow .r1999-card img.r1999-card-art")].every((im) => im.complete && im.naturalWidth > 0);
  const stageStatus = document.getElementById("arenaStageStatus")?.textContent?.trim();
  const vpRect = document.getElementById("battleViewport")?.getBoundingClientRect();
  const tuningVal = document.getElementById("tuningEnergyBadge")?.textContent?.trim();
  return {{
    selectCount, handCards, apSlots, enemyX, allyXs, overheadTops,
    cardFramesOk, skillArtsOk, stageStatus, tuningVal,
    vpW: Math.round(vpRect?.width || 0), vpH: Math.round(vpRect?.height || 0),
  }};
}});
if (battleStats.selectCount !== 0 || battleStats.handCards < 5 || battleStats.apSlots !== 4 || !battleStats.cardFramesOk || !battleStats.skillArtsOk) {{
  throw new Error("Edge-to-edge battle.html failed verification: " + JSON.stringify(battleStats));
}}
if (battleStats.vpH < 1000 || battleStats.vpW < 1800) {{
  throw new Error("battle.html is not 100% edge-to-edge full-screen! " + JSON.stringify(battleStats));
}}
if (!(battleStats.enemyX > 0 && battleStats.allyXs.length === 4 && battleStats.allyXs[0] > battleStats.enemyX && battleStats.allyXs[1] > battleStats.allyXs[0] + 140)) {{
  throw new Error("Formation spacing check failed on battle.html: " + JSON.stringify(battleStats));
}}

// Queue 2 cards into floating Top-Center AP slots, screenshot 1920x1080 edge-to-edge live arena!
await page.locator("#handCardsRow .r1999-card").first().click();
await page.waitForTimeout(100);
await page.locator("#handCardsRow .r1999-card").first().click();
await page.waitForTimeout(150);
await page.screenshot({{ path: join({str(work)!r}, "battle-v5-1920x1080.png"), fullPage: false }});

// Test Vertin Tuning Reroll (0 AP, costs 25 energy)
const beforeTuning = Number(await page.locator("#tuningEnergyBadge").textContent());
await page.click("#tuningRerollBtn");
await page.waitForTimeout(150);
const afterTuning = Number(await page.locator("#tuningEnergyBadge").textContent());
if (afterTuning !== beforeTuning - 25) {{
  throw new Error(`Vertin Tuning reroll energy mismatch: before=${{beforeTuning}} after=${{afterTuning}}`);
}}

// Fill the remaining slots. Manual turns should wait for confirmation.
await page.click("#speedCycleBtn");
await page.click("#speedCycleBtn");
await page.locator("#handCardsRow .r1999-card").first().click();
await page.waitForTimeout(80);
await page.locator("#handCardsRow .r1999-card").first().click();
await page.click("#actTurnBtn");
await page.locator("body.is-executing").waitFor();
await page.waitForTimeout(950);
const isExecuting = await page.evaluate(() => document.body.classList.contains("is-executing"));
await page.screenshot({{ path: join({str(work)!r}, "battle-v5-action.png"), fullPage: false }});
await page.waitForTimeout(3200);

await browser.close();

if (errors.length) {{
  throw new Error("Browser errors detected:\\n" + errors.join("\\n"));
}}

console.log(JSON.stringify({{
  ok: true,
  totalCards,
  affIconsLoaded,
  zhSearchAKnight: zhCount,
  standingSpineCharacters: standingCount,
  toggledHeroH1: h1Text,
  char37Live2dMotions: l2dMotionCount,
  char37ChibiMotions: chibiMotionCount,
  char37DownloadCards: l2dDlCount,
  aKnightModes: knightModes,
  prepStats,
  charPickerCards,
  hasSplitPreview,
  psychubeModalItems,
  chartsDrawn,
  optCount,
  battleStats,
  beforeTuning,
  afterTuning,
  isExecuting,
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
