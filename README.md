# 9Pets

Standardized **Reverse: 1999** Live2D Cubism & Spine character model extraction, sanitization, and multi-software distribution hub.

- **Pure HTML + Vanilla ES Modules JS + CSS** website in `docs/` (zero TypeScript, zero Vite, zero frontend build step)
- **Live 60fps WebGL Preview Workbench** for Live2D Cubism 3/4, Standing Spine (`rolesstory/rolesprefab/*_p`), and Chibi Spine (`room` & `fight`)
- **Multi-software model packages** published on **GitHub Releases** (`assets-live2d-v2`, `assets-spine-v2`, `assets-codex-v2`)
- **Open static Registry v1 JSON API** (`docs/registry/v1/index.json` + `docs/registry/v1/characters/<charId>.json`) for third-party desktop pets and tools
- **Recorded audio, skill previews and story performances** stream directly on [9Pets](https://9pets.tab.homes/). [Full-quality media packs](https://github.com/TabNahida/9Pets/releases/tag/assets-media-v2) are optional. See [语音、剧情与战斗指南](MEDIA_GUIDE.md) and [font credits](docs/assets/fonts/README.md).

## Coverage

- 143 public profiles with 444 outfits, including the 4.2 additions. Every outfit has a model-rendered wardrobe preview.
- 140 distinct combatants, 430 distinct battle outfits and 1,290 skill previews. The gallery omits the test actor, the APPLe alias and three identical outfit rigs. It includes 226 scene backdrops, original animation timing and 24 cinematic clips.
- 329 Live2D, 118 standing Spine and 444 in-game Spine downloads in the public catalog. Each outfit has two Codex animation packages (888 total). Voice bindings for tap, drag and idle are available in the web pet. The imported Codex spritesheets are silent.
- 2,409 listed story scripts, including 515 main story scripts with English and Chinese recordings for every localized cue. The archive shows English availability before playback. Select Voice in the player to change recordings independently of subtitles.

## Streaming site

Open [37's voice archive](https://9pets.tab.homes/character.html?id=3066&skin=306601&mode=live2d), [Aisling](https://9pets.tab.homes/character.html?id=3161), the [skill gallery](https://9pets.tab.homes/battle.html?mode=skills), or [Stories](https://9pets.tab.homes/stories.html). Press play to enable sound. Unvoiced lines keep their subtitles.

[Pages](.github/workflows/pages.yml) deploys on changes to the web files, deployment tools or [pinned archive hashes](pipeline/stream-packs-v42.json) on main. It pulls the [streaming archives](https://github.com/TabNahida/9Pets/releases/tag/assets-stream-v1) and [4.2 media](https://github.com/TabNahida/9Pets/releases/tag/assets-voices-v42) at build time. Browsers request individual recordings, scenes and models as needed. Regular character models use the existing upstream hosts. For a media update, see the [build instructions](MEDIA_GUIDE.md).

## Commands

On Windows with Python and local model files prepared, double-click [Start-9Pets.cmd](Start-9Pets.cmd) to open the site. Launching it again reuses the local server and media library.

For a fresh checkout, run `python tools/install_media.py` once or use [Install-9Pets-Media.cmd](Install-9Pets-Media.cmd). This downloads and verifies the pinned Release archives and extracts them into the ignored Web media directories. The existing local reslib build already works without this download.

Open the [skill gallery](http://127.0.0.1:8787/battle.html?mode=skills), [37's cinematic](http://127.0.0.1:8787/battle.html?mode=skills&hero=3066&skin=306604&skill=ult), or the [prologue](http://127.0.0.1:8787/stories.html?story=100001).

Open [battle highlights](http://127.0.0.1:8787/battle.html?mode=showcase) to watch seven actions with 37, 6 and A Knight. The demo leaves your saved squad intact. Use **Next ultimate** to jump between the three ultimate skills.

```powershell
# 1. Sync latest upstream Reverse-1999-CN-Asset mappings & missing models
python -m pipeline sync --include-singlebg

# 2. Prepare local browser WebGL runtimes under docs/vendor/ (one-time)
python -m pipeline vendor

# 3. Sanitize models, grade QA, build Release ZIPs & generate docs/registry/v1/
python -m pipeline build

# 4. Run local preview server (serves docs/ and mounts dist/canonical/ at /models/)
python -m pipeline serve

# 5. Run unit tests & end-to-end Playwright WebGL smoke test
python -m pytest tests/test_v2_pipeline.py
python tools/smoke_v2_site.py
python -m pytest tests/test_media_index.py tests/test_combat_sim.py tests/test_battle_events.py
node tools/smoke_voice.mjs
node tools/smoke_battle.mjs
node tools/test_story_import.mjs
node tools/smoke_story_reel.mjs
node tools/audit_battle_coverage.mjs --reels
# With the preview server running
node tools/smoke_reslib.mjs --videos
node tools/smoke_reslib.mjs --roster

# Optional offline video capture (local Chromium, Playwright, FFmpeg with libx264)
node tools/capture_battle.mjs --speed 1.5 --events 0,1,3,15,16,32,36 --name 9Pets-showcase

# 6. Upload packaged ZIPs to GitHub Releases (dry-run first)
python -m pipeline release --dry-run
python -m pipeline release
```

## Directory Layout

- `pipeline/` — Modular Python pipeline (`sync/`, `sanitize/`, `exporters/`, `qa/`, `registry/`, `vendor.py`, `server.py`, `release.py`)
- `docs/` — Zero-build pure HTML/CSS/JS site (`index.html`, `character.html`, `guides.html`, `css/site.css`, `js/*.js`, `vendor/`, `registry/v1/`, `assets/thumbs/`)
- `dist/` *(gitignored)* — Sanitized canonical models (`dist/canonical/`) and QA reports (`dist/qa/`)
- `release-assets/` *(gitignored)* — Deterministic ZIP archives grouped by GitHub Release tag
- `assets/source-cache/Reverse-1999-CN-Asset/` — Local mirror of upstream game assets

## Sources & Notice

- Upstream asset dump: https://github.com/myssal/Reverse-1999-CN-Asset
- Official site: https://re.bluepoch.com/home/

This is a fan-made, non-commercial archive. Reverse: 1999 characters, names, and assets belong to Bluepoch and their respective rightsholders. For removal requests, [contact the maintainers](https://github.com/TabNahida/9Pets/issues) with the affected page and material.
