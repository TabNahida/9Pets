"""Live2D Cubism 3/4 model sanitizer.

Fixes raw Reverse: 1999 Live2D game dumps so third-party software (Live2DViewerEX,
Wallpaper Engine, VTube Studio, OBS, Web Cubism SDK, desktop pets) can load them cleanly:

1. Index-safe texture cleanup:
   - Never deletes intermediate texture slots (which shifts textureIndex in .moc3 and corrupts UVs!).
   - Replaces unused *_bloom.png and missing effect textures (noise_*, mask_*) with a 1x1 transparent PNG.
   - Removes trailing bloom-only slots ONLY if safe (actually keeping exact length with 1x1 PNG is 100% safe
     and only costs ~70 bytes!).
2. Motion3 metadata repair:
   - Recomputes Meta.CurveCount, TotalSegmentCount, TotalPointCount, UserDataCount, TotalUserDataSize.
3. Expressions registration:
   - Scans expressions/*.exp3.json and registers them in FileReferences.Expressions.
4. Semantic Motions grouping:
   - Organizes motions into Idle, TapBody, Special, Talk, Mood (plus preserves all motions).
5. Standard Groups & HitAreas:
   - Adds EyeBlink / LipSync groups and Head / Body HitAreas if absent.
"""

from __future__ import annotations

import base64
import json
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

# 1x1 fully transparent RGBA PNG (67 bytes)
TRANSPARENT_1X1_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYPgPAAEDAQDABJzQAAAAAElFTkSuQmCC"
)

BLOOM_RE = re.compile(r"(?:^|[/_-])bloom(?:[._-]|$)", re.IGNORECASE)
EFFECT_NOISE_RE = re.compile(r"^(?:noise|mask|glow|smoke|ma)_", re.IGNORECASE)

IDLE_KEYS = ("b_idle", "t_idle", "idle")
MOOD_KEYS = ("nanguo", "shengqi", "kaixin", "chijing", "haixiu", "yansu", "kongju", "yihuo", "kuqi", "liulei")
TAP_KEYS = ("diantou", "yaotou", "shenshou", "taishou", "tanshou", "jushou", "baishou", "guzhang", "xingli", "waitou", "baoxiong", "fumo", "sikao", "sisuo", "yuedu")


@dataclass
class Live2DSanitizeReport:
    source_dir: str
    output_dir: str
    model_json: str = ""
    moc3_file: str = ""
    textures_total: int = 0
    textures_kept: int = 0
    textures_bloom_replaced: int = 0
    textures_missing_replaced: int = 0
    motions_total: int = 0
    motions_repaired: int = 0
    expressions_total: int = 0
    expressions_registered: bool = False
    motion_groups: dict[str, int] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def count_motion_segments(curves: list[dict[str, Any]]) -> tuple[int, int]:
    total_segments = 0
    total_points = 0
    for curve in curves or []:
        segments = curve.get("Segments") or []
        pos = 0
        n = len(segments)
        while pos < n:
            if pos == 0:
                total_points += 1
                pos += 2
                if pos >= n:
                    break
            seg_type = segments[pos]
            if seg_type == 1:  # Bezier
                total_points += 3
                pos += 7
            else:  # Linear / Stepped / InverseStepped
                total_points += 1
                pos += 3
            total_segments += 1
    return total_segments, total_points


