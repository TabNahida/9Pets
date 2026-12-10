"""Spine model sanitizer (supports both Standing Spine and Chibi Room/Fight Spine).

Splits raw Reverse: 1999 Spine folders into clean, self-contained bundles:
- Detects exact Spine binary version from .skel header (e.g. 4.2.36 / 3.8.95)
- Parses .atlas to copy ONLY referenced texture pages (excludes unused *_bloom.png!)
- Detects Premultiplied Alpha (pma) metadata
- Separates chibi `room` and `fight` variants cleanly so users & software know which file to load
"""

from __future__ import annotations

import json
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

VERSION_RE = re.compile(rb"(\d+\.\d+\.\d+)")


@dataclass
class SpineVariantInfo:
    variant: str  # "standing" | "room" | "fight" | "ui"
    skel_file: str
    atlas_file: str
    textures: list[str]
    spine_version: str
    pma: bool = False


@dataclass
class SpineSanitizeReport:
    source_dir: str
    output_dir: str
    kind: str  # "standing" | "chibi"
    variants: list[SpineVariantInfo] = field(default_factory=list)
    spine_versions: list[str] = field(default_factory=list)
    textures_copied: int = 0
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def detect_skel_version(skel_path: Path) -> str:
    raw = skel_path.read_bytes()[:96]
    m = VERSION_RE.search(raw)
    return m.group(1).decode("ascii") if m else "unknown"


def parse_atlas(atlas_path: Path) -> tuple[list[str], bool]:
    """Return (referenced_page_filenames, pma_flag) from a Spine .atlas file."""
    text = atlas_path.read_text(encoding="utf-8", errors="replace")
    pages: list[str] = []
    pma = False
    expect_page = True
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            expect_page = True
            continue
        if line.lower().startswith("pma:"):
            val = line.split(":", 1)[1].strip().lower()
            pma = val in ("true", "1", "yes")
        if expect_page and ":" not in line:
            pages.append(line)
            expect_page = False
    return pages, pma


def _pick_atlas_for_skel(source_dir: Path, skel_path: Path) -> Path | None:
    atlases = sorted(source_dir.glob("*.atlas")) + sorted(source_dir.glob("*.atlas.txt"))
    if not atlases:
        return None
    if len(atlases) == 1:
        return atlases[0]
    stem = skel_path.stem.lower()
    # Try prefix match
    for a in atlases:
        a_stem = a.name.lower().replace(".atlas.txt", "").replace(".atlas", "")
        if stem.startswith(a_stem) or a_stem in stem:
            return a
    return atlases[0]


def _classify_chibi_skels(source_dir: Path) -> list[tuple[str, Path]]:
    """Return preferred ordered list of (variant_name, skel_path) for chibi Spine dirs.

    Prefers .skel files matching the folder's own 6-digit skin ID (e.g. 311303 in v3a1_311303_alf).
    """
    m = re.search(r"(?:^|_)(\d{6,8})(?:_|$)", source_dir.name)
    folder_sid = m.group(1) if m else ""
    skels = sorted(
        source_dir.glob("*.skel"),
        key=lambda p: (0 if (folder_sid and folder_sid in p.name) else 1, p.name),
    )
    picked: dict[str, Path] = {}
    for sk in skels:
        n = sk.stem.lower()
        if n.endswith("_room") and "room" not in picked:
            picked["room"] = sk
        elif n.endswith("_fight") and "fight" not in picked:
            picked["fight"] = sk
        elif n.endswith("_ui") and "ui" not in picked:
            picked["ui"] = sk
    # Fallback if a chibi dir uses a non-standard skel name
    if not picked and skels:
        picked["fight"] = skels[0]
    order = ["room", "fight"]
    return [(k, picked[k]) for k in order if k in picked]


def _classify_standing_skels(source_dir: Path) -> list[tuple[str, Path]]:
    skels = sorted(source_dir.glob("*.skel"))
    if not skels:
        return []
    # Prefer *_p.skel or first .skel
    preferred = [s for s in skels if s.stem.lower().endswith("_p")]
    chosen = preferred[0] if preferred else skels[0]
    return [("standing", chosen)]


