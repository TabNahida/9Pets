"""Compile local Timeline clips and effect prefabs for the browser stage.

Inputs: assets/configs/allmanifest.dat and assets/bundles/*.dat
Dependencies: UnityPy and Pillow (see extract_bundle_audio.py)
Run: python tools/build_battle_effects.py [--heroes 3066 3079 3007]
The compiler exports a compact display subset of the particle systems. It
doesn't run Unity shaders or include prefab / script binaries in the site.
"""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import time

from extract_bundle_audio import ROOT, UnityPy, read_bundle
from PIL import Image

CACHE = ROOT / ".tmp/effects-build"
OUT = ROOT / "dist/reslib/effects"
PREFIX = "assets/zresourceslib/effects/prefabs/"


def manifest():
    return json.loads(gzip.decompress((ROOT/"assets/configs/allmanifest.dat").read_bytes()))


def filename(ab):
    return ROOT / "assets/bundles" / (hashlib.md5(ab.encode()).hexdigest() + ".dat")


def open_ab(ab):
    return UnityPy.load(read_bundle(filename(ab))[0], path=str(CACHE/"isolated"))


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf8")


def read(path):
    return json.loads(path.read_text("utf8"))


def texture_key(cab, pid):
    return cab[4:15] + "_" + str(pid)


def export_textures(ab):
    if not filename(ab).exists():
        return 0
    env = open_ab(ab)
    count = 0
    for obj in env.objects:
        if obj.type.name != "Texture2D":
            continue
        dest = CACHE / "textures" / (texture_key(obj.assets_file.name, obj.path_id) + ".png")
        if not dest.exists():
            image = obj.read().image.convert("RGBA")
            image.thumbnail((288, 288), Image.Resampling.LANCZOS)
            image.save(dest, compress_level=1)
        count += 1
    return count


def timelines(heroes, *, cache=True):
    env = open_ab("rolestimeline")
    objs = {o.path_id:o for o in env.objects}

    def tree(ref):
        return objs[ref["m_PathID"]].read_typetree()

    sounds = set()
    timelines = defaultdict(dict)
    for path, root in sorted(env.container.items()):
        name = Path(path).stem
        # Most names carry the six-digit outfit. X's ultimate uses the
        # full eight-digit skill identifier instead.
        match = re.search(r"_(3\d{3})\d{2}(?:\d{2}_|_|$)", name)
        if not match or (heroes and match[1] not in heroes):
            continue
        tracks = root.deref().read_typetree()["m_Tracks"]
        clips = []
        length = 0
        for track in tracks:
            data = tree(track)
            if data.get("m_Muted"):
                continue
            for clip in data["m_Clips"]:
                if not clip["m_Asset"]["m_PathID"]:
                    continue
                item = tree(clip["m_Asset"])
                params = [s or "" for s in item["ParamList"]]
                tag = item["type"]
                start = round(clip["m_Start"], 3)
                dur = round(clip["m_Duration"], 3)
                if tag == 57 and params[0] == "899":
                    # Liang Yue's ally enchantment stores its target emitter
                    # in parameter 1 after the buff feature ID.
                    tag, params = 8, [params[1],"mountroot","1"]
                if tag in (3, 5, 6, 7, 8, 9, 10, 11, 30) and params:
                    if tag == 3 and any(params[6:]):
                        continue  # conditional proc, not a normal hit
                    row = [tag, start, dur, *params[:3]]
                    # The hit offset, flight endpoints and easing live after
                    # the fields describing the mount and basic effect.
                    if tag in (5,6,8):
                        values = params + [""]*9
                        if tag == 6:
                            row.extend(values[i] for i in (3,4,5,7,8))
                        elif tag == 8:
                            row.extend(values[3:5])
                        else:
                            row.append(values[3])
                    clips.append(row)
                    if tag == 10 and params[0].strip().isdigit():
                        # Some timeline IDs have trailing spaces. The web
                        # resolver trims them, so export the same keys here.
                        sounds.add(params[0].strip())
                length = max(length, start + dur)
        if length:
            timelines[match[1]][name] = [round(length, 3), sorted(clips, key=lambda c:c[1])]
    if cache:
        write(CACHE / "audio-ids.json", sorted(sounds))
        write(CACHE / "timelines.json", timelines)
    return timelines


