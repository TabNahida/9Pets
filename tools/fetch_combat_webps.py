"""Download and optimize compact official WebP icons for the 9Pets Combat Simulator.

Fetches from upstream myssal/Reverse-1999-CN-Asset (raw.githubusercontent.com):
  - All 119 official Psychube icons -> docs/assets/psychubes/<stem>.webp (~350 KB total)
  - All 419 official Character Skill icons -> docs/assets/skills/<stem>.webp (~1.2 MB total)
  - Starter enemy Spines (2 default dummies) -> docs/assets/enemies/<folder>/ (~400 KB total)
  - Top 24 enemy headicons -> docs/assets/enemies/headicons/<stem>.webp (~70 KB total)

This ensures instant, zero-latency card art, psychube picker icons, and immediate animated
enemy Spines on both localhost and GitHub Pages without external CDN lag or failures.
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import re
import urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
COMBAT = DOCS / "registry" / "v1" / "combat"
RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master"


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "9Pets-AssetSync/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return resp.read()


def download_webp(rel_url: str, out_path: Path, max_size: int = 128, quality: int = 78) -> tuple[bool, int]:
    if out_path.exists() and out_path.stat().st_size > 100:
        return True, out_path.stat().st_size
    try:
        raw = fetch_bytes(f"{RAW_BASE}/{rel_url}")
        im = Image.open(io.BytesIO(raw))
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA")
        im.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="WEBP", quality=quality, method=5)
        return True, out_path.stat().st_size
    except Exception:
        return False, 0


def download_enemy_spine(spine: dict) -> tuple[bool, int]:
    folder = spine["dir"].split("/")[-1]
    out_dir = DOCS / "assets" / "enemies" / folder
    out_dir.mkdir(parents=True, exist_ok=True)
    total = 0
    for fname in (spine["skel"], spine["atlas"]):
        out = out_dir / fname
        if not out.exists() or out.stat().st_size < 10:
            data = fetch_bytes(f"{RAW_BASE}/{spine['dir']}/{fname}")
            out.write_bytes(data)
        total += out.stat().st_size

    atlas_txt = (out_dir / spine["atlas"]).read_text(encoding="utf-8", errors="ignore")
    pages = [
        line.strip()
        for line in atlas_txt.splitlines()
        if re.search(r"\.(png|webp|jpg|jpeg)$", line.strip(), re.I) and ":" not in line
    ]
    for page in pages:
        out = out_dir / page
        if not out.exists() or out.stat().st_size < 10:
            data = fetch_bytes(f"{RAW_BASE}/{spine['dir']}/{page}")
            out.write_bytes(data)
        total += out.stat().st_size
    return True, total


def main() -> None:
    chars = json.loads((COMBAT / "characters.json").read_text(encoding="utf-8"))["characters"]
    psychs = json.loads((COMBAT / "psychubes.json").read_text(encoding="utf-8"))["psychubes"]
    enemies = json.loads((COMBAT / "enemies.json").read_text(encoding="utf-8"))["enemies"]

    tasks: list[tuple[str, str, Path, int]] = []

    seen_skills: set[str] = set()
    for ch in chars:
        for sk in ch.get("skills", []):
            icon = sk.get("icon")
            if icon and icon not in seen_skills:
                seen_skills.add(icon)
                stem = Path(icon).stem
                tasks.append(("skill", f"singlebg/fight/skill/{icon}", DOCS / "assets" / "skills" / f"{stem}.webp", 128))

    seen_psy: set[str] = set()
    for p in psychs:
        icon = p.get("icon")
        if icon and icon not in seen_psy:
            seen_psy.add(icon)
            stem = Path(icon).stem
            tasks.append(("psy", f"singlebg/equip_defaulticon/{icon}", DOCS / "assets" / "psychubes" / f"{stem}.webp", 128))

    seen_mon: set[str] = set()
    for e in enemies[:30]:
        icon = e.get("icon")
        if icon and icon not in seen_mon:
            seen_mon.add(icon)
            stem = Path(icon).stem
            tasks.append(("mon", f"singlebg/headicon_monster/{icon}", DOCS / "assets" / "enemies" / "headicons" / f"{stem}.webp", 96))

    counts = {"skill": [0, 0, 0], "psy": [0, 0, 0], "mon": [0, 0, 0]}

    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as ex:
        fut_map = {
            ex.submit(download_webp, rel, out, sz): kind
            for kind, rel, out, sz in tasks
        }
        for fut in concurrent.futures.as_completed(fut_map):
            kind = fut_map[fut]
            ok, nbytes = fut.result()
            counts[kind][0] += 1 if ok else 0
            counts[kind][1] += 1
            counts[kind][2] += nbytes

    for k, (ok, tot, nb) in counts.items():
        print(f"[{k}] {ok}/{tot} WebPs ({nb / 1024:.1f} KB)")

    # Download starter dummy Spines (top 2 dummies) so enemies render immediately on page load
    starter_ids = {"enemy_dummy_single", "enemy_dummy_aoe"}
    spine_bytes = 0
    for e in enemies:
        if e["id"] in starter_ids:
            ok, nb = download_enemy_spine(e["spine"])
            spine_bytes += nb
            print(f"[enemy spine] {e['id']} ({e['spine']['dir']}): {nb / 1024:.1f} KB")
    print(f"Total starter enemy spines: {spine_bytes / 1024:.1f} KB")


if __name__ == "__main__":
    main()
