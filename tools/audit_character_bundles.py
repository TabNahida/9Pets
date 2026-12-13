"""Audit *all* local Unity bundles (including unlisted ones) for character assets.

Outputs are local JSONL diagnostics, not game files. No network or dependency
resolution. Search serialized objects as well as asset names because story
characters can be catalogued under IDs unrelated to their player skin ID.
"""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import gzip
import hashlib
import json
from pathlib import Path
import re
import time

from extract_bundle_audio import ROOT, UnityPy, read_bundle

TOKENS = (
    "3161", "3162", "3167", "3999", "539503", "4030_asl", "aisilin", "aisling", "bozedi", "bozzetto",
    "nuogeqingzhi", "ogail", "Ògail", "_ngqz", "_asl", "_bzd", "爱丝琳", "波泽蒂", "诺格青枝",
    "v4a2", "versionactivity_4_2", "v4_2_", "v4.2_",
)
MATCH = re.compile("|".join(map(re.escape, TOKENS)), re.I)
USEFUL_NAMES = {"TextAsset", "Sprite", "Texture2D", "AnimationClip", "AssetBundle", "Mesh",
                "MonoScript", "GameObject", "MonoBehaviour", "Material", "AnimatorController"}


def inspect(path):
    item = {"file": path.name}
    try:
        blob, offset, extra = read_bundle(path)
        isolated = str(ROOT / ".tmp/bundles-audit/no-dependencies")
        try:
            env = UnityPy.load(blob, path=isolated)
        except Exception:
            # Same padded final block seen by tools/extract_bundle_audio.py.
            gap = len(blob) - len(blob.rstrip(b"\0"))
            if not 64 <= gap <= min(extra, 65536):
                raise
            with path.open("rb") as f:
                f.seek(offset + len(blob))
                env = UnityPy.load(blob[:-gap] + f.read(gap), path=isolated)
            item["recoveredTail"] = gap
        paths = list(env.container)
        item["roots"] = paths[:1]
        item["containers"] = len(paths)
        item["matchedPaths"] = [s for s in paths if MATCH.search(s)]
        objects = env.objects
        if not objects:
            raise ValueError("empty bundle")
        item["types"] = dict(Counter(o.type.name for o in objects))
        names, moc, matches = [], [], []
        for o in objects:
            kind = o.type.name
            if kind in USEFUL_NAMES:
                name = o.peek_name() or ""
                if name and MATCH.search(name):
                    names.append([kind, name])
            if kind == "TextAsset" or (kind == "MonoBehaviour" and o.byte_size >= 8192):
                raw = o.get_raw_data()
                at = raw.find(b"MOC3", 0, 512)
                if at != -1:
                    moc.append([o.path_id, at, o.byte_size - at])
                if kind == "TextAsset":
                    raw = raw.lower()
                    hits = [s for s in TOKENS if s.encode() in raw]
                    if hits:
                        matches.append([name, hits])
        if names:
            item["matchedNames"] = names
        if moc:
            item["moc3"] = moc
        if matches:
            item["textReferences"] = matches
    except Exception as exc:
        item["error"] = str(exc)
    return item


def summarize(rows, manifest):
    groups = {}
    for label, subset in (("total", rows), ("unlisted", [r for r in rows if r["file"] not in manifest])):
        roots = Counter()
        types = Counter()
        for row in subset:
            root = (row.get("roots") or ["(no path)"])[0]
            roots[root.removeprefix("assets/zresourceslib/").split("/")[0]] += 1
            types.update(row.get("types", {}))
        groups[label] = {
            "bundles": len(subset), "objects": sum(types.values()), "textAssets": types["TextAsset"],
            "containers": sum(r.get("containers", 0) for r in subset),
            "cubismMocs": sum(len(r.get("moc3", [])) for r in subset),
            "roots": dict(roots),
        }
    groups["matched"] = [
        dict(file=r["file"], bundle=manifest.get(r["file"]), roots=r.get("roots"),
             moc3=r.get("moc3"), matchedPaths=r["matchedPaths"], matchedNames=r.get("matchedNames", []))
        for r in rows if r.get("matchedPaths") or r.get("matchedNames")
    ]
    groups["errors"] = {r["file"]: r["error"] for r in rows if "error" in r}
    groups["version42"] = [r["file"] for r in rows if any(
        token in json.dumps(r, ensure_ascii=False).lower() for token in ("v4a2", "versionactivity_4_2", "v4_2_", "v4.2_")
    )]
    groups["recoveredTails"] = {r["file"]: r["recoveredTail"] for r in rows if "recoveredTail" in r}
    return groups


def cached_aliases():
    cache = ROOT / "assets/source-cache/Reverse-1999-CN-Asset"
    records = {}
    for name in ("StorySpriteMap", "ArcanistMap", "GeneralMap"):
        path = cache / "mappings" / (name + ".json")
        if not path.is_file():
            continue
        table = json.loads(path.read_text("utf-8-sig"))
        records[name] = [
            item for item in table
            if item["id"] in (4020, 4028, 4029, 4030, 3028, 3999, 3161, 3162, 3167)
            or MATCH.search(item.get("name") or "") or MATCH.search(item.get("nameEng") or "")
        ]
    records["paths"] = [str(p.relative_to(cache)) for p in cache.rglob("*") if MATCH.search(p.name)]
    return records


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--reslib", type=Path, default=ROOT / "assets",
                   help="Resource root containing bundles/ and configs/allmanifest.dat (default: assets)")
    p.add_argument("--out", type=Path, default=ROOT / ".tmp/bundles-audit")
    args = p.parse_args()
    manifest_path = args.reslib / "configs/allmanifest.dat"
    if not manifest_path.is_file():
        p.error(f"missing manifest: {manifest_path}")
    args.out.mkdir(parents=True, exist_ok=True)
    manifest = {
        hashlib.md5(r["abName"].encode()).hexdigest() + ".dat": r["abName"]
        for r in json.loads(gzip.decompress(manifest_path.read_bytes()))
    }
    paths = sorted(f for f in (args.reslib / "bundles").rglob("*") if f.is_file())
    if not paths:
        p.error("no bundle files")
    rows = []
    start = time.monotonic()
    with (args.out / "objects.jsonl").open("w", encoding="utf-8") as stream, \
            ProcessPoolExecutor(max_workers=args.workers) as pool:
        for item in pool.map(inspect, paths, chunksize=4):
            rows.append(item)
            print(json.dumps(item, ensure_ascii=False), file=stream)
            if len(rows) % 400 == 0:
                print(f"{len(rows)}/{len(paths)}, {time.monotonic()-start:.1f}s", flush=True)
                stream.flush()
    report = summarize(rows, manifest)
    report["cache"] = cached_aliases()
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Totals", report["total"], "unlisted", report["unlisted"])
    if report["errors"]:
        raise SystemExit(f"{len(report['errors'])} errors; see {args.out / 'report.json'}")


if __name__ == "__main__":
    main()