def scalar(v):
    return (v["minScalar"] + v["scalar"]) * .5 if v["minMaxState"] == 3 else v["scalar"]


def pack(xs):
    return [round(x, 3) for x in xs]


def size_keys(module):
    if not module["enabled"]:
        return []
    curve = module["curve"]
    k = curve["maxCurve"]["m_Curve"]
    return pack(c for p in k for c in (p["time"], p["value"] * curve["scalar"]))


def alpha_keys(module):
    if not module["enabled"]:
        return []
    g = module["gradient"]["maxGradient"]
    return pack(c for k in range(g["m_NumAlphaKeys"]) for c in (g[f"atime{k}"]/65535, g[f"key{k}"]["a"]))


def resolve_texture(mat):
    m = mat.read_typetree()
    props = m["m_SavedProperties"]
    envs = dict(props["m_TexEnvs"])
    tex = envs.get("_MainTex", envs.get("_BaseMap", {})).get("m_Texture")
    if not tex or not tex["m_PathID"]:
        return None
    af = mat.assets_file
    ext = tex["m_FileID"]
    cab = af.externals[ext-1].path.split("/")[-1] if ext else af.name
    key = texture_key(cab, tex["m_PathID"])
    color = dict(props["m_Colors"])
    rgba = color.get("_MainColor", color.get("_Color", dict(r=1, g=1, b=1, a=1)))
    return key, m["m_Name"], rgba


def emitter(ps, renderer, mat, tr):
    tex, name, tint = mat
    init = ps["InitialModule"]
    color = init["startColor"]["maxColor"]
    scale = max(0.1, min(8, ps.get("simulationSpeed", 1)))
    size = scalar(init["startSize"])
    height = scalar(init["startSizeY"]) if init["size3D"] else size
    life = scalar(init["startLifetime"]) / scale
    delay = scalar(ps["startDelay"]) / scale
    emission = ps["EmissionModule"]
    if life <= 0 or size <= 0 or height <= 0 or not emission["enabled"]:
        return None
    bursts = emission.get("m_Bursts", [])
    rate = scalar(emission["rateOverTime"])
    burst = max((scalar(b["countCurve"]) for b in bursts), default=0)
    if not burst and not rate:
        return None
    if bursts:
        delay += bursts[0]["time"]/scale
    count = min(12, max(1, round(max(burst, rate * life))))
    rgb = [max(0, tint[k] * color[k]) for k in "rgb"]
    peak = max(1, max(rgb))
    if not max(rgb) or not color["a"]:
        return None
    rgb = "".join("%02x" % round(255 * (v/peak)**.68) for v in rgb)
    shape = ps["ShapeModule"]
    radius = shape["radius"]["value"] if shape["enabled"] else 0
    rotation = ps["RotationModule"]
    spin = scalar(rotation["curve"]) * scale if rotation["enabled"] else 0
    uv = ps["UVModule"]
    sheet = [uv["tilesX"], uv["tilesY"], uv["cycles"]] if uv["enabled"] else []
    x, y, z, sx, sy, rot = tr
    mode = renderer["m_RenderMode"]
    if mode == 2:  # horizontal billboard
        height *= .31
    opacity = min(1, tint["a"] * color["a"] * peak**.4)
    # Screen-space projection falls back to a billboard for mesh and stretched particles.
    return [tex, name, rgb, *pack([opacity, delay, life, x, y, z, size*sx, height*sy,
            rot+scalar(init["startRotation"]), spin, scalar(init["startSpeed"])*scale, radius]),
            count, round(ps["lengthInSec"]/scale, 3) if rate or ps["looping"] else 0,
            mode, size_keys(ps["SizeModule"]), alpha_keys(ps["ColorModule"]), sheet]


IDENTITY = ((1,0,0,0), (0,1,0,0), (0,0,1,0))


def compose_transform(parent, node):
    """Compose Unity's local TRS, including axes which point into the stage."""
    x, y, z, w = (node["m_LocalRotation"][k] for k in "xyzw")
    rotation = ((1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y)),
                (2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x)),
                (2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)))
    scale = node["m_LocalScale"]
    pos = node["m_LocalPosition"]
    local = tuple(tuple(r[i]*scale[k] for i,k in enumerate("xyz"))+(pos[axis],)
                  for r,axis in zip(rotation,"xyz"))
    return tuple(tuple(sum(p[j]*local[j][i] for j in range(3)) + (p[3] if i==3 else 0)
                       for i in range(4)) for p in parent)


