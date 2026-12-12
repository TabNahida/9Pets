"""Decode Unity story backdrops referenced by local step data for Web playback."""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
from pathlib import Path

from extract_bundle_audio import ROOT, UnityPy, read_bundle

OUT = ROOT / "dist/reslib/story"
STORY_DIR = "/singlebg/storybg/"


def export_bank(task):
    name, wanted, dest = task
    env = UnityPy.load(read_bundle(ROOT / "assets/bundles" / name)[0],
                       path=str(dest / ".unused"))
    exported = {}
    for full, ref in env.container.items():
        if STORY_DIR not in full:
            continue
        path = full.lower().split(STORY_DIR, 1)[1]
        if path not in wanted or path in exported:
            continue
        key = hashlib.sha256(path.encode()).hexdigest()[:14]
        file = dest / (key + ".webp")
        if not file.exists():
            texture = ref.read()
            if ref.type.name == "Sprite":
                # Some Unity bundles list only the Sprite in the AssetBundle table.
                texture = texture.m_RD.texture.read()
            if not texture.m_Width or not texture.m_Height:
                continue
            image = texture.image
            image.thumbnail((1680, 1050))
            tmp = file.with_suffix(".tmp")
            image.save(tmp, "WEBP", quality=81, method=2)
            tmp.replace(file)
        exported[path] = key
    return exported


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, default=ROOT/"assets/bundles-audio/inventory.jsonl")
    parser.add_argument("--references", type=Path, default=ROOT/".tmp/story-bgs.json")
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--workers", type=int, default=5)
    args = parser.parse_args()
    wanted = set(json.loads(args.references.read_text("utf-8")))
    dest = args.out / "bg"
    dest.mkdir(parents=True, exist_ok=True)
    inventory = [json.loads(line) for line in args.inventory.read_text("utf-8").splitlines()]
    files = [r["file"] for r in inventory if any(STORY_DIR in x for x in r.get("sample", []))]
    results = {}
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for n, group in enumerate(pool.map(export_bank, ((p, wanted, dest) for p in files)), 1):
            results.update(group)
            if n % 10 == 0:
                print(f"{n}/{len(files)} bundles, {len(results)} backgrounds", flush=True)
    (args.out / "backgrounds.json").write_text(json.dumps(results, sort_keys=True, ensure_ascii=False,
                                                          separators=(",", ":")), "utf-8")
    print(f"Exported {len(results)} unique backgrounds")


if __name__ == "__main__":
    main()
