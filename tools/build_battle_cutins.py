"""Pack local secondary Spine actors referenced by Timeline track 11.

The page streams only the actors used by the selected outfits. Keep the
atlas' logical page size: scaled texture pages use normalized UVs.
"""
import argparse
from collections import defaultdict
import gzip
import hashlib
import io
import json
import re
from zipfile import ZIP_DEFLATED, ZipFile

from PIL import Image

from build_battle_effects import ROOT, OUT, filename, manifest, open_ab, read, write

DEST = ROOT / "dist/reslib/cutins"


def inventory():
    used = defaultdict(set)
    for path in sorted(OUT.glob("3???.json")):
        for name, (_, clips) in read(path)["timelines"].items():
            for clip in clips:
                if clip[0] != 11:
                    continue
                key = re.sub(r"[\[\]]", "", clip[3]).split("/")[0].split("#")[0]
                if re.fullmatch(r"[a-z0-9_]+_z\d*", key):
                    used[key].add(name)
    return used


def variants():
    # A bracketed role is a reference to the current garment, even if
    # that garment uses the base Timeline or has a different version prefix.
    catalog = read(ROOT/"docs/registry/v1/combat/characters.json")["characters"]
    roles = [item["abName"][6:] for item in manifest() if item["abName"].startswith("roles/")]
    by_skin = {}
    for role in roles:
        match = re.search(r"(3\d{5})_.*(_z\d*)$", role)
        if match:
            by_skin[match.groups()] = role
    for actor in catalog:
        path = OUT / (actor["id"]+".json")
        if not path.exists():
            continue
        timelines = read(path)["timelines"]
        for name, (_, clips) in timelines.items():
            for tag, _, _, raw, *_ in clips:
                if tag != 11 or "[" not in raw:
                    continue
                key = re.sub(r"[\[\]]", "", raw).split("/")[0].split("#")[0]
                suffix = re.search(r"(_z\d*)$", key)
                if not suffix:
                    continue
                for skin in actor["skins"]:
                    sid = skin["skinId"]
                    base = actor["id"]+"01"
                    if sid not in name and (base not in name or name.replace(base, sid) in timelines):
                        continue
                    variant = by_skin.get((sid, suffix[1]))
                    if variant and variant != key:
                        yield key, sid, variant


def compile_rig(key, variant=False):
    ab = "roles/" + key
    source = filename(ab)
    if not source.exists():
        return False
    with source.open("rb") as stream:
        if b"UnityFS\0" not in stream.read(32):
            return False
    env = open_ab(ab)
    texts, textures = {}, {}
    for obj in env.objects:
        if obj.type.name == "TextAsset":
            item = obj.read()
            texts[item.m_Name] = item.m_Script.encode("utf8", "surrogateescape")
        elif obj.type.name == "Texture2D":
            textures[obj.peek_name()] = obj
    skeleton, = [v for k, v in texts.items() if k.endswith("_fight.skel")]
    atlas, = [v.decode("utf8").replace("\r\n", "\n") for k, v in texts.items() if k.endswith(".atlas")]
    page, = re.findall(r"^([^\n]+)\.png$", atlas, re.M)
    tex = textures[page].read().image.convert("RGBA")
    side = 896 if variant else 1280
    tex.thumbnail((side, side), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    tex.save(buf, "WEBP", quality=78 if variant else 83, method=4)
    if variant:
        (DEST / (key+".skel.gz")).write_bytes(gzip.compress(skeleton, mtime=0))
    else:
        (DEST / (key+".skel")).write_bytes(skeleton)
    (DEST / (key+".atlas")).write_bytes(atlas.replace(page+".png", key+".webp").encode())
    (DEST / (key+".webp")).write_bytes(buf.getvalue())
    return True


def build(garments=False):
    DEST.mkdir(parents=True, exist_ok=True)
    used = inventory()
    if garments:
        entries = sorted(set(variants()))
        used = {variant: used[key] for key, _, variant in entries}
    keys = sorted(key for key in used if compile_rig(key, garments))
    index = "skins.json" if garments else "index.json"
    write(DEST/index, {key+":"+sid: variant for key, sid, variant in entries if variant in keys}
          if garments else keys)
    output = ROOT/".tmp/battle-cutins"
    output.mkdir(exist_ok=True)
    archive = output/("web-models-03.zip" if garments else "web-models-02.zip")
    files = [index] + [key+ext for key in keys for ext in (".atlas", ".skel.gz" if garments else ".skel", ".webp")]
    with ZipFile(archive, "w", ZIP_DEFLATED) as z:
        for name in files:
            z.writestr("reslib/cutins/"+name, (DEST/name).read_bytes())
    with ZipFile(archive) as z:
        assert not z.testzip()
        pin = dict(bytes=sum(i.file_size for i in z.infolist()), entries=len(z.infolist()),
                   sha256=hashlib.sha256(archive.read_bytes()).hexdigest())
    prefix = "skins-" if garments else ""
    write(output/(prefix+"pin.json"), {archive.name: pin})
    names = sorted(set().union(*(used[key] for key in keys)))
    report = dict(rigs=len(keys), timelines=len(names), missing=sorted(set(used)-set(keys)))
    print(json.dumps({**report, **pin}, indent=2))
    write(output/(prefix+"coverage.json"), {**report, "timelines": names})


if __name__ == "__main__":
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--garments", action="store_true", help="Build garment substitutions only")
    build(options.parse_args().garments)