def particle_transform(m):
    # Billboards face the camera. Project positions only after all parent
    # rotations. Keep the lengths of tilted basis vectors, including depth.
    sx, sy = (math.hypot(*(r[i] for r in m)) for i in (0,1))
    angle = math.atan2(m[1][0], m[0][0]) if math.hypot(m[1][0], m[0][0])>.0001 else 0
    return m[0][3], m[1][3], m[2][3], sx, sy, angle


def legacy_transform(tr, node):
    # Needed only to identify which nodes were packed in existing v1 files.
    x, y, z, sx, sy, angle = tr
    q = node["m_LocalRotation"]
    p = node["m_LocalPosition"]
    s = node["m_LocalScale"]
    px, py = sx*p["x"], sy*p["y"]
    x += px*math.cos(angle) - py*math.sin(angle)
    y += px*math.sin(angle) + py*math.cos(angle)
    angle += math.atan2(2*(q["w"]*q["z"] + q["x"]*q["y"]), 1 - 2*(q["y"]**2 + q["z"]**2))
    return x, y, z+p["z"], sx*abs(s["x"]), sy*abs(s["y"]), angle


def walk_prefab(root, objs, materials, legacy=False):
    def tree(pid):
        return objs[pid].read_typetree()

    def descend(go_id, tr, depth):
        go = tree(go_id)
        name = go["m_Name"].lower()
        if depth and name.endswith("_l") and depth <= 2:
            return
        ids = [c["component"]["m_PathID"] for c in go["m_Component"]]
        components = {objs[i].type.name:i for i in ids if i in objs}
        if "Transform" not in components:
            return
        node = tree(components["Transform"])
        transform = legacy_transform(tr, node) if legacy else compose_transform(tr, node)
        if "ParticleSystemRenderer" in components and "ParticleSystem" in components:
            renderer = tree(components["ParticleSystemRenderer"])
            mats = renderer["m_Materials"]
            if renderer["m_Enabled"] and mats:
                mid = mats[0]["m_PathID"]
                if mid not in materials and mid in objs:
                    materials[mid] = resolve_texture(objs[mid])
                mat = materials.get(mid)
                if mat:
                    projection = transform if legacy else particle_transform(transform)
                    row = emitter(tree(components["ParticleSystem"]), renderer, mat, projection)
                    if row:
                        yield row
        for child in node["m_Children"]:
            cid = child["m_PathID"]
            if cid in objs:
                yield from descend(tree(cid)["m_GameObject"]["m_PathID"], transform, depth+1)
    yield from descend(root, (0,0,0,1,1,0) if legacy else IDENTITY, 0)


def compile_prefabs(task):
    ab, names, legacy = task
    if not filename(ab).exists():
        return {}
    env = open_ab(ab)
    objs = {o.path_id:o for o in env.objects}
    materials = {}
    out = {}
    paths = dict(env.container.items())
    for name in sorted(names):
        ref = paths.get(PREFIX + name + ".prefab")
        if ref:
            out[name] = list(walk_prefab(ref.path_id, objs, materials, legacy))
    if legacy:
        return out
    for tex in objs.values():
        if tex.type.name == "Texture2D":
            file = CACHE / "textures" / (texture_key(tex.assets_file.name, tex.path_id) + ".png")
            if not file.exists():
                image = tex.read().image.convert("RGBA")
                image.thumbnail((288,288), Image.Resampling.LANCZOS)
                image.save(file, compress_level=1)
    return out


def fx_names(group):
    return sorted({c[3] for _, clips in group.values() for c in clips if c[0] in (5,6,7,8) and c[3]})


