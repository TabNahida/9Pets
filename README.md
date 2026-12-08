# 9Pets

Standardized **Reverse: 1999** Live2D Cubism & Spine character model extraction, sanitization, and multi-software distribution hub.

- **Pure HTML + Vanilla ES Modules JS + CSS** website in `docs/` (zero TypeScript, zero Vite, zero frontend build step)
- **Live 60fps WebGL Preview Workbench** for Live2D Cubism 3/4, Standing Spine (`rolesstory/rolesprefab/*_p`), and Chibi Spine (`room` & `fight`)
- **Multi-software model packages** published on **GitHub Releases** (`assets-live2d-v2`, `assets-spine-v2`, `assets-codex-v2`)
- **Open static Registry v1 JSON API** (`docs/registry/v1/index.json` + `docs/registry/v1/characters/<charId>.json`) for third-party desktop pets and tools

## Coverage (v2)

- **142** characters / **436** skins (synced with latest `myssal/Reverse-1999-CN-Asset`)
- **319** sanitized Live2D Cubism 3 models (index-safe bloom & missing-texture replacement, repaired `motion3.json` metadata, registered `Expressions`, semantic `Idle / TapBody / Special / Mood / Talk` motion groups, `HitAreas`)
- **110** Standing Spine models (recovering early non-Live2D characters such as A Knight, Bkornblume, Baby Blue, Balloon Party, APPLe, etc.)
- **435** Chibi Spine models cleanly split into `room/` (recommended for desktop pets) and `fight/` with explicit Spine runtime version tags
- **615** Codex Pet packages staged for Releases

## Commands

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

This is a fan-made, non-commercial archive. Reverse: 1999 characters, names, and assets belong to Bluepoch and their respective rightsholders.
