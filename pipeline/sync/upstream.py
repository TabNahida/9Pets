"""Incremental upstream sync for myssal/Reverse-1999-CN-Asset.

Downloads updated mapping JSON files and uses git sparse-checkout (blobless shallow clone)
to fetch ONLY new/missing Live2D, chibi Spine, standing Spine (rolesstory/rolesprefab/*_p),
and portrait/headicon assets into ASSET_CACHE_DIR.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import stat
import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from pipeline.config import (
    ASSET_CACHE_DIR,
    TMP_DIR,
    UPSTREAM_RAW_BASE,
    UPSTREAM_REPO_URL,
)

MAPPING_FILES = [
    "mappings/ArcanistMap.json",
    "mappings/StorySpriteMap.json",
    "mappings/GeneralMap.json",
]


def extract_repo_path(url_or_path: str | None) -> str:
    if not url_or_path:
        return ""
    value = str(url_or_path).strip()
    if not value:
        return ""
    if value.startswith(("http://", "https://")):
        parsed = urlparse(value)
        parts = [p for p in parsed.path.split("/") if p]
        # /myssal/Reverse-1999-CN-Asset/tree/master/<repo_path...>
        if len(parts) >= 5 and parts[2] in ("tree", "blob"):
            return "/".join(parts[4:]).strip("/")
        if len(parts) >= 4 and parts[2] == "master":
            return "/".join(parts[3:]).strip("/")
        return ""
    return value.strip("/")


def is_specific_asset_dir(repo_path: str, prefix: str) -> bool:
    norm = repo_path.strip("/")
    pref = prefix.strip("/")
    if not norm.startswith(pref + "/"):
        return False
    tail = norm[len(pref) + 1 :]
    return bool(tail) and "/" not in tail


def download_raw_file(repo_path: str, dest: Path) -> None:
    url = f"{UPSTREAM_RAW_BASE}/{repo_path}"
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = Request(url, headers={"User-Agent": "9Pets-Sync/2.0"})
    with urlopen(req, timeout=60) as resp:
        data = resp.read()
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(dest)


def sync_mappings(cache_dir: Path = ASSET_CACHE_DIR) -> dict[str, Any]:
    results: dict[str, Any] = {}
    for rel in MAPPING_FILES:
        dest = cache_dir / rel
        old_count = None
        if dest.exists():
            try:
                old_data = json.loads(dest.read_text(encoding="utf-8"))
                old_count = len(old_data) if isinstance(old_data, (list, dict)) else None
            except Exception:
                old_count = None
        download_raw_file(rel, dest)
        new_data = json.loads(dest.read_text(encoding="utf-8"))
        new_count = len(new_data) if isinstance(new_data, (list, dict)) else None
        results[rel] = {"old": old_count, "new": new_count}
    return results


def _skin_id_from_path(repo_path: str) -> str | None:
    """Extract 6-to-8-digit skin ID like 300701 or 30660001 from a path segment."""
    m = re.search(r"(?:^|[_/])(\d{6,8})(?:[_/]|$)", repo_path)
    return m.group(1) if m else None


def collect_required_paths(cache_dir: Path = ASSET_CACHE_DIR) -> dict[str, list[str]]:
    """Collect all upstream repo paths needed for playable Arcanists & their skins."""
    arcanists = json.loads((cache_dir / "mappings/ArcanistMap.json").read_text(encoding="utf-8"))
    story_sprites = json.loads(
        (cache_dir / "mappings/StorySpriteMap.json").read_text(encoding="utf-8")
    )

    live2d_dirs: set[str] = set()
    chibi_spine_dirs: set[str] = set()
    standing_spine_dirs: set[str] = set()
    singlebg_files: set[str] = set()

    # Track all skin IDs & character names from ArcanistMap
    arcanist_skin_ids: set[str] = set()
    arcanist_char_ids: set[str] = set()
    skins_missing_live2d: set[str] = set()

    for char in arcanists:
        char_id = str(char.get("id", "")).strip()
        if char_id:
            arcanist_char_ids.add(char_id)
            singlebg_files.add(f"singlebg/handbookheroicon/{char_id}.png")
        sig = extract_repo_path(char.get("signature"))
        if sig:
            singlebg_files.add(sig)

        for skin in char.get("live2d", []) or []:
            skin_id = str(skin.get("id", "")).strip()
            if skin_id:
                arcanist_skin_ids.add(skin_id)
                singlebg_files.add(f"singlebg/headicon_img/{skin_id}.png")
                singlebg_files.add(f"singlebg/store/{skin_id}.png")

            cubism = extract_repo_path(skin.get("cubism"))
            if is_specific_asset_dir(cubism, "live2d/roles"):
                live2d_dirs.add(cubism)
            else:
                if skin_id:
                    skins_missing_live2d.add(skin_id)

            spine = extract_repo_path(skin.get("spine"))
            if is_specific_asset_dir(spine, "roles"):
                chibi_spine_dirs.add(spine)
                sp_sid = _skin_id_from_path(spine)
                if sp_sid:
                    arcanist_skin_ids.add(sp_sid)
                    if not is_specific_asset_dir(cubism, "live2d/roles"):
                        skins_missing_live2d.add(sp_sid)

    # Match standing Spine prefabs from StorySpriteMap for playable Arcanist skins
    for entry in story_sprites:
        sp = extract_repo_path(entry.get("spine"))
        if not sp.startswith("rolesstory/rolesprefab/"):
            continue
        sid = _skin_id_from_path(sp)
        if not sid:
            continue
        # Include standing Spine if it belongs to a playable skin ID (or matches char prefix)
        if sid in arcanist_skin_ids or sid[:4] in arcanist_char_ids:
            standing_spine_dirs.add(sp)

    return {
        "live2d_dirs": sorted(live2d_dirs),
        "chibi_spine_dirs": sorted(chibi_spine_dirs),
        "standing_spine_dirs": sorted(standing_spine_dirs),
        "singlebg_files": sorted(singlebg_files),
        "skins_missing_live2d": sorted(skins_missing_live2d),
    }


def build_local_id_index(root: Path) -> dict[str, Path]:
    """Map 6-to-8-digit skin IDs to existing local directories (handles vXaY_ prefix renames)."""
    index: dict[str, Path] = {}
    if not root.exists():
        return index
    for entry in sorted(root.iterdir()):
        if not entry.is_dir():
            continue
        if not any(entry.iterdir()):
            continue
        m = re.search(r"(?:^|_)(\d{6,8})(?:_|$)", entry.name)
        if m:
            # Prefer exact non-prefixed or non-_s folders when multiple exist
            sid = m.group(1)
            if sid not in index or (index[sid].name.endswith("_s") and not entry.name.endswith("_s")):
                index[sid] = entry
    return index


def find_missing_paths(required: dict[str, list[str]], cache_dir: Path = ASSET_CACHE_DIR) -> dict[str, list[str]]:
    local_l2d_ids = build_local_id_index(cache_dir / "live2d" / "roles")
    local_role_ids = build_local_id_index(cache_dir / "roles")
    local_story_ids = build_local_id_index(cache_dir / "rolesstory" / "rolesprefab")

    missing_dirs: list[str] = []
    for key, id_idx in (
        ("live2d_dirs", local_l2d_ids),
        ("chibi_spine_dirs", local_role_ids),
        ("standing_spine_dirs", local_story_ids),
    ):
        for rel in required[key]:
            target = cache_dir / rel
            if target.exists() and any(target.iterdir()):
                continue
            sid = _skin_id_from_path(rel)
            if sid and sid in id_idx:
                continue
            missing_dirs.append(rel)

    missing_files: list[str] = []
    for rel in required["singlebg_files"]:
        if rel.startswith("singlebg/store/"):
            continue
        if not (cache_dir / rel).exists():
            missing_files.append(rel)

    return {
        "missing_dirs": sorted(missing_dirs),
        "missing_files": sorted(missing_files),
    }


def _list_remote_top_dirs(stage: Path, prefix: str) -> dict[str, list[str]]:
    """List top-level directories under `prefix` in the blobless clone and index by 6-digit skin ID."""
    proc = subprocess.run(
        ["git", "-C", str(stage), "ls-tree", "--name-only", "HEAD", f"{prefix}/"],
        capture_output=True,
        text=True,
        check=False,
    )
    by_id: dict[str, list[str]] = {}
    if proc.returncode != 0:
        return by_id
    for line in proc.stdout.splitlines():
        rel = line.strip().strip("/")
        if not rel:
            continue
        sid = _skin_id_from_path(rel)
        if sid:
            by_id.setdefault(sid, []).append(rel)
    return by_id


def _force_rmtree(path: Path) -> None:
    def _onexc(func, p, _err):
        try:
            os.chmod(p, stat.S_IWRITE)
            func(p)
        except OSError:
            pass
    if path.exists():
        shutil.rmtree(path, onexc=_onexc)


def sparse_fetch_paths(
    paths: list[str],
    cache_dir: Path = ASSET_CACHE_DIR,
    staging_dir: Path | None = None,
    extra_standing_skin_ids: list[str] | None = None,
) -> dict[str, int]:
    """Fetch requested repo paths via shallow blobless git sparse-checkout and copy into cache_dir."""
    if not paths:
        return {"copied_files": 0, "requested_paths": 0}

    stage = staging_dir or (TMP_DIR / "upstream-sparse")
    _force_rmtree(stage)
    stage.parent.mkdir(parents=True, exist_ok=True)

    # 1. Shallow blobless clone without checkout
    subprocess.run(
        [
            "git",
            "clone",
            "--depth=1",
            "--filter=blob:none",
            "--no-checkout",
            UPSTREAM_REPO_URL,
            str(stage),
        ],
        check=True,
    )

    # 2. Resolve exact remote paths (handles vXaY_ prefix discrepancies in ArcanistMap vs repo tree)
    remote_l2d = _list_remote_top_dirs(stage, "live2d/roles")
    remote_roles = _list_remote_top_dirs(stage, "roles")
    remote_story = _list_remote_top_dirs(stage, "rolesstory/rolesprefab")

    resolved_paths: set[str] = set()
    for rel in paths:
        sid = _skin_id_from_path(rel)
        if rel.startswith("live2d/roles/") and sid and sid in remote_l2d:
            resolved_paths.update(remote_l2d[sid])
        elif rel.startswith("roles/") and sid and sid in remote_roles:
            # Prefer non-_s directories unless specifically requested
            for cand in remote_roles[sid]:
                if not cand.endswith("_s") or rel.endswith("_s"):
                    resolved_paths.add(cand)
        elif rel.startswith("rolesstory/rolesprefab/") and sid and sid in remote_story:
            resolved_paths.update(remote_story[sid])
        else:
            resolved_paths.add(rel)

    # Also catch ANY standing Spine in rolesstory/rolesprefab/*_p whose 6-digit ID belongs to a missing-live2d skin
    local_story_ids = build_local_id_index(cache_dir / "rolesstory" / "rolesprefab")
    for sid in extra_standing_skin_ids or []:
        if sid not in local_story_ids and sid in remote_story:
            resolved_paths.update(remote_story[sid])
    sorted_resolved = sorted(resolved_paths)

    # 3. Configure sparse-checkout (no-cone mode supports both exact files and directories)
    subprocess.run(
        ["git", "-C", str(stage), "sparse-checkout", "init", "--no-cone"],
        check=True,
    )
    sparse_patterns = "\n".join(f"/{p}" for p in sorted_resolved) + "\n"
    subprocess.run(
        ["git", "-C", str(stage), "sparse-checkout", "set", "--stdin"],
        input=sparse_patterns,
        text=True,
        check=True,
    )

    # 4. Checkout only the matched paths
    subprocess.run(["git", "-C", str(stage), "checkout", "HEAD"], check=True)

    # 5. Copy fetched files into cache_dir
    copied = 0
    for rel in sorted_resolved:
        src = stage / rel
        if not src.exists():
            continue
        dst = cache_dir / rel
        if src.is_dir():
            for file in src.rglob("*"):
                if file.is_file():
                    out = dst / file.relative_to(src)
                    out.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(file, out)
                    copied += 1
        elif src.is_file():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            copied += 1

    # Clean up staging repo to save disk space
    shutil.rmtree(stage, ignore_errors=True)
    return {"copied_files": copied, "requested_paths": len(paths), "resolved_paths": len(sorted_resolved)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync latest Reverse-1999-CN-Asset data.")
    parser.add_argument("--mappings-only", action="store_true", help="Only update mappings/*.json and report diff.")
    parser.add_argument("--dry-run", action="store_true", help="Compute missing paths without downloading assets.")
    parser.add_argument("--include-singlebg", action="store_true", help="Also fetch missing singlebg icons/store art.")
    args = parser.parse_args()

    print("Syncing mapping files...")
    map_stats = sync_mappings()
    print(json.dumps(map_stats, indent=2, ensure_ascii=False))

    required = collect_required_paths()
    missing = find_missing_paths(required)
    print(
        json.dumps(
            {
                "required_counts": {k: len(v) for k, v in required.items()},
                "missing_dirs_count": len(missing["missing_dirs"]),
                "missing_files_count": len(missing["missing_files"]),
                "sample_missing_dirs": missing["missing_dirs"][:20],
            },
            indent=2,
            ensure_ascii=False,
        )
    )

    if args.mappings_only or args.dry_run:
        return

    fetch_list = list(missing["missing_dirs"])
    if args.include_singlebg:
        fetch_list.extend(missing["missing_files"])

    print(f"Fetching {len(fetch_list)} missing paths via git sparse-checkout...")
    result = sparse_fetch_paths(fetch_list, extra_standing_skin_ids=required["skins_missing_live2d"])
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