def compile_effects(args, index, start, legacy=False):
    groups = read(CACHE / "timelines.json") if (CACHE/"timelines.json").exists() else timelines(None)
    if args.heroes:
        groups = {key:groups[key] for key in args.heroes}
    asset_to_ab = {p[16:-7]:m["abName"] for m in index for p in m["assets"]
                   if p.startswith("effects/prefabs/") and p.endswith(".prefab")}
    wanted = defaultdict(set)
    for group in groups.values():
        for name in fx_names(group):
            if name in asset_to_ab:
                wanted[asset_to_ab[name]].add(name)
    print(len(wanted), "bundles", sum(map(len, wanted.values())), "prefabs", flush=True)
    prefabs = {}
    with ProcessPoolExecutor(args.workers) as pool:
        jobs = [(ab, names, legacy) for ab, names in wanted.items()]
        for i, group in enumerate(pool.map(compile_prefabs, jobs)):
            prefabs.update(group)
            if i % 30 == 0:
                print(i, "bundles", len(prefabs), "prefabs", round(time.monotonic()-start, 1), flush=True)
    if not legacy:
        write(CACHE / ("preview.json" if args.heroes else "prefabs-v2.json"), prefabs)
    print(len(prefabs), "prefabs", sum(len(v) for v in prefabs.values()), "emitters", flush=True)
    return prefabs


