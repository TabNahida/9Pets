"""Deterministic ZIP packager for GitHub Releases and downstream software formats.

Outputs ready-to-upload Release archives under `release-assets/<tag>/`:
- `assets-live2d-v2`: Standardized Live2D Cubism 3/4 model bundles
- `assets-spine-v2`: Standardized Standing Spine & Chibi Spine bundles
- `assets-codex-v2`: Codex Pet spritesheet packages (reusing existing verified Codex zips or freshly built ones)
"""

from __future__ import annotations

import hashlib
import shutil
import zipfile
from dataclasses import dataclass
from pathlib import Path

from pipeline.config import (
    RELEASE_DIR,
    RELEASE_TAG_CODEX,
    RELEASE_TAG_LIVE2D,
    RELEASE_TAG_SPINE,
    release_download_url,
)

ZIP_FIXED_DATE = (2026, 1, 1, 0, 0, 0)


@dataclass
class ArtifactBundle:
    format_id: str        # "live2d-std" | "spine-standing" | "spine-chibi" | "codex-normal" | "codex-cute"
    release_tag: str
    filename: str
    local_path: str
    download_url: str
    bytes: int
    sha256: str


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def zip_directory_deterministic(src_dir: Path, zip_path: Path, root_folder_name: str) -> tuple[int, str]:
    """Create a deterministic ZIP containing `root_folder_name/...`."""
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_zip = zip_path.with_suffix(".zip.tmp")
    files = sorted(p for p in src_dir.rglob("*") if p.is_file())
    with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for fp in files:
            rel = fp.relative_to(src_dir).as_posix()
            info = zipfile.ZipInfo(f"{root_folder_name}/{rel}", date_time=ZIP_FIXED_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, fp.read_bytes())
    tmp_zip.replace(zip_path)
    return zip_path.stat().st_size, file_sha256(zip_path)


def package_canonical_dir(
    canonical_dir: Path,
    *,
    format_id: str,
    release_tag: str,
    package_stem: str,
    release_root: Path = RELEASE_DIR,
) -> ArtifactBundle:
    filename = f"{package_stem}.zip"
    zip_path = release_root / release_tag / filename
    size_bytes, sha = zip_directory_deterministic(canonical_dir, zip_path, package_stem)
    return ArtifactBundle(
        format_id=format_id,
        release_tag=release_tag,
        filename=filename,
        local_path=str(zip_path),
        download_url=release_download_url(release_tag, filename),
        bytes=size_bytes,
        sha256=sha,
    )


def stage_codex_zip(
    src_zip: Path,
    *,
    format_id: str,
    filename: str | None = None,
    release_root: Path = RELEASE_DIR,
) -> ArtifactBundle | None:
    """Copy an existing verified Codex pet zip into release-assets/assets-codex-v2/."""
    if not src_zip.exists():
        return None
    out_name = filename or src_zip.name
    dst = release_root / RELEASE_TAG_CODEX / out_name
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists() or dst.stat().st_size != src_zip.stat().st_size:
        shutil.copy2(src_zip, dst)
    return ArtifactBundle(
        format_id=format_id,
        release_tag=RELEASE_TAG_CODEX,
        filename=out_name,
        local_path=str(dst),
        download_url=release_download_url(RELEASE_TAG_CODEX, out_name),
        bytes=dst.stat().st_size,
        sha256=file_sha256(dst),
    )


def release_tag_for_format(format_id: str) -> str:
    if format_id == "live2d-std":
        return RELEASE_TAG_LIVE2D
    if format_id in ("spine-standing", "spine-chibi", "spine-sd"):
        return RELEASE_TAG_SPINE
    return RELEASE_TAG_CODEX
