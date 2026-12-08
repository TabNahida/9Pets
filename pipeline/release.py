"""GitHub Releases publisher for 9Pets v2 model archives.

Creates releases (if absent) and uploads all `.zip` archives under `release-assets/<tag>/`
using `gh release create` and `gh release upload --clobber` in safe batches.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import time
from pathlib import Path

from pipeline.config import (
    GITHUB_REPO,
    RELEASE_DIR,
    RELEASE_TAG_CODEX,
    RELEASE_TAG_LIVE2D,
    RELEASE_TAG_SPINE,
)

RELEASE_DESCRIPTIONS = {
    RELEASE_TAG_LIVE2D: (
        "9Pets v2 Standardized Live2D Cubism Models",
        "Sanitized Reverse: 1999 Live2D Cubism 3/4 model packages ready for Live2DViewerEX, "
        "Wallpaper Engine, VTube Studio, OBS, and Web Cubism SDK.",
    ),
    RELEASE_TAG_SPINE: (
        "9Pets v2 Standardized Spine Models (Standing + Chibi)",
        "Sanitized Reverse: 1999 Standing Spine (rolesstory) and Chibi Spine (room/fight) "
        "model packages ready for Spine Viewer, PixiJS, Unity, Godot, and desktop pets.",
    ),
    RELEASE_TAG_CODEX: (
        "9Pets v2 Codex Pet Packages",
        "Codex-compatible 9-state spritesheet pet packages for Reverse: 1999 characters.",
    ),
}


def ensure_release(repo: str, tag: str, *, dry_run: bool = False) -> None:
    title, notes = RELEASE_DESCRIPTIONS.get(tag, (f"9Pets {tag}", f"Model assets for {tag}"))
    check = subprocess.run(
        ["gh", "release", "view", tag, "--repo", repo],
        capture_output=True,
        text=True,
        check=False,
    )
    if check.returncode == 0:
        return
    cmd = ["gh", "release", "create", tag, "--repo", repo, "--title", title, "--notes", notes]
    if dry_run:
        print("[dry-run]", " ".join(cmd))
        return
    subprocess.run(cmd, check=True)


def list_existing_assets(repo: str, tag: str) -> dict[str, int]:
    proc = subprocess.run(
        ["gh", "release", "view", tag, "--repo", repo, "--json", "assets"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return {}
    try:
        data = json.loads(proc.stdout)
        return {a["name"]: int(a.get("size", 0)) for a in data.get("assets", [])}
    except Exception:
        return {}


def publish_tag(
    tag: str,
    *,
    repo: str = GITHUB_REPO,
    release_dir: Path = RELEASE_DIR,
    batch_size: int = 20,
    force: bool = False,
    dry_run: bool = False,
) -> dict[str, int]:
    tag_dir = release_dir / tag
    if not tag_dir.exists():
        print(f"Skip {tag}: directory {tag_dir} does not exist.")
        return {"total": 0, "uploaded": 0, "skipped": 0}

    zips = sorted(tag_dir.glob("*.zip"))
    if not zips:
        print(f"Skip {tag}: no .zip files found.")
        return {"total": 0, "uploaded": 0, "skipped": 0}

    ensure_release(repo, tag, dry_run=dry_run)
    existing = {} if (force or dry_run) else list_existing_assets(repo, tag)

    to_upload: list[Path] = []
    skipped = 0
    for zp in zips:
        if not force and existing.get(zp.name) == zp.stat().st_size:
            skipped += 1
            continue
        to_upload.append(zp)

    print(f"[{tag}] total={len(zips)}, to_upload={len(to_upload)}, unchanged_skipped={skipped}", flush=True)

    uploaded = 0
    for i in range(0, len(to_upload), batch_size):
        batch = to_upload[i : i + batch_size]
        cmd = ["gh", "release", "upload", tag, "--repo", repo, "--clobber"] + [str(p) for p in batch]
        if dry_run:
            print(f"[dry-run] upload batch {i // batch_size + 1}: {len(batch)} files -> {tag}", flush=True)
        else:
            for attempt in range(1, 4):
                res = subprocess.run(cmd, check=False)
                if res.returncode == 0:
                    break
                print(f"  retry {attempt}/3 for batch {i // batch_size + 1} ({tag})...", flush=True)
                time.sleep(3 * attempt)
            else:
                raise RuntimeError(f"Failed uploading batch {i // batch_size + 1} to {tag}")
            uploaded += len(batch)
            print(f"  uploaded {uploaded}/{len(to_upload)} files to {tag}", flush=True)

    return {"total": len(zips), "uploaded": uploaded, "skipped": skipped}


def main() -> None:
    parser = argparse.ArgumentParser(description="Upload 9Pets v2 packages to GitHub Releases.")
    parser.add_argument("--repo", default=GITHUB_REPO, help="GitHub repo owner/name.")
    parser.add_argument("--tag", help="Only publish a specific release tag.")
    parser.add_argument("--batch-size", type=int, default=20)
    parser.add_argument("--force", action="store_true", help="Re-upload even if file size matches.")
    parser.add_argument("--dry-run", action="store_true", help="Print actions without uploading.")
    args = parser.parse_args()

    tags = [args.tag] if args.tag else [RELEASE_TAG_LIVE2D, RELEASE_TAG_SPINE, RELEASE_TAG_CODEX]
    for tag in tags:
        publish_tag(
            tag,
            repo=args.repo,
            batch_size=args.batch_size,
            force=args.force,
            dry_run=args.dry_run,
        )


if __name__ == "__main__":
    main()