def texture_variant(row):
    return (row[0], tuple(min(255, 32 + (int(row[2][i:i+2], 16) // 48) * 48) for i in (0,2,4)))


def bake(task):
    hero, timelines, scenes = task
    from PIL import ImageChops
    # Animated distortion and opaque mask textures cannot be drawn directly
    # by the web compositor; keep only self-contained material layers.
    weights = Counter()
    kinds = {}
    for name, emitters in scenes.items():
        for r in emitters:
            base = r[1].lower().split("_")[0]
            if base in ("mask", "noise", "pingmu", "niuqu", "ramplut") or "niuqu" in r[1]:
                continue
            if (abs(r[9]) < .015 or abs(r[10]) < .015 or r[3] < .01 or
                    (r[17] == 4 and base not in ("object", "fazhen", "daoguang", "ring", "fire"))):
                continue
            key = texture_variant(r)
            kinds[key] = base
            weights[key] += 1 + (3 if base in ("object", "fazhen", "daoguang", "ring") else 0)
    textures = {}
    for key, popularity in weights.most_common(310):
        path = CACHE / "textures" / (key[0] + ".png")
        if not path.exists():
            continue
        image = Image.open(path)
        category = kinds[key]
        limit = 212 if category in ("object", "fazhen", "daoguang", "ring") else 120 if popularity > 2 else 90
        image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        lo, hi = image.getextrema()[3]
        if hi < 5:
            continue
        if lo > 240:
            # Single-channel Unity glow sheets often use
            # RGB intensity instead of a separate alpha channel.
            mask = image.convert("L")
            border = mask.crop((0, 0, mask.width, 1)).resize((1, 1)).getpixel((0,0))
            if border > 115:
                continue
            image.putalpha(mask)
        tex = ImageChops.multiply(image, Image.new("RGBA", image.size, (*key[1], 255)))
        textures[key] = tex
    # Shelf layout with a transparent gutter to keep adjacent UVs apart.
    side = 1536
    while True:
        positions = {}
        x = y = 2
        row_height = 0
        for key, tile in sorted(textures.items(), key=lambda kv: -kv[1].height):
            if x + tile.width + 2 > side:
                x, y = 2, y + row_height + 4
                row_height = 0
            positions[key] = [x,y,tile.width,tile.height]
            row_height = max(row_height, tile.height)
            x += tile.width + 4
        height = y + row_height + 2
        if height <= 2048:
            break
        if side < 2048:
            side = 2048
        else:
            for image in textures.values():
                image.thumbnail((max(1, int(image.width*.88)),max(1,int(image.height*.88))), Image.Resampling.LANCZOS)
    atlas = Image.new("RGBA", (side, height))
    for key,(x,y,_,_) in positions.items():
        atlas.paste(textures[key],(x,y))
    atlas.save(OUT / (hero + ".webp"), quality=87, method=3)
    ids = {key:i for i,key in enumerate(positions)}
    systems = {}
    for name, emitters in scenes.items():
        group = []
        for r in emitters:
            key = texture_variant(r)
            if key not in ids:
                continue
            group.append([ids[key], *r[3:]])
        if group:
            systems[name] = group
    package = dict(transformVersion=2, timelines=timelines, sprites=list(positions.values()), systems=systems)
    write(OUT / (hero + ".json"), package)
    return len(timelines), len(textures), len(systems), sum(map(len, systems.values()))


def bake_heroes(args, scenes):
    groups = timelines(args.heroes, cache=False)
    ids = args.heroes or sorted(groups)
    jobs = [(hero, groups[hero], {n:scenes.get(n,[]) for n in fx_names(groups[hero])}) for hero in ids]
    with ProcessPoolExecutor(args.workers) as pool:
        results = list(pool.map(bake, jobs))
    print(len(ids), "heroes. Timelines / sprites / particle systems / emitters:", list(map(sum,zip(*results))))


def write_placement(scenes, original):
    """Match v1's baked subset against the original, unfiltered emitter cache.

    Rebuilt atlases already carry these absolute transforms. The sidecar is
    only for the previously released v1 atlas files.
    """
    result = {}
    tracks = timelines(None, cache=False)
    changed = 0
    for path in sorted(OUT.glob("[0-9]*.json")):
        pack = read(path)
        if pack.get("transformVersion", 1) >= 2:
            continue
        fixes = {}
        for name, rows in pack["systems"].items():
            before, after = original[name], scenes[name]
            if len(before) != len(after):
                raise ValueError(f"Different emitter count: {name}")
            # The atlas baker drops unavailable textures in traversal order.
            indices = iter(range(len(before)))
            changes = []
            for index, row in enumerate(rows):
                source = next((i for i in indices if before[i][3:] == row[1:]), None)
                if source is None:
                    raise ValueError(f"Mismatched v1 atlas: {path.name} {name} {index}")
                old, new = before[source], after[source]
                if old[:6] != new[:6] or old[12:] != new[12:]:
                    raise ValueError(f"Emitter changed: {name} {source}")
                different = any(abs(x-y) > .001 for x,y in zip(old[6:11], new[6:11]))
                if different or abs(math.remainder(new[11]-old[11], 2*math.pi)) > .001:
                    changes.append([index, *new[6:12]])
            if changes:
                changed += len(changes)
                fixes[name] = changes
        extensions = {}
        for name, (_, clips) in pack["timelines"].items():
            full = tracks[path.stem][name][1]
            if [row[:6] for row in full] != clips:
                raise ValueError(f"Mismatched v1 timeline: {name}")
            extra = [[i,*row[6:]] for i,row in enumerate(full) if len(row)>6]
            if extra:
                extensions[name] = extra
        if fixes or extensions:
            result[path.stem] = {"systems":fixes,"timelines":extensions}
    if not result:
        print("No legacy atlas transforms to update")
        return
    target = OUT.parent / "scenery" / "placement.json"
    target.parent.mkdir(exist_ok=True)
    write(target, result)
    print(changed, "updated emitter transforms in", len(result), "atlases", target)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workers", type=int, default=6)
    cli.add_argument("--heroes", nargs="*")
    cli.add_argument("--prepare", action="store_true")
    cli.add_argument("--bake", action="store_true")
    cli.add_argument("--placement", action="store_true", help="Upgrade v1 atlas transforms without replacing its textures")
    args = cli.parse_args()
    CACHE.mkdir(exist_ok=True, parents=True)
    (CACHE / "textures").mkdir(exist_ok=True)
    OUT.mkdir(exist_ok=True, parents=True)
    start = time.monotonic()
    index = manifest()
    if args.placement and (args.heroes or args.prepare):
        cli.error("--placement requires the full set of baked v1 atlases")
    if args.prepare or not (args.bake or args.placement):
        all_timelines = timelines(None)
        print(len(all_timelines), "actors,", sum(len(v) for v in all_timelines.values()), "timelines", flush=True)
        shared = [m["abName"] for m in index if m["abName"].startswith("effects/effects_share")]
        with ProcessPoolExecutor(args.workers) as pool:
            print(sum(pool.map(export_textures, shared)), "textures", round(time.monotonic()-start, 1), flush=True)
        if args.prepare:
            return
    scenes = read(CACHE/"prefabs-v2.json") if args.bake else compile_effects(args, index, start)
    if args.placement:
        write_placement(scenes, compile_effects(args, index, start, legacy=True))
    else:
        bake_heroes(args, scenes)


if __name__ == "__main__":
    main()
