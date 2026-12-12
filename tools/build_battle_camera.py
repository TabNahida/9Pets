"""Extract camera keyframes and verified video tracks from the local game.

Run python tools/build_battle_camera.py after build_battle_effects.py.
Writes dist/reslib/video/cues.json. Video keys are taken directly from
unmuted Timeline tracks and must reference an existing file in assets/videos.
"""
from collections import defaultdict
from pathlib import Path
import math
import re
import struct

from build_battle_effects import ROOT, OUT, open_ab, read, write


def video_tracks():
    available = {p.stem for p in (ROOT/"assets/videos").rglob("*.mp4")}
    env = open_ab("rolestimeline")
    objs = {o.path_id:o for o in env.objects}

    def tree(ref):
        return objs[ref["m_PathID"]].read_typetree()

    tracks = {}
    damage = {}
    for path, root in sorted(env.container.items()):
        name = Path(path).stem
        if not re.search(r"_3\d{5}(?:\d{2})?_", name):
            continue
        parts = []
        for ref in root.deref().read_typetree()["m_Tracks"]:
            data = tree(ref)
            if data.get("m_Muted"):
                continue
            for clip in data["m_Clips"]:
                if not clip["m_Asset"]["m_PathID"]:
                    continue
                asset = tree(clip["m_Asset"])
                params = asset["ParamList"]
                if asset["type"] == 3 and len(params) > 3:
                    try:
                        share = float(params[3])
                    except (TypeError, ValueError):
                        continue
                    if 0 < share <= 1:
                        parts.append([round(clip["m_Start"], 3),share])
                if asset["type"] == 16 and asset["ParamList"][0] in available:
                    tracks[name] = [asset["ParamList"][0], round(clip["m_Start"], 3),
                                    round(clip["m_Duration"], 3)]
        # Conditional procs can author several incompatible sets. Only keep
        # complete, unambiguous allocations of the same total.
        if (parts and len({part[0] for part in parts}) == len(parts)
                and abs(sum(p[1] for p in parts)-1)<.001):
            damage[name] = sorted(parts)
    return tracks, damage


def position_frames(clip):
    """Read the streamed Transform.localPosition channel of the camera rig."""
    bindings = clip["m_ClipBindingConstant"]["genericBindings"]
    index = 0
    for binding in bindings:
        if binding["typeID"] == 4:
            if binding["path"] == 4129595119 and binding["attribute"] == 1:
                break
            index += 4 if binding["attribute"] == 2 else 3
        else:
            index += 1
    else:
        return []
    muscle = clip["m_MuscleClip"]
    words = muscle["m_Clip"]["data"]["m_StreamedClip"]["data"]
    buf = struct.pack(f"<{len(words)}I", *words)
    offset = 0
    xyz = [0., 0., 0.]
    frames = []
    while offset < len(buf):
        t, count = struct.unpack_from("<fI", buf, offset)
        offset += 8
        changed = False
        for _ in range(count):
            prop, value = struct.unpack_from("<I12xf", buf, offset)
            offset += 20
            if index <= prop < index + 3 and math.isfinite(value):
                xyz[prop-index] = round(value, 3)
                changed = True
        if changed and 0 <= t <= muscle["m_StopTime"]+.002:
            frames.append([round(t, 3), *xyz])
    return frames


def camera_tracks(wanted):
    env = open_ab("effects/cameraanim")
    objs = {o.path_id:o for o in env.objects}
    tracks = {}
    for path, root in sorted(env.container.items()):
        controller = path.split("cameraanim/")[-1].removesuffix(".controller")
        if controller not in wanted:
            continue
        variants = {}
        for clip in root.deref().read_typetree()["m_AnimationClips"]:
            ref = objs.get(clip["m_PathID"])
            if not ref:
                continue
            # The playable party is on the right. Controllers list variants
            # for up to four placements, often referring to the same clip.
            m = re.search(r"_r_\d+_(\d+)$", ref.peek_name() or "")
            if m and m[1] not in variants:
                points = position_frames(ref.read_typetree())
                if len(points)>1 and any(any(frame[1:]) for frame in points):
                    variants[m[1]] = points
        if variants:
            tracks[controller] = variants
    return tracks


def main():
    videos, damage = video_tracks()
    cameras = set()
    actors = defaultdict(dict)
    for file in sorted(OUT.glob("3???.json")):
        data = read(file)
        for name, (length, clips) in data["timelines"].items():
            cameras.update(c[3].lower() for c in clips if c[0] == 30)
            # Keep video playback and audio active if only the movie pack
            # is installed. The particle packs carry the complete Timeline.
            if name in videos:
                actors[file.stem][name] = [length, [c for c in clips if c[0] in (3, 9, 10, 30)]]
    camera = camera_tracks(cameras)
    dest = ROOT/"dist/reslib/video"
    dest.mkdir(parents=True, exist_ok=True)
    write(dest/"cues.json", {"videos":videos, "cameras":camera, "actors":actors, "damage":damage})
    print(len(videos), "videos,", len(camera), "camera tracks,",
          sum(len(tracks) for tracks in camera.values()), "camera variants,",
          sum(len(parts)>1 for parts in damage.values()), "multi-hit timelines")


if __name__ == "__main__":
    main()