def repair_motion_data(motion: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    repaired = False
    meta = motion.get("Meta")
    if not isinstance(meta, dict):
        meta = {}
        motion["Meta"] = meta
        repaired = True

    curves = motion.get("Curves") or []
    curve_count = len(curves)
    seg_count, pt_count = count_motion_segments(curves)

    if meta.get("CurveCount") != curve_count:
        meta["CurveCount"] = curve_count
        repaired = True
    if meta.get("TotalSegmentCount") != seg_count:
        meta["TotalSegmentCount"] = seg_count
        repaired = True
    if meta.get("TotalPointCount") != pt_count:
        meta["TotalPointCount"] = pt_count
        repaired = True

    user_data = motion.get("UserData")
    if not isinstance(user_data, list):
        motion["UserData"] = []
        user_data = []
        repaired = True
    ud_count = len(user_data)
    ud_size = sum(len(str(item.get("Value") or "")) for item in user_data if isinstance(item, dict))
    if meta.get("UserDataCount") != ud_count:
        meta["UserDataCount"] = ud_count
        repaired = True
    if meta.get("TotalUserDataSize") != ud_size:
        meta["TotalUserDataSize"] = ud_size
        repaired = True

    return motion, repaired


def classify_motion_group(filename: str) -> str:
    stem = filename.lower().replace(".motion3.json", "")
    if any(stem == k or stem.endswith("_" + k) for k in IDLE_KEYS):
        return "Idle"
    if stem.startswith("t_"):
        if any(k in stem for k in MOOD_KEYS):
            return "Mood"
        return "Talk"
    if any(k in stem for k in TAP_KEYS):
        return "TapBody"
    return "Special"


def _has_non_bloom_sibling(tex_path: str, all_textures: list[str]) -> bool:
    norm = tex_path.replace("\\", "/").lower()
    stripped = re.sub(r"_bloom(?=(?:_\d+)?\.png$)", "", norm)
    stripped = re.sub(r"bloom_", "", stripped)
    for other in all_textures:
        o = other.replace("\\", "/").lower()
        if o == norm:
            continue
        if o == stripped:
            return True
    return False


def _is_bloom_texture(tex_path: str, all_textures: list[str]) -> bool:
    name = Path(tex_path).name
    if not BLOOM_RE.search(name):
        return False
    # Only replace bloom if there's at least one non-bloom character texture
    non_bloom = [t for t in all_textures if not BLOOM_RE.search(Path(t).name)]
    return bool(non_bloom) or _has_non_bloom_sibling(tex_path, all_textures)


def _write_usage_readme(out_dir: Path, char_name: str, skin_name: str, model_filename: str) -> None:
    text = f"""9Pets Standardized Live2D Cubism Package
========================================
Character : {char_name}
Skin      : {skin_name}
Entry File: {model_filename}
Source    : Reverse: 1999 (sanitized for cross-software compatibility)

What was cleaned automatically:
- Bloom & missing effect texture slots replaced with a 1x1 transparent placeholder
  (preserving exact textureIndex slots so .moc3 meshes never glitch)
- Motion3 Meta counts (CurveCount / TotalSegmentCount / TotalPointCount) verified & repaired
- Expressions registered in model3.json
- Motions organized into Idle / TapBody / Special / Mood / Talk groups

How to use:
- Live2DViewerEX: Import -> Add Local Model -> select `{model_filename}`
- Wallpaper Engine / Web / OBS: Point your Live2D Cubism 3/4 player to `{model_filename}`
- VTube Studio: Copy this folder into `StreamingAssets/Live2DModels/` (basic playback)
"""
    (out_dir / "README.txt").write_text(text, encoding="utf-8")


def sanitize_live2d_model(
    source_dir: Path,
    output_dir: Path,
    *,
    char_name: str = "",
    skin_name: str = "",
    meta_extra: dict[str, Any] | None = None,
) -> Live2DSanitizeReport:
    report = Live2DSanitizeReport(source_dir=str(source_dir), output_dir=str(output_dir))

    m3_files = sorted(source_dir.glob("*.model3.json"))
    if not m3_files:
        report.errors.append(f"No *.model3.json found in {source_dir}")
        return report

    src_model_json = m3_files[0]
    report.model_json = src_model_json.name
    try:
        model_data = json.loads(src_model_json.read_text(encoding="utf-8"))
    except Exception as exc:
        report.errors.append(f"Invalid JSON in {src_model_json.name}: {exc}")
        return report

    fr = model_data.setdefault("FileReferences", {})
    moc_name = fr.get("Moc") or ""
    src_moc = source_dir / moc_name
    if not moc_name or not src_moc.exists():
        # Fallback: locate first .moc3 in source_dir
        moc_candidates = sorted(source_dir.glob("*.moc3"))
        if moc_candidates:
            src_moc = moc_candidates[0]
            moc_name = src_moc.name
            fr["Moc"] = moc_name
            report.warnings.append(f"Recovered missing Moc reference -> {moc_name}")
        else:
            report.errors.append(f"Missing .moc3 file in {source_dir}")
            return report

    report.moc3_file = moc_name

    # Prepare clean output dir
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "textures").mkdir(exist_ok=True)

    # Copy .moc3 and optional auxiliary files (physics, pose, displayinfo, userdata)
    shutil.copy2(src_moc, output_dir / moc_name)
    for aux_key in ("Physics", "Pose", "DisplayInfo", "UserData"):
        aux_rel = fr.get(aux_key)
        if isinstance(aux_rel, str) and aux_rel:
            aux_src = source_dir / aux_rel
            if aux_src.exists():
                aux_dst = output_dir / aux_rel
                aux_dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(aux_src, aux_dst)
            else:
                fr[aux_key] = None
                report.warnings.append(f"Cleared missing {aux_key} ref: {aux_rel}")

    # 1. Index-safe texture sanitization
    raw_textures = list(fr.get("Textures") or [])
    report.textures_total = len(raw_textures)
    cleaned_textures: list[str] = []
    empty_tex_rel = "textures/_empty.png"
    wrote_empty = False

    def ensure_empty_tex() -> str:
        nonlocal wrote_empty
        if not wrote_empty:
            (output_dir / empty_tex_rel).write_bytes(TRANSPARENT_1X1_PNG)
            wrote_empty = True
        return empty_tex_rel

    for raw_tex in raw_textures:
        norm_tex = str(raw_tex).replace("\\", "/")
        src_tex = source_dir / norm_tex
        if _is_bloom_texture(norm_tex, raw_textures):
            cleaned_textures.append(ensure_empty_tex())
            report.textures_bloom_replaced += 1
            continue
        if not src_tex.exists():
            cleaned_textures.append(ensure_empty_tex())
            report.textures_missing_replaced += 1
            report.warnings.append(f"Replaced missing texture slot with transparent 1x1: {norm_tex}")
            continue
        # Copy genuine texture
        dst_tex = output_dir / norm_tex
        dst_tex.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_tex, dst_tex)
        cleaned_textures.append(norm_tex)
        report.textures_kept += 1

    if report.textures_kept == 0:
        report.errors.append("No valid character texture files survived sanitization")
    fr["Textures"] = cleaned_textures

    # 2. Repair & copy motions, organize into semantic groups
    src_motions_dir = source_dir / "motions"
    motion_groups: dict[str, list[dict[str, Any]]] = {}
    motion_names_all: list[str] = []

    if src_motions_dir.exists():
        dst_motions_dir = output_dir / "motions"
        dst_motions_dir.mkdir(exist_ok=True)
        for mf in sorted(src_motions_dir.glob("*.motion3.json")):
            if mf.name.startswith(".9pets-"):
                continue
            try:
                m_data = json.loads(mf.read_text(encoding="utf-8"))
                m_data, was_repaired = repair_motion_data(m_data)
                if was_repaired:
                    report.motions_repaired += 1
                (dst_motions_dir / mf.name).write_text(
                    json.dumps(m_data, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )
                rel_motion = f"motions/{mf.name}"
                grp = classify_motion_group(mf.name)
                entry = {"File": rel_motion, "FadeInTime": 0.35, "FadeOutTime": 0.35}
                motion_groups.setdefault(grp, []).append(entry)
                motion_names_all.append(mf.name)
                report.motions_total += 1
            except Exception as exc:
                report.warnings.append(f"Skipped corrupt motion {mf.name}: {exc}")

    # Guarantee an Idle group if motions exist
    if "Idle" not in motion_groups and motion_names_all:
        motion_groups["Idle"] = [{"File": f"motions/{motion_names_all[0]}", "FadeInTime": 0.35, "FadeOutTime": 0.35}]

    # Order groups nicely
    ordered_groups: dict[str, list[dict[str, Any]]] = {}
    for gname in ("Idle", "TapBody", "Special", "Mood", "Talk"):
        if gname in motion_groups:
            ordered_groups[gname] = motion_groups[gname]
    fr["Motions"] = ordered_groups
    report.motion_groups = {k: len(v) for k, v in ordered_groups.items()}

    # 3. Copy & register expressions
    src_expr_dir = source_dir / "expressions"
    expressions_list: list[dict[str, str]] = []
    if src_expr_dir.exists():
        dst_expr_dir = output_dir / "expressions"
        dst_expr_dir.mkdir(exist_ok=True)
        for ef in sorted(src_expr_dir.glob("*.exp3.json")):
            shutil.copy2(ef, dst_expr_dir / ef.name)
            expressions_list.append(
                {
                    "Name": ef.name.replace(".exp3.json", ""),
                    "File": f"expressions/{ef.name}",
                }
            )
    if expressions_list:
        fr["Expressions"] = expressions_list
        report.expressions_total = len(expressions_list)
        report.expressions_registered = True

    # 4. Ensure standard Groups & HitAreas
    groups = model_data.get("Groups")
    if not isinstance(groups, list) or not groups:
        model_data["Groups"] = [
            {"Target": "Parameter", "Name": "EyeBlink", "Ids": ["ParamEyeLOpen", "ParamEyeROpen"]},
            {"Target": "Parameter", "Name": "LipSync", "Ids": ["ParamMouthOpenY"]},
        ]

    if not model_data.get("HitAreas"):
        model_data["HitAreas"] = [
            {"Id": "HitAreaHead", "Name": "Head"},
            {"Id": "HitAreaBody", "Name": "Body"},
        ]

    # Write cleaned model3.json
    (output_dir / src_model_json.name).write_text(
        json.dumps(model_data, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    # Write 9pets-meta.json & README.txt
    meta_payload = {
        "format": "live2d-cubism3-canonical",
        "schemaVersion": 2,
        "entryFile": src_model_json.name,
        "moc3": moc_name,
        "textures": cleaned_textures,
        "motionGroups": ordered_groups,
        "expressions": [e["Name"] for e in expressions_list],
        "sanitization": {
            "texturesKept": report.textures_kept,
            "bloomSlotsReplaced": report.textures_bloom_replaced,
            "missingSlotsReplaced": report.textures_missing_replaced,
            "motionsRepaired": report.motions_repaired,
        },
        **(meta_extra or {}),
    }
    (output_dir / "9pets-meta.json").write_text(
        json.dumps(meta_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    _write_usage_readme(output_dir, char_name or source_dir.name, skin_name or "Default", src_model_json.name)

    return report