def _write_spine_readme(out_dir: Path, char_name: str, skin_name: str, kind: str, variants: list[SpineVariantInfo]) -> None:
    kind_label = (
        "Full-Proportion Standing Portrait Spine (立绘 Spine — 非Q版)"
        if kind == "standing"
        else "In-Game SD Character Spine (局内小人 Spine — 含荒原 room 与战斗 fight)"
    )
    lines = [
        f"9Pets Standardized Spine Package — {kind_label}",
        "==============================================================",
        f"Character : {char_name}",
        f"Skin      : {skin_name}",
        f"Category  : {'portrait-spine (non-chibi)' if kind == 'standing' else 'ingame-sd-spine (room + fight)'}",
        "Source    : Reverse: 1999 (sanitized for cross-software compatibility)",
        "",
        "Included variants:",
    ]
    for v in variants:
        lines.append(
            f"- {v.variant}/ -> {v.skel_file} + {v.atlas_file} (Spine {v.spine_version}, PMA={v.pma})"
        )
    lines.extend(
        [
            "",
            "How to use:",
            "- Spine Viewer / Skeleton Viewer: Open the .skel file (use matching Spine runtime version above)",
            "- PixiJS / Unity / Godot / Desktop Pet: Load the variant folder (.skel + .atlas + .png)",
            "- For desktop pets: `room/` is the Wilderness/Suitcase SD animation set (natural walk/idle); `fight/` is the battle animation set.",
        ]
    )
    (out_dir / "README.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def sanitize_spine_model(
    source_dir: Path,
    output_dir: Path,
    *,
    kind: str,  # "standing" | "chibi"
    char_name: str = "",
    skin_name: str = "",
    meta_extra: dict[str, Any] | None = None,
) -> SpineSanitizeReport:
    report = SpineSanitizeReport(source_dir=str(source_dir), output_dir=str(output_dir), kind=kind)

    selected = _classify_standing_skels(source_dir) if kind == "standing" else _classify_chibi_skels(source_dir)
    if not selected:
        report.errors.append(f"No *.skel found in {source_dir}")
        return report

    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    versions_seen: set[str] = set()
    for variant_name, skel_path in selected:
        atlas_path = _pick_atlas_for_skel(source_dir, skel_path)
        if not atlas_path:
            report.errors.append(f"No .atlas found for {skel_path.name} in {source_dir}")
            continue

        pages, pma = parse_atlas(atlas_path)
        if not pages:
            report.errors.append(f"Empty page list in {atlas_path.name}")
            continue

        v_dir = output_dir / variant_name
        v_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(skel_path, v_dir / skel_path.name)
        shutil.copy2(atlas_path, v_dir / atlas_path.name)

        copied_pages: list[str] = []
        for page in pages:
            src_page = source_dir / page
            if not src_page.exists():
                # Case-insensitive fallback
                matches = [p for p in source_dir.iterdir() if p.name.lower() == page.lower()]
                src_page = matches[0] if matches else src_page
            if not src_page.exists():
                report.errors.append(f"Missing atlas page {page} for {skel_path.name}")
                continue
            shutil.copy2(src_page, v_dir / page)
            copied_pages.append(page)
            report.textures_copied += 1

        s_ver = detect_skel_version(skel_path)
        versions_seen.add(s_ver)
        report.variants.append(
            SpineVariantInfo(
                variant=variant_name,
                skel_file=skel_path.name,
                atlas_file=atlas_path.name,
                textures=copied_pages,
                spine_version=s_ver,
                pma=pma,
            )
        )

    report.spine_versions = sorted(versions_seen)
    if not report.variants:
        report.errors.append(f"No valid Spine variants produced from {source_dir}")
        return report

    meta_payload = {
        "format": f"spine-{kind}-canonical",
        "schemaVersion": 2,
        "kind": kind,
        "modelClass": "portrait-spine" if kind == "standing" else "ingame-sd-spine",
        "isPortrait": kind == "standing",
        "isInGameSD": kind != "standing",
        "spineVersions": report.spine_versions,
        "variants": [
            {
                "name": v.variant,
                "dir": v.variant,
                "skel": f"{v.variant}/{v.skel_file}",
                "atlas": f"{v.variant}/{v.atlas_file}",
                "textures": [f"{v.variant}/{t}" for t in v.textures],
                "spineVersion": v.spine_version,
                "pma": v.pma,
            }
            for v in report.variants
        ],
        **(meta_extra or {}),
    }
    (output_dir / "9pets-meta.json").write_text(
        json.dumps(meta_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    _write_spine_readme(output_dir, char_name or source_dir.name, skin_name or "Default", kind, report.variants)
    return report
