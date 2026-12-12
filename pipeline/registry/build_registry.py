"""Generates lightweight Registry v1 static JSON API and compressed WebP thumbnails.

Outputs under `docs/registry/v1/`:
- `index.json`                Compact character-level index (~140 entries, < 200 KB)
- `characters/<char_id>.json` Per-character full detail (all skins, models, Release download links, QA)
And under `docs/assets/thumbs/`:
- `char-<char_id>.webp`       Character portrait thumbnail (<= 240px wide, WebP quality 82)
- `skin-<skin_id>.webp`       Skin icon thumbnail (<= 200px wide, WebP quality 82)
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

from pipeline.config import (
    ASSET_CACHE_DIR,
    DOCS_REGISTRY_DIR,
    DOCS_THUMBS_DIR,
    GITHUB_REPO,
    RELEASE_TAG_CODEX,
    RELEASE_TAG_LIVE2D,
    RELEASE_TAG_SPINE,
    UPSTREAM_CDN_BASE,
    UPSTREAM_RAW_BASE,
)
from pipeline.enrich import enrich_character_dict, load_arcanist_raw_map, load_enrichment_map
from pipeline.registry.profiles import append_profiles, available_profiles


def make_smart_portrait_card(src: Path, dst: Path, out_w: int = 480, out_h: int = 640, *, force: bool = False) -> bool:
    """Create a crisp 3:4 portrait dossier thumbnail from full-body transparent art.

    - Trims outer transparent padding cleanly.
    - For tall full-body portraits (aspect h/w > 1.35): frames the upper bust/head region
      with generous top breathing room (~5%) so faces are razor-sharp and never clipped.
    - For wide/square non-humanoid characters (e.g. APPLe, Door, Ms. Radio): fits whole subject
      centered inside the 3:4 frame with clean padding so nothing gets cut off.
    """
    if not src.exists():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not force and dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime and dst.stat().st_size > 4000:
        return True
    try:
        with Image.open(src) as im:
            rgba = im.convert("RGBA")
            bbox = rgba.getchannel("A").getbbox()
            if not bbox:
                return False
            trimmed = rgba.crop(bbox)
            tw, th = trimmed.size
            if tw < 16 or th < 16:
                return False

            canvas = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
            target_ratio = out_h / out_w  # 1.3333 (3:4)

            if th / tw > 1.42:
                # Tall portrait: frame upper ~58% height, anchored near top so head & upper torso shine
                crop_h = int(round(th * 0.60))
                crop_w = int(round(crop_h / target_ratio))
                # Ensure we don't zoom in too hard if width is narrow
                if crop_w < tw * 0.72:
                    crop_w = int(round(tw * 0.82))
                    crop_h = int(round(crop_w * target_ratio))
                crop_h = min(th, crop_h)

                # Center horizontally on the upper-torso alpha center of mass (so tilted poses stay centered!)
                upper_band = trimmed.crop((0, 0, tw, max(1, int(th * 0.38))))
                ub = upper_band.getchannel("A").getbbox()
                center_x = (ub[0] + ub[2]) / 2.0 if ub else (tw / 2.0)

                left = int(round(center_x - crop_w / 2.0))
                right = left + crop_w
                # Extract with transparent padding if crop extends beyond trimmed edges
                region = Image.new("RGBA", (crop_w, crop_h), (0, 0, 0, 0))
                src_l = max(0, left)
                src_r = min(tw, right)
                paste_x = src_l - left
                if src_r > src_l:
                    piece = trimmed.crop((src_l, 0, src_r, crop_h))
                    region.alpha_composite(piece, (paste_x, 0))

                # Fit into canvas with slight top margin (4%)
                pad_top = int(round(out_h * 0.04))
                inner_h = out_h - pad_top
                scale = min(out_w / region.width, inner_h / region.height)
                nw = max(1, int(round(region.width * scale)))
                nh = max(1, int(round(region.height * scale)))
                resized = region.resize((nw, nh), Image.Resampling.LANCZOS)
                canvas.alpha_composite(resized, ((out_w - nw) // 2, pad_top))
            else:
                # Square/wide or compact object character (e.g., APPLe, Door, Ms. Radio): contain cleanly
                pad_x = int(round(out_w * 0.08))
                pad_y = int(round(out_h * 0.08))
                scale = min((out_w - 2 * pad_x) / tw, (out_h - 2 * pad_y) / th)
                nw = max(1, int(round(tw * scale)))
                nh = max(1, int(round(th * scale)))
                resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
                canvas.alpha_composite(resized, ((out_w - nw) // 2, (out_h - nh) // 2))

            tmp = dst.with_suffix(".webp.tmp")
            canvas.save(tmp, format="WEBP", quality=88, method=4)
            tmp.replace(dst)
        return True
    except Exception:
        return False


def make_square_avatar(src: Path, dst: Path, size: int = 200, *, force: bool = False) -> bool:
    """Create a crisp square upper-bust avatar for skin switcher & headers."""
    if not src.exists():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not force and dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime and dst.stat().st_size > 1500:
        return True
    try:
        with Image.open(src) as im:
            rgba = im.convert("RGBA")
            bbox = rgba.getchannel("A").getbbox()
            if not bbox:
                return False
            trimmed = rgba.crop(bbox)
            tw, th = trimmed.size
            canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            if th / tw > 1.35:
                side = int(round(min(tw * 0.92, th * 0.45)))
                side = max(32, side)
                upper = trimmed.crop((0, 0, tw, max(1, int(th * 0.35))))
                ub = upper.getchannel("A").getbbox()
                cx = (ub[0] + ub[2]) / 2.0 if ub else tw / 2.0
                left = int(round(cx - side / 2.0))
                region = Image.new("RGBA", (side, side), (0, 0, 0, 0))
                sl = max(0, left)
                sr = min(tw, left + side)
                if sr > sl:
                    piece = trimmed.crop((sl, 0, sr, min(th, side)))
                    region.alpha_composite(piece, (sl - left, 0))
                resized = region.resize((size, size), Image.Resampling.LANCZOS)
                canvas.alpha_composite(resized, (0, 0))
            else:
                pad = int(round(size * 0.08))
                scale = min((size - 2 * pad) / tw, (size - 2 * pad) / th)
                nw = max(1, int(round(tw * scale)))
                nh = max(1, int(round(th * scale)))
                resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
                canvas.alpha_composite(resized, ((size - nw) // 2, (size - nh) // 2))
            tmp = dst.with_suffix(".webp.tmp")
            canvas.save(tmp, format="WEBP", quality=86, method=4)
            tmp.replace(dst)
        return True
    except Exception:
        return False


def generate_thumbnails(
    char_id: str,
    handbook_icon: str,
    skins: list[dict[str, Any]],
    cache_dir: Path = ASSET_CACHE_DIR,
    thumbs_dir: Path = DOCS_THUMBS_DIR,
    *,
    force: bool = True,
) -> tuple[str, dict[str, str]]:
    """Generate crisp 3:4 portrait cards for homepage & square avatars for skin lists."""
    skin_thumbs: dict[str, str] = {}
    first_skin_thumb = ""

    for skin in skins:
        sid = skin["skinId"]
        candidates = [
            skin.get("headiconPath", ""),
            f"singlebg/handbookheroicon/{sid}.png",
            skin.get("storeArtPath", ""),
            handbook_icon,
        ]
        dst = thumbs_dir / f"skin-{sid}.webp"
        rel = f"assets/thumbs/skin-{sid}.webp"
        made = False
        for c in candidates:
            if c and make_square_avatar(cache_dir / c, dst, size=200, force=force):
                made = True
                break
        if made:
            skin_thumbs[sid] = rel
            if not first_skin_thumb:
                first_skin_thumb = rel

    # Character homepage dossier card: 3:4 smart bust crop from ultra-high-res headicon_img!
    char_dst = thumbs_dir / f"char-{char_id}.webp"
    char_rel = f"assets/thumbs/char-{char_id}.webp"
    char_candidates = (
        [s.get("headiconPath", "") for s in skins if s.get("isDefault")]
        + [s.get("headiconPath", "") for s in skins]
        + [handbook_icon]
    )
    char_thumb = ""
    for c in char_candidates:
        if c and make_smart_portrait_card(cache_dir / c, char_dst, out_w=480, out_h=640, force=force):
            char_thumb = char_rel
            break
    if not char_thumb:
        char_thumb = first_skin_thumb

    return char_thumb, skin_thumbs


def write_registry(
    characters_full: list[dict[str, Any]],
    qa_summary: dict[str, Any],
    registry_dir: Path = DOCS_REGISTRY_DIR,
) -> dict[str, Any]:
    """Write `index.json` and per-character JSON files."""
    chars_dir = registry_dir / "characters"
    chars_dir.mkdir(parents=True, exist_ok=True)

    # Clean stale character files
    profiles = available_profiles(registry_dir)
    valid_names = {f"{c['charId']}.json" for c in characters_full + profiles}
    for old in chars_dir.glob("*.json"):
        if old.name not in valid_names:
            old.unlink()

    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    index_items: list[dict[str, Any]] = []

    stats = {
        "characters": len(characters_full),
        "skins": 0,
        "live2dModels": 0,
        "standingSpineModels": 0,
        "chibiSpineModels": 0,
        "codexPackages": 0,
    }

    enrichment_map = load_enrichment_map()
    raw_arcanists = load_arcanist_raw_map()

    for char in characters_full:
        enrich_character_dict(char, enrichment_map, raw_arcanists)
        skins = char["skins"]
        stats["skins"] += len(skins)
        has_l2d = any(s["models"].get("live2d") for s in skins)
        has_standing_sp = any(s["models"].get("standingSpine") for s in skins)
        has_chibi_sp = any(s["models"].get("chibiSpine") for s in skins)
        has_codex = any(
            any(a["formatId"].startswith("codex-") for a in s["artifacts"])
            for s in skins
        )

        stats["live2dModels"] += sum(1 for s in skins if s["models"].get("live2d"))
        stats["standingSpineModels"] += sum(1 for s in skins if s["models"].get("standingSpine"))
        stats["chibiSpineModels"] += sum(1 for s in skins if s["models"].get("chibiSpine"))
        stats["codexPackages"] += sum(
            sum(1 for a in s["artifacts"] if a["formatId"].startswith("codex-"))
            for s in skins
        )

        grades = [s["qa"]["grade"] for s in skins]
        best_grade = "A" if "A" in grades else ("B" if "B" in grades else ("C" if "C" in grades else "FAIL"))

        # Write full character JSON
        char_payload = {
            "schemaVersion": 2,
            "generatedAt": generated_at,
            "character": char,
        }
        (chars_dir / f"{char['charId']}.json").write_text(
            json.dumps(char_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        # Compact search tokens (skin names included so searching a skin finds the character!)
        skin_search = [
            f"{s['skinNameEn']} {s['skinNameZh']}".strip()
            for s in skins
            if not s["isDefault"]
        ]

        index_items.append(
            {
                "charId": char["charId"],
                "slug": char["slug"],
                "nameEn": char["nameEn"],
                "nameZh": char["nameZh"],
                "birthday": char["birthday"],
                "rarity": char.get("rarity"),
                "afflatus": char.get("afflatus", ""),
                "releaseVersion": char.get("releaseVersion", "1.0"),
                "releaseSortKey": char.get("releaseSortKey", 100),
                "thumb": char["thumb"],
                "skinCount": len(skins),
                "hasLive2D": has_l2d,
                "hasStandingSpine": has_standing_sp,
                "hasChibiSpine": has_chibi_sp,
                "hasCodex": has_codex,
                "bestGrade": best_grade,
                "skinNames": skin_search,
                "detailUrl": f"registry/v1/characters/{char['charId']}.json",
            }
        )

    index_payload = {
        "schemaVersion": 2,
        "generatedAt": generated_at,
        "repo": GITHUB_REPO,
        "upstreamCdnBase": UPSTREAM_CDN_BASE,
        "upstreamRawBase": UPSTREAM_RAW_BASE,
        "releaseTags": {
            "live2d": RELEASE_TAG_LIVE2D,
            "spine": RELEASE_TAG_SPINE,
            "codex": RELEASE_TAG_CODEX,
        },
        "stats": stats,
        "qaSummary": qa_summary,
        "characters": index_items,
    }

    append_profiles(index_payload, profiles, registry_dir)
    (registry_dir / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return index_payload
