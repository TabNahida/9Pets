"""Extract default skin portraits and missing skill card graphics from the user's local bundles.

Run after python -m pipeline.registry.profiles. Only writes verified textures
referenced by the catalog into the Release staging area.
"""

from collections import defaultdict
import gzip
import json
from pathlib import Path

from build_battle_effects import ROOT, open_ab


def build_images():
    index = json.loads((ROOT / "docs/registry/v1/index.json").read_text("utf-8"))
    source = json.loads((ROOT / "assets/source-cache/re1999-data/cn/character.json").read_text("utf-8"))
    defaults = {str(row["id"]): str(row["skinId"]) for row in source}
    targets = {}
    for row in index["characters"]:
        if row.get("profileOnly") and row.get("profileImage"):
            cid = row["charId"]
            if row["profileImage"] != f"profile/{cid}.png" or not cid.isdecimal():
                raise ValueError(f"Invalid profile image path for {cid}")
            targets[defaults[cid]] = ROOT / "dist/reslib" / row["profileImage"]

    combat = json.loads((ROOT / "docs/registry/v1/combat/characters.json").read_text("utf-8"))
    for actor in combat["characters"]:
        for skill in actor["skills"]:
            key = Path(skill.get("icon") or "").stem
            if key.isdecimal() and not (ROOT / "docs/assets/skills" / f"{key}.webp").exists():
                targets[key] = ROOT / "dist/reslib/icons" / f"{key}.webp"

    bundles = defaultdict(set)
    manifest = json.loads(gzip.decompress((ROOT / "assets/configs/allmanifest.dat").read_bytes()))
    for bundle in manifest:
        for path in bundle["assets"]:
            if path.startswith(("singlebg/headicon_small/", "singlebg/fight/skill/")) and Path(path).stem in targets:
                bundles[bundle["abName"]].add(path)

    exported = set()
    for name, paths in bundles.items():
        env = open_ab(name)
        for path, ref in env.container.items():
            if path.removeprefix("assets/zresourceslib/") not in paths:
                continue
            obj = ref.deref()
            if obj.type.name != "Texture2D":
                continue
            key = Path(path).stem
            if key in exported or obj.peek_name() != key:
                raise ValueError(f"Ambiguous portrait texture {path}")
            out = targets[key]
            out.parent.mkdir(parents=True, exist_ok=True)
            obj.read().image.save(out, **({"quality": 92, "method": 6} if out.suffix == ".webp" else {}))
            exported.add(key)
            print(f"{name} / {key} -> {out.relative_to(ROOT)}")
    if exported != set(targets):
        raise FileNotFoundError(f"Missing portrait textures for {sorted(set(targets) - exported)}")


if __name__ == "__main__":
    build_images()
