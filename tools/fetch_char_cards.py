"""Download official Reverse: 1999 character selection card cutouts (`singlebg/headicon_middle/`).

In the actual Reverse: 1999 client (`CommonHeroCard.lua`), character selection cards use
`ResUrl.getHeadIconMiddle(skin.retangleIcon)` — tall, transparent half-body portraits
composed specifically for the ~1:2.05 character cards in Squad Formation & Roster Selection.

Outputs crisp local WebPs under `docs/assets/cards/<charId>.webp` (~1.5 MB total for all 141).
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
COMBAT = DOCS / "registry" / "v1" / "combat"
CN_DIR = ROOT / "assets" / "source-cache" / "re1999-data" / "cn"
OUT_DIR = DOCS / "assets" / "cards"
RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master"


def fetch_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "9Pets-CardSync/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "9Pets-CardSync/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return resp.read()


def download_card(rel_file: str, out_path: Path) -> tuple[bool, int]:
    if out_path.exists() and out_path.stat().st_size > 200:
        return True, out_path.stat().st_size
    try:
        raw = fetch_bytes(f"{RAW_BASE}/singlebg/headicon_middle/{rel_file}")
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        # Keep crisp tall card proportion (max 220x520)
        im.thumbnail((220, 520), Image.Resampling.LANCZOS)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="WEBP", quality=80, method=5)
        return True, out_path.stat().st_size
    except Exception:
        return False, 0


def main() -> None:
    chars = json.loads((COMBAT / "characters.json").read_text(encoding="utf-8"))["characters"]
    # List available files in upstream singlebg/headicon_middle
    listing = fetch_json("https://api.github.com/repos/myssal/Reverse-1999-CN-Asset/contents/singlebg/headicon_middle")
    avail = {item["name"] for item in listing if isinstance(item, dict) and item.get("name")}
    print(f"Upstream headicon_middle files: {len(avail)}")

    # Map each character to its official default retangleIcon / skinId in headicon_middle
    tasks: list[tuple[str, str, Path]] = []
    missing: list[str] = []
    for ch in chars:
        cid = ch["id"]
        cands = []
        for sk in ch.get("skins", []):
            sid = str(sk.get("skinId") or "")
            if sid:
                cands.append(f"{sid}.png")
        cands.extend([f"{cid}01.png", f"{cid}02.png", f"{cid}.png"])
        hit = next((f for f in cands if f in avail), None)
        if hit:
            tasks.append((cid, hit, OUT_DIR / f"char-{cid}.webp"))
        else:
            missing.append(f"{cid}:{ch['nameZh']}")

    ok_n = 0
    tot_bytes = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as ex:
        futs = {ex.submit(download_card, fn, out): cid for cid, fn, out in tasks}
        for fut in concurrent.futures.as_completed(futs):
            ok, nb = fut.result()
            if ok:
                ok_n += 1
                tot_bytes += nb

    print(f"Downloaded official headicon_middle cards: {ok_n}/{len(chars)} ({tot_bytes / 1024:.1f} KB)")
    if missing:
        print(f"Missing ({len(missing)}): {missing[:15]}")


if __name__ == "__main__":
    main()
