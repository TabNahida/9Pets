"""Enrich Registry v1 characters & index with Reverse: 1999 game metadata.

Adds:
- rarity (2-6 stars) & afflatus (Beast/Plant/Star/Mineral/Spirit/Intellect) from configs/enrichment/arcanist_meta.json
- releaseVersion & releaseSortKey inferred from default skin upstream path (vXaY_ -> X.Y, sXX_ -> SXX, else 1.0)
- signatureUrl (official handwritten Arcanist signature from ArcanistMap.json)
- huijiUrl (direct link to res1999.huijiwiki.com/wiki/<nameZh>)
- clean displayName fixes (e.g. 37, 6) and garment lore fallback
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote

from PIL import Image

from pipeline.config import ASSET_CACHE_DIR, CONFIGS_DIR, DOCS_DIR, DOCS_REGISTRY_DIR, UPSTREAM_CDN_BASE, UPSTREAM_RAW_BASE
from pipeline.sync.upstream import extract_repo_path

ENRICHMENT_FILE = CONFIGS_DIR / "enrichment" / "arcanist_meta.json"
DOCS_SIGNATURES_DIR = DOCS_DIR / "assets" / "signatures"

VERSION_PREFIX_RE = re.compile(r"/(?:v(\d+)a(\d+)|s(\d+))_", re.IGNORECASE)


def _norm(s: str | None) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", str(s or "").lower())


def load_enrichment_map() -> dict[str, dict[str, Any]]:
    if not ENRICHMENT_FILE.exists():
        return {}
    raw = json.loads(ENRICHMENT_FILE.read_text(encoding="utf-8"))
    by_norm: dict[str, dict[str, Any]] = {}
    for k, v in raw.items():
        by_norm[_norm(k)] = v
    return by_norm


def load_arcanist_raw_map(cache_dir: Path = ASSET_CACHE_DIR) -> dict[str, dict[str, Any]]:
    path = cache_dir / "mappings" / "ArcanistMap.json"
    if not path.exists():
        return {}
    items = json.loads(path.read_text(encoding="utf-8"))
    return {str(c.get("id", "")).strip(): c for c in items}


def infer_release_version(raw_char: dict[str, Any] | None) -> tuple[str, int]:
    """Infer character release version & sortable integer from default skin asset path."""
    if not raw_char:
        return ("1.0", 100)
    skins = raw_char.get("live2d") or []
    if not skins:
        return ("1.0", 100)
    first = skins[0]
    for field in ("spine", "cubism", "alternateSpine"):
        val = str(first.get(field) or "")
        m = VERSION_PREFIX_RE.search(val)
        if m:
            if m.group(1) and m.group(2):
                maj, minor = int(m.group(1)), int(m.group(2))
                return (f"{maj}.{minor}", maj * 100 + minor)
            if m.group(3):
                snum = int(m.group(3))
                # S01 collab ran around 2.8, S02 around 3.9
                sort_val = 285 if snum == 1 else (395 if snum == 2 else 300 + snum)
                return (f"S{snum:02d}", sort_val)
    return ("1.0", 100)


def enrich_character_dict(
    char: dict[str, Any],
    enrichment_map: dict[str, dict[str, Any]],
    raw_arcanists: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    cid = str(char.get("charId", ""))
    raw_char = raw_arcanists.get(cid)
    hit = enrichment_map.get(_norm(char.get("nameZh"))) or enrichment_map.get(_norm(char.get("nameEn")))

    rarity = hit["rarity"] if hit else None
    afflatus = hit["afflatus"] if hit else ""
    rel_ver, rel_sort = infer_release_version(raw_char)

    # Prefer official English name from kornblume when ArcanistMap uses verbose wording (e.g. Thirty-seven -> 37)
    if hit and hit.get("nameEn"):
        char["nameEn"] = hit["nameEn"]

    sig_url = ""
    if raw_char:
        sig_rel = extract_repo_path(raw_char.get("signature"))
        if sig_rel:
            local_sig = ASSET_CACHE_DIR / sig_rel
            if local_sig.exists():
                DOCS_SIGNATURES_DIR.mkdir(parents=True, exist_ok=True)
                out_sig = DOCS_SIGNATURES_DIR / f"{cid}.webp"
                if not out_sig.exists() or out_sig.stat().st_mtime < local_sig.stat().st_mtime:
                    try:
                        with Image.open(local_sig) as im:
                            rgba = im.convert("RGBA")
                            bbox = rgba.getchannel("A").getbbox()
                            if bbox:
                                rgba = rgba.crop(bbox)
                            rgba.thumbnail((320, 120), Image.Resampling.LANCZOS)
                            rgba.save(out_sig, format="WEBP", quality=86, method=4)
                    except Exception:
                        pass
                if out_sig.exists():
                    sig_url = f"assets/signatures/{cid}.webp"
            if not sig_url:
                sig_url = f"{UPSTREAM_RAW_BASE}/{sig_rel}"

    # Fill missing skinDescription from long raw `des` quote (e.g. Regulus 302501)
    raw_skins_by_id = {str(s.get("id", "")): s for s in (raw_char.get("live2d") or [])} if raw_char else {}
    for sk in char.get("skins") or []:
        rs = raw_skins_by_id.get(str(sk.get("skinId", "")))
        if rs and not sk.get("skinDescription"):
            raw_des = str(rs.get("des") or "").strip()
            if len(raw_des) > 10 and raw_des not in ("初始皮肤", "进阶皮肤", "高级皮肤"):
                sk["skinDescription"] = raw_des

    name_zh = str(char.get("nameZh") or "").strip()
    huiji_url = f"https://res1999.huijiwiki.com/wiki/{quote(name_zh)}" if name_zh and name_zh != "???" else ""

    char["rarity"] = rarity
    char["afflatus"] = afflatus
    char["releaseVersion"] = rel_ver
    char["releaseSortKey"] = rel_sort
    char["signatureUrl"] = sig_url
    char["huijiUrl"] = huiji_url
    return char


def enrich_registry_in_place(registry_dir: Path = DOCS_REGISTRY_DIR) -> dict[str, int]:
    enrichment_map = load_enrichment_map()
    raw_arcanists = load_arcanist_raw_map()

    index_path = registry_dir / "index.json"
    index_data = json.loads(index_path.read_text(encoding="utf-8"))

    index_data["upstreamCdnBase"] = UPSTREAM_CDN_BASE
    enriched_count = 0
    standing_count = 0
    for item in index_data.get("characters", []):
        if item.get("profileOnly"):
            continue  # CN records already include their version, rarity and afflatus.
        cid = item["charId"]
        detail_path = registry_dir / "characters" / f"{cid}.json"
        if not detail_path.exists():
            continue
        detail = json.loads(detail_path.read_text(encoding="utf-8"))
        char = enrich_character_dict(detail["character"], enrichment_map, raw_arcanists)
        detail["character"] = char
        detail_path.write_text(json.dumps(detail, ensure_ascii=False, indent=2), encoding="utf-8")

        item["nameEn"] = char["nameEn"]
        item["rarity"] = char["rarity"]
        item["afflatus"] = char["afflatus"]
        item["releaseVersion"] = char["releaseVersion"]
        item["releaseSortKey"] = char["releaseSortKey"]
        item["hasStandingSpine"] = any(s.get("models", {}).get("standingSpine") for s in char.get("skins", []))
        standing_count += sum(1 for s in char.get("skins", []) if s.get("models", {}).get("standingSpine"))
        if char["rarity"] and char["afflatus"]:
            enriched_count += 1

    if isinstance(index_data.get("stats"), dict):
        index_data["stats"]["standingSpineModels"] = standing_count
    index_path.write_text(json.dumps(index_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"total": len(index_data.get("characters", [])), "enriched": enriched_count}


def main() -> None:
    stats = enrich_registry_in_place()
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
