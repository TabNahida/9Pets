"""End-to-end 9Pets v2 build orchestrator.

Runs:
1. Catalog discovery from Reverse-1999-CN-Asset (ArcanistMap + StorySpriteMap + local cache)
2. Live2D & Spine sanitization -> dist/canonical/
3. Deterministic ZIP packaging -> release-assets/<tag>/
4. Automated QA report -> dist/qa/
5. Registry v1 JSON + compressed WebP thumbnails -> docs/registry/v1/ & docs/assets/thumbs/
"""

from __future__ import annotations

import argparse
import json
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

from pipeline.catalog import CharacterRecord, load_catalog
from pipeline.config import (
    ASSET_CACHE_DIR,
    CANONICAL_DIR,
    DOCS_DIR,
    DOCS_REGISTRY_DIR,
    DOCS_THUMBS_DIR,
    QA_DIR,
    RELEASE_DIR,
    RELEASE_TAG_LIVE2D,
    RELEASE_TAG_SPINE,
    ROOT,
)
from pipeline.exporters.packager import ArtifactBundle, package_canonical_dir, stage_codex_zip
from pipeline.qa.verify import SkinQAResult, grade_skin, write_qa_reports
from pipeline.registry.build_registry import generate_thumbnails, write_registry
from pipeline.sanitize.live2d import sanitize_live2d_model
from pipeline.sanitize.spine import sanitize_spine_model


def _find_legacy_codex_zips() -> dict[str, Path]:
    """Map lowercase package name -> existing verified Codex zip under docs/downloads/ (if present)."""
    found: dict[str, Path] = {}
    dl_dir = DOCS_DIR / "downloads"
    if not dl_dir.exists():
        return found
    for zp in dl_dir.glob("9Pets-*.zip"):
        found[zp.stem.lower()] = zp
    return found


def _lookup_legacy_codex(
    legacy_zips: dict[str, Path],
    char_slug: str,
    skin_slug: str,
    *,
    cute: bool,
) -> Path | None:
    prefix = "9pets-cute-" if cute else "9pets-"
    key = f"{prefix}{char_slug}-{skin_slug}".lower()
    if key in legacy_zips:
        return legacy_zips[key]
    if skin_slug.lower() == "default":
        alt = f"{prefix}{char_slug}".lower()
        if alt in legacy_zips:
            return legacy_zips[alt]
    return None


