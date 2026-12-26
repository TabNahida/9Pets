"""Verify Release archives and materialize the GitHub Pages directory (stdlib only)."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "pipeline/stream-packs.json"
DEFAULT = ROOT / "release-assets/assets-stream-v1"
ALLOWED = {".json", ".webp", ".webm", ".ogg", ".wav", ".png", ".moc3", ".skel", ".atlas", ".woff2", ".ttf", ".txt"}
MAX_SITE = 990_000_000


def sha(path):
    with path.open("rb") as raw:
        return hashlib.file_digest(raw, "sha256").hexdigest()


def inventory(src):
    offline = ROOT / "release-assets/assets-media-v2"
    packages = json.loads((ROOT / "docs/registry/v1/media/packs.json").read_text(encoding="utf-8"))
    summary = {}
    for name, metadata in packages.items():
        filename = name.replace("9pets-", "web-", 1)
        path = src / filename
        with zipfile.ZipFile(path) as z, zipfile.ZipFile(offline / name) as original:
            if set(z.namelist()) != set(original.namelist()) or len(z.infolist()) != metadata["count"]:
                raise ValueError(f"Incomplete: {filename}")
            if z.testzip() is not None:
                raise ValueError(f"Invalid CRC in {filename}")
            for item in z.infolist():
                if item.filename.endswith((".json", ".moc3")) and item.CRC != original.getinfo(item.filename).CRC:
                    raise ValueError(item.filename)
            summary[filename] = {
                "sha256": sha(path), "entries": len(z.infolist()),
                "bytes": sum(item.file_size for item in z.infolist()),
            }
    MANIFEST.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return summary


def destination(name):
    p = PurePosixPath(name)
    if (not name.startswith("reslib/") or "\\" in name or ":" in name or ".." in p.parts
            or (p.suffix not in ALLOWED and not name.endswith((".moc3.gz",".json.gz",".skel.gz"))) or p.as_posix() != name):
        raise ValueError(f"Invalid media path: {name}")
    if name.startswith("reslib/site/fonts/"):
        return Path("assets/fonts") / p.name
    return Path(name)


def include_battle_sounds(path, extra):
    """Expose only verified clips already referenced by the event catalogue."""
    if not extra:
        return 0
    data = json.loads(path.read_bytes())
    paths = set()
    for event in data["events"].values():
        entries = [event.get("common"), *event.get("layers", {}).get("common", [])]
        for entry in entries:
            if entry:
                paths.update(entry if isinstance(entry, list) else [entry])
    if extra - paths:
        raise ValueError(f"Unmapped battle sound: {sorted(extra - paths)}")
    data["hosted"] = sorted(set(data["hosted"]) | extra)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    delta = len(payload) - path.stat().st_size
    path.write_bytes(payload)
    return delta


def extract(src, site, index):
    files = set()
    battle_sounds = set()
    size = sum(p.stat().st_size for p in site.rglob("*") if p.is_file())
    for name, meta in index.items():
        if not re.fullmatch(r"web-[a-z-]+-\d{2}\.zip", name) or sha(src / name) != meta["sha256"]:
            raise ValueError(f"Checksum mismatch: {name}")
        with zipfile.ZipFile(src / name) as z:
            for item in z.infolist():
                rel = destination(item.filename)
                if rel in files:
                    raise ValueError(f"Duplicated asset: {rel}")
                files.add(rel)
                if name.startswith("web-voices-battle-"):
                    if rel.suffix != ".ogg" or not rel.is_relative_to("reslib/audio"):
                        raise ValueError(f"Invalid battle sound: {rel}")
                    battle_sounds.add(rel.relative_to("reslib/audio").as_posix())
                out = site / rel
                if not out.resolve().is_relative_to(site.resolve()):
                    raise ValueError(out)
                size += item.file_size
                if size > MAX_SITE:
                    raise ValueError(f"Pages size limit exceeded at {name}")
                out.parent.mkdir(parents=True, exist_ok=True)
                with z.open(item) as inp, out.open("wb") as fp:
                    shutil.copyfileobj(inp, fp)
        print("Verified", name, flush=True)
    size += include_battle_sounds(site / "reslib/events.json", battle_sounds)
    if size > MAX_SITE:
        raise ValueError("Pages size limit exceeded with the battle audio index")
    print(f"{len(files):,} assets, {size:,} bytes including the site")
    # Avoid an apparently successful deployment with no playable library.
    for rel in ["events.json", "story/index.json", "effects/3066.json", "video/cues.json",
                "scenery/index.json", "story-video/index.json", "bonus/index.json"]:
        if not (site / "reslib" / rel).is_file():
            raise FileNotFoundError(rel)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", action="store_true", help="Pin generated archives after validating against original packs")
    parser.add_argument("--source", type=Path, default=DEFAULT)
    parser.add_argument("--site", type=Path)
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    args = parser.parse_args()
    index = inventory(args.source) if args.inventory else json.loads(args.manifest.read_text(encoding="utf-8"))
    print(f"{len(index)} archives, {sum(x['bytes'] for x in index.values()):,} bytes")
    if args.site:
        extract(args.source, args.site, index)


if __name__ == "__main__":
    main()
