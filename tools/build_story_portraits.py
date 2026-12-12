"""Extract local, early story Cubism assets for new character profiles.

The NPC rig 539503_asl is shared by cast 4030 and a chapter 14 alias.
Requires tools/build_story_reels.py and tools/build_sound_events.py outputs.
Inputs are read-only. All exports are staged for the Release core pack.
"""
import json
import math
from pathlib import Path
import struct

from build_battle_effects import ROOT, open_ab

MEDIA = ROOT / "dist/reslib"


def write(path, item):
    path.write_text(json.dumps(item, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")


def motion(data):
    """Unity Hermite key pairs are cubic Beziers with time handles at 1/3 and 2/3."""
    curves = []
    segments = points = 0
    for name, track in zip(data["ParameterIds"], data["ParameterCurves"], strict=True):
        keys = track["m_Curve"]
        if not keys:
            continue
        values = [keys[0]["time"], keys[0]["value"]]
        points += 1
        for a, b in zip(keys, keys[1:]):
            t0, v0, t1, v1 = a["time"], a["value"], b["time"], b["value"]
            if t1 <= t0:
                raise ValueError(f"Non-increasing keys for {name}")
            dt = (t1 - t0) / 3
            out, incoming = a["outSlope"], b["inSlope"]
            if not math.isfinite(out) or not math.isfinite(incoming):
                values.extend([2, t1, v1])
                points += 1
            elif v0 == v1 and not out and not incoming:
                values.extend([0, t1, v1])
                points += 1
            else:
                values.extend([1, t0 + dt, v0 + dt * out, t1 - dt, v1 - dt * incoming, t1, v1])
                points += 3
            segments += 1
        curves.append({"Target": "Parameter", "Id": name, "Segments": [round(x, 6) for x in values]})
    return {"Version": 3, "Meta": {
        "Duration": round(data["MotionLength"], 6), "Fps": 30.0,
        "Loop": data["MotionName"].endswith("/b_idle.motion3.json"), "AreBeziersRestricted": True,
        "FadeInTime": data["FadeInTime"], "FadeOutTime": data["FadeOutTime"],
        "CurveCount": len(curves), "TotalSegmentCount": segments, "TotalPointCount": points,
        "UserDataCount": 0, "TotalUserDataSize": 0,
    }, "Curves": curves, "UserData": []}


def extract_model(bundle, name, output):
    env = open_ab(bundle)
    textures, motions = [], []
    moc = None
    for obj in env.objects:
        if obj.type.name == "Texture2D" and obj.peek_name().startswith(name + "_"):
            filename = obj.peek_name() + ".png"
            obj.read().image.save(output / filename)
            textures.append(filename)
        if obj.type.name != "MonoBehaviour":
            continue
        raw = obj.get_raw_data()
        offset = raw.find(b"MOC3", 4, 128)
        if offset != -1:
            size = struct.unpack_from("<I", raw, offset - 4)[0]
            if not size or offset + size > len(raw) or moc:
                raise ValueError("Invalid Cubism data length or multiple models in one bundle")
            moc = name + ".moc3"
            (output / moc).write_bytes(raw[offset:offset + size])
        else:
            data = obj.read_typetree()
            if "ParameterCurves" in data:
                filename = Path(data["MotionName"]).name
                if not filename.endswith(".motion3.json") or filename in motions:
                    raise ValueError(filename)
                write(output / filename, motion(data))
                motions.append(filename)
    if not moc or not textures or "b_idle.motion3.json" not in motions:
        raise ValueError(f"Incomplete model {name}")
    write(output / "model.model3.json", {"Version": 3, "FileReferences": {
        "Moc": moc, "Textures": sorted(textures), "Motions": {
            "Idle": [{"File": "b_idle.motion3.json"}],
            "Action": [{"File": m} for m in sorted(motions) if m != "b_idle.motion3.json"],
        }}})
    print(name, len(textures), "textures,", len(motions), "motions")


def extract_lines(output):
    frames = json.loads((MEDIA / "story/steps/101435.json").read_text("utf8"))["frames"]
    events = json.loads((MEDIA / "events.json").read_text("utf8"))["events"]
    lines = []
    for step, frame in frames.items():
        event = events.get(str(frame.get("audio")), {})
        if "/plotvoc_npc539503chapter14/" not in str(event.get("zh", "")):
            continue
        cast = next((item for item in frame.get("cast", []) if item[0] in (4020, 4030)), None)
        item = {"step": int(step), "audio": frame["audio"], "text": frame["text"]["zh"]}
        if cast:
            item["tracks"] = cast[2:]
        lines.append(item)
    if not lines:
        raise ValueError("No chapter 14 recordings mapped to NPC 539503")
    write(output / "lines.json", lines)
    print(len(lines), "recorded story lines")


if __name__ == "__main__":
    destination = MEDIA / "profile/3161"
    destination.mkdir(parents=True, exist_ok=True)
    extract_model("live2d/roles/v4a0_539503_asl", "539503_asl", destination)
    extract_lines(destination)