def build_all(
    *,
    only_char: str | None = None,
    skip_zip: bool = False,
    stage_legacy_codex: bool = True,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    catalog: list[CharacterRecord] = load_catalog(ASSET_CACHE_DIR)
    if only_char:
        q = only_char.strip().lower()
        catalog = [
            c
            for c in catalog
            if q in (c.char_id.lower(), c.slug.lower(), c.name_en.lower(), c.name_zh.lower())
        ]
        if not catalog:
            raise SystemExit(f"No character matched --only={only_char!r}")

    legacy_zips = _find_legacy_codex_zips() if stage_legacy_codex else {}
    qa_results: list[SkinQAResult] = []
    characters_full: list[dict[str, Any]] = []

    print(f"Building {len(catalog)} characters from {ASSET_CACHE_DIR}...")

    for idx, char in enumerate(catalog, 1):
        skins_payload: list[dict[str, Any]] = []
        raw_skin_thumb_inputs: list[dict[str, Any]] = []

        for skin in char.skins:
            sid = skin.skin_id
            base_meta = {
                "charId": char.char_id,
                "charNameEn": char.name_en,
                "charNameZh": char.name_zh,
                "skinId": sid,
                "skinNameEn": skin.skin_name_en,
                "skinNameZh": skin.skin_name_zh,
                "isDefault": skin.is_default,
            }

            l2d_report = None
            standing_sp_report = None
            chibi_sp_report = None
            models_info: dict[str, Any] = {}
            artifacts: list[ArtifactBundle] = []

            # 1. Live2D Standing Model
            if skin.live2d_dir:
                src_l2d = ASSET_CACHE_DIR / skin.live2d_dir
                out_l2d = CANONICAL_DIR / "live2d" / sid
                l2d_report = sanitize_live2d_model(
                    src_l2d,
                    out_l2d,
                    char_name=f"{char.name_en} ({char.name_zh})",
                    skin_name=f"{skin.skin_name_en} ({skin.skin_name_zh})",
                    meta_extra=base_meta,
                )
                if not l2d_report.errors:
                    models_info["live2d"] = {
                        "modelClass": "portrait-live2d",
                        "localPath": f"models/live2d/{sid}/{l2d_report.model_json}",
                        "upstreamDir": skin.live2d_dir,
                        "entryFile": l2d_report.model_json,
                        "texturesKept": l2d_report.textures_kept,
                        "bloomReplaced": l2d_report.textures_bloom_replaced,
                        "missingReplaced": l2d_report.textures_missing_replaced,
                        "motionGroups": l2d_report.motion_groups,
                        "motionsTotal": l2d_report.motions_total,
                        "expressionsTotal": l2d_report.expressions_total,
                    }
                    if not skip_zip:
                        stem = f"9Pets-Live2D-{char.slug}-{skin.skin_slug}-{sid}"
                        artifacts.append(
                            package_canonical_dir(
                                out_l2d,
                                format_id="live2d-std",
                                release_tag=RELEASE_TAG_LIVE2D,
                                package_stem=stem,
                                release_root=RELEASE_DIR,
                            )
                        )

            # 2. Standing Spine Model (rolesstory/rolesprefab/*_p)
            if skin.standing_spine_dir:
                src_st = ASSET_CACHE_DIR / skin.standing_spine_dir
                out_st = CANONICAL_DIR / "spine-standing" / sid
                standing_sp_report = sanitize_spine_model(
                    src_st,
                    out_st,
                    kind="standing",
                    char_name=f"{char.name_en} ({char.name_zh})",
                    skin_name=f"{skin.skin_name_en} ({skin.skin_name_zh})",
                    meta_extra=base_meta,
                )
                if not standing_sp_report.errors and standing_sp_report.variants:
                    v = standing_sp_report.variants[0]
                    models_info["standingSpine"] = {
                        "modelClass": "portrait-spine",
                        "localSkel": f"models/spine-standing/{sid}/{v.variant}/{v.skel_file}",
                        "localAtlas": f"models/spine-standing/{sid}/{v.variant}/{v.atlas_file}",
                        "upstreamDir": skin.standing_spine_dir,
                        "skelFile": v.skel_file,
                        "atlasFile": v.atlas_file,
                        "spineVersion": v.spine_version,
                        "pma": v.pma,
                    }
                    if not skip_zip:
                        stem = f"9Pets-Spine-Standing-{char.slug}-{skin.skin_slug}-{sid}"
                        artifacts.append(
                            package_canonical_dir(
                                out_st,
                                format_id="spine-standing",
                                release_tag=RELEASE_TAG_SPINE,
                                package_stem=stem,
                                release_root=RELEASE_DIR,
                            )
                        )

            # 3. Chibi Spine Model (roles/* -> room + fight)
            if skin.chibi_spine_dir:
                src_ch = ASSET_CACHE_DIR / skin.chibi_spine_dir
                out_ch = CANONICAL_DIR / "spine-chibi" / sid
                chibi_sp_report = sanitize_spine_model(
                    src_ch,
                    out_ch,
                    kind="chibi",
                    char_name=f"{char.name_en} ({char.name_zh})",
                    skin_name=f"{skin.skin_name_en} ({skin.skin_name_zh})",
                    meta_extra=base_meta,
                )
                if not chibi_sp_report.errors and chibi_sp_report.variants:
                    models_info["chibiSpine"] = {
                        "modelClass": "ingame-sd-spine",
                        "upstreamDir": skin.chibi_spine_dir,
                        "spineVersions": chibi_sp_report.spine_versions,
                        "variants": [
                            {
                                "name": v.variant,
                                "localSkel": f"models/spine-chibi/{sid}/{v.variant}/{v.skel_file}",
                                "localAtlas": f"models/spine-chibi/{sid}/{v.variant}/{v.atlas_file}",
                                "skelFile": v.skel_file,
                                "atlasFile": v.atlas_file,
                                "spineVersion": v.spine_version,
                                "pma": v.pma,
                            }
                            for v in chibi_sp_report.variants
                        ],
                    }
                    if not skip_zip:
                        stem = f"9Pets-Spine-SD-{char.slug}-{skin.skin_slug}-{sid}"
                        artifacts.append(
                            package_canonical_dir(
                                out_ch,
                                format_id="spine-sd",
                                release_tag=RELEASE_TAG_SPINE,
                                package_stem=stem,
                                release_root=RELEASE_DIR,
                            )
                        )

            # 4. Stage existing verified Codex Pet ZIPs (if available & not skipped)
            if stage_legacy_codex and not skip_zip:
                for is_cute, fid in ((False, "codex-normal"), (True, "codex-cute")):
                    zp = _lookup_legacy_codex(legacy_zips, char.slug, skin.skin_slug, cute=is_cute)
                    if zp:
                        staged = stage_codex_zip(zp, format_id=fid, release_root=RELEASE_DIR)
                        if staged:
                            artifacts.append(staged)

            qa = grade_skin(
                skin_id=sid,
                char_id=char.char_id,
                char_name_en=char.name_en,
                char_name_zh=char.name_zh,
                skin_name_en=skin.skin_name_en,
                live2d_report=l2d_report,
                standing_spine_report=standing_sp_report,
                chibi_spine_report=chibi_sp_report,
            )
            qa_results.append(qa)

            raw_skin_thumb_inputs.append(
                {
                    "skinId": sid,
                    "isDefault": skin.is_default,
                    "headiconPath": skin.headicon_path,
                    "storeArtPath": skin.store_art_path,
                }
            )

            skins_payload.append(
                {
                    "skinId": sid,
                    "skinSlug": skin.skin_slug,
                    "skinNameEn": skin.skin_name_en,
                    "skinNameZh": skin.skin_name_zh,
                    "skinDescription": skin.skin_description,
                    "isDefault": skin.is_default,
                    "thumb": "",
                    "models": models_info,
                    "artifacts": [
                        {
                            "formatId": a.format_id,
                            "releaseTag": a.release_tag,
                            "filename": a.filename,
                            "downloadUrl": a.download_url,
                            "bytes": a.bytes,
                            "sha256": a.sha256,
                        }
                        for a in artifacts
                    ],
                    "qa": {
                        "grade": qa.grade,
                        "standingType": qa.standing_type,
                        "hasChibi": qa.has_chibi_model,
                        "spineVersions": qa.spine_versions,
                        "fixesApplied": qa.fixes_applied,
                        "warnings": qa.warnings,
                        "errors": qa.errors,
                    },
                }
            )

        char_thumb, skin_thumbs = generate_thumbnails(
            char.char_id,
            char.handbook_icon_path,
            raw_skin_thumb_inputs,
            cache_dir=ASSET_CACHE_DIR,
            thumbs_dir=DOCS_THUMBS_DIR,
        )
        for sp in skins_payload:
            sp["thumb"] = skin_thumbs.get(sp["skinId"], char_thumb)

        characters_full.append(
            {
                "charId": char.char_id,
                "slug": char.slug,
                "nameEn": char.name_en,
                "nameZh": char.name_zh,
                "birthday": char.birthday,
                "thumb": char_thumb,
                "skins": skins_payload,
            }
        )

        if idx % 25 == 0 or idx == len(catalog):
            print(f"  processed {idx}/{len(catalog)} characters ({time.perf_counter() - t0:.1f}s)")

    qa_summary = write_qa_reports(qa_results, QA_DIR)
    if only_char and (DOCS_REGISTRY_DIR / "index.json").exists():
        # Update only the rebuilt character JSON(s) without overwriting the full index
        for char in characters_full:
            char_payload = {
                "schemaVersion": 2,
                "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "character": char,
            }
            (DOCS_REGISTRY_DIR / "characters" / f"{char['charId']}.json").write_text(
                json.dumps(char_payload, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        index_payload = json.loads((DOCS_REGISTRY_DIR / "index.json").read_text(encoding="utf-8"))
        # Refresh bestGrade for updated chars in index
        by_id = {c["charId"]: c for c in characters_full}
        for item in index_payload.get("characters", []):
            if item["charId"] in by_id:
                grades = [s["qa"]["grade"] for s in by_id[item["charId"]]["skins"]]
                item["bestGrade"] = "A" if "A" in grades else ("B" if "B" in grades else ("C" if "C" in grades else "FAIL"))
        (DOCS_REGISTRY_DIR / "index.json").write_text(
            json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
    else:
        index_payload = write_registry(characters_full, qa_summary, registry_dir=DOCS_REGISTRY_DIR)
        (DOCS_REGISTRY_DIR / "qa-summary.json").write_text(
            json.dumps(qa_summary, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    elapsed = time.perf_counter() - t0
    print(f"Done in {elapsed:.1f}s.")
    print(json.dumps({"stats": index_payload["stats"], "qaSummary": qa_summary}, indent=2, ensure_ascii=False))
    return index_payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Build 9Pets v2 canonical models, Release zips, QA, and Registry.")
    parser.add_argument("--only", help="Build only a single character (ID, slug, EN or ZH name).")
    parser.add_argument("--skip-zip", action="store_true", help="Skip ZIP archive generation (fast dev iteration).")
    parser.add_argument("--no-legacy-codex", action="store_true", help="Do not stage legacy Codex ZIPs.")
    args = parser.parse_args()
    build_all(only_char=args.only, skip_zip=args.skip_zip, stage_legacy_codex=not args.no_legacy_codex)


if __name__ == "__main__":
    main()
