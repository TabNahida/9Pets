"""Build playable 4.2 Cubism models from a user-supplied Android reslib."""
from collections import defaultdict
from pathlib import Path
import argparse
import gzip
import hashlib
import json
import re
import struct
import sys

from build_story_portraits import motion, write
from extract_bundle_audio import UnityPy, read_bundle
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline.sanitize.live2d import classify_motion_group


def export(env, name, out):
    out.mkdir(exist_ok=True, parents=True)
    textures, expressions, motions = {}, [], defaultdict(list)
    moc = None
    for obj in env.objects:
        if obj.type.name == "Texture2D":
            match = re.fullmatch(re.escape(name) + r"_(\d+)", obj.peek_name())
            if match:
                slot = int(match[1])
                textures[slot] = f"texture{slot}.webp"
                obj.read().image.save(out / textures[slot], quality=93, method=4)
        if obj.type.name != "MonoBehaviour":
            continue
        raw = obj.get_raw_data()
        pos = raw.find(b"MOC3", 4, 128)
        if pos >= 0:
            size = struct.unpack_from("<I", raw, pos-4)[0]
            if moc or not size or size+pos > len(raw):
                raise ValueError(name)
            moc = name + ".moc3"
            (out / moc).write_bytes(raw[pos:pos+size])
            continue
        data = obj.read_typetree()
        if "ParameterCurves" in data:
            file = Path(data["MotionName"]).name
            if not file.endswith(".motion3.json"):
                raise ValueError(file)
            write(out / file, motion(data))
            motions[classify_motion_group(file)].append({"File": file})
        if data.get("Type") == "Live2D Expression":
            exp = {key: data[key] for key in ("Type", "FadeInTime", "FadeOutTime", "Parameters")}
            for param in exp["Parameters"]:
                param["Blend"] = ["Add", "Multiply", "Overwrite"][param["Blend"]]
            file = Path(data["m_Name"]).name + ".json"
            write(out / file, exp)
            expressions.append({"Name": file.split(".")[0], "File": file})
    if not moc or not textures or sorted(textures) != list(range(len(textures))) or not motions.get("Idle"):
        raise ValueError((name, moc, textures, list(motions)))
    for entries in motions.values():
        entries.sort(key=lambda e: e["File"])
    refs = {"Moc": moc, "Textures": [textures[i] for i in range(len(textures))],
            "Expressions": expressions, "Motions": motions}
    write(out / "model.model3.json", {"Version": 3, "FileReferences": refs})
    print(name, len(textures), len(expressions), sum(map(len, motions.values())), flush=True)


def build(root, out):
    files = {f.name: f for f in (root/"bundles").rglob("*.dat")}
    bundles = json.loads(gzip.decompress((root/"configs/allmanifest.dat").read_bytes()))
    def load(ab):
        f = files[hashlib.md5(ab.encode()).hexdigest()+".dat"]
        return UnityPy.load(read_bundle(f)[0], path=str(out/"no-dependencies"))
    ids = set()
    for entry in bundles:
        ab = entry["abName"]
        match = re.fullmatch(r"live2d/roles/v4a2_((3\d{5})_\w+)", ab)
        if not match:
            continue
        name, skin = match.groups()
        export(load(ab), name, out/skin)
        ids.add(skin)
    for entry in bundles:
        for asset in entry["assets"]:
            skin = Path(asset).stem
            if skin not in ids or not asset.startswith("singlebg/headicon_middle/"):
                continue
            if hashlib.md5(entry["abName"].encode()).hexdigest()+".dat" not in files:
                continue
            for obj in load(entry["abName"]).objects:
                if obj.type.name == "Texture2D" and obj.peek_name() == skin:
                    obj.read().image.save(out/skin/"portrait.webp", quality=94)
                    break


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--out", type=Path, default=Path("dist/reslib/cubism42"))
    args = parser.parse_args()
    build(args.root, args.out)
