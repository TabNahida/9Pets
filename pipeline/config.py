"""Central paths and constants for the 9Pets v2 pipeline."""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Source cache (local mirror of myssal/Reverse-1999-CN-Asset)
ASSET_CACHE_DIR = Path(
    os.environ.get(
        "REVERSE_1999_ASSET_DIR",
        str(ROOT / "assets" / "source-cache" / "Reverse-1999-CN-Asset"),
    )
)

# Local Node/Playwright render dependencies (Cubism Core + Spine Pixi)
LIVE2D_RENDER_DEPS = Path(
    os.environ.get("LIVE2D_RENDER_DEPS", str(ROOT / ".deps" / "live2d-render"))
)
LIVE2D_CUBISM_CORE = Path(
    os.environ.get(
        "LIVE2D_CUBISM_CORE",
        str(LIVE2D_RENDER_DEPS / "live2dcubismcore.min.js"),
    )
)

# Build outputs (gitignored)
DIST_DIR = ROOT / "dist"
CANONICAL_DIR = DIST_DIR / "canonical"
EXPORTS_DIR = DIST_DIR / "exports"
RELEASE_DIR = ROOT / "release-assets"
QA_DIR = DIST_DIR / "qa"
TMP_DIR = ROOT / ".tmp" / "v2"

# Declarative configs (tracked in git)
CONFIGS_DIR = ROOT / "configs"
OVERRIDES_DIR = CONFIGS_DIR / "overrides"

# Static website output (GitHub Pages root)
DOCS_DIR = ROOT / "docs"
DOCS_REGISTRY_DIR = DOCS_DIR / "registry" / "v1"
DOCS_THUMBS_DIR = DOCS_DIR / "assets" / "thumbs"
DOCS_VENDOR_DIR = DOCS_DIR / "vendor"

# Upstream repository info
UPSTREAM_REPO_URL = "https://github.com/myssal/Reverse-1999-CN-Asset.git"
UPSTREAM_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master"
UPSTREAM_RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master"
UPSTREAM_TREE_BASE = "https://github.com/myssal/Reverse-1999-CN-Asset/tree/master"

# Target GitHub Releases repository info
GITHUB_REPO = os.environ.get("NINEPETS_GITHUB_REPO", "TabNahida/9Pets")
RELEASE_TAG_LIVE2D = os.environ.get("NINEPETS_RELEASE_TAG_LIVE2D", "assets-live2d-v2")
RELEASE_TAG_SPINE = os.environ.get("NINEPETS_RELEASE_TAG_SPINE", "assets-spine-v2")
RELEASE_TAG_CODEX = os.environ.get("NINEPETS_RELEASE_TAG_CODEX", "assets-codex-v2")
RELEASE_TAG_MEDIA = os.environ.get("NINEPETS_RELEASE_TAG_MEDIA", "assets-media-v2")

# Codex Pet sprite sheet geometry
CODEX_CELL_W = 192
CODEX_CELL_H = 208
CODEX_COLS = 8
CODEX_ROWS = 9
CODEX_STATE_SPECS = [
    ("idle", 6, 10),
    ("running-right", 8, 12),
    ("running-left", 8, 12),
    ("waving", 4, 10),
    ("jumping", 5, 12),
    ("failed", 8, 10),
    ("waiting", 6, 10),
    ("running", 6, 12),
    ("review", 6, 10),
]


def release_download_url(tag: str, filename: str) -> str:
    return f"https://github.com/{GITHUB_REPO}/releases/download/{tag}/{filename}"
