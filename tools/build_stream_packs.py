"""Build web previews of existing immutable Release ZIPs. Keep the originals for downloads.

Requires PyAV with libopus, FFmpeg with VP9 and Pillow. All audio remains a
separate recording. Web clients request only the files for the current scene.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED


ROOT = Path(__file__).resolve().parents[1]
ORIG = ROOT / "release-assets/assets-media-v2"
DEST = ROOT / "release-assets/assets-stream-v1"
CACHE = ROOT / ".tmp/web-encode"
INDEX = ROOT / "docs/registry/v1/media/packs.json"
RECIPE = "1"
AUDIO = {"cast", "lines", "battle", "bonus"}


def encode_sound(data, name, group):
    import av
    import numpy as np

    voice = "/zh/" in name or "/en/" in name
    rate = 16500 if voice else 26000
    if group == "battle":
        rate = 28000
    result = io.BytesIO()
    with av.open(io.BytesIO(data)) as source, av.open(result, mode="w", format="ogg") as dest:
        st = dest.add_stream("libopus", rate=24000, options={
            "application": "voip" if voice and group != "battle" else "audio",
            "compression_level": "6", "vbr": "constrained", "frame_duration": "40",
        })
        st.layout = "mono"
        st.bit_rate = rate
        for frame in source.decode(audio=0):
            frame.pts = None
            for packet in st.encode(frame):
                dest.mux(packet)
        for packet in st.encode():
            dest.mux(packet)
    content = result.getvalue()
    return content if name.endswith(".ogg") and 0 < len(content) < len(data) else data


def encode_visual(data, name, group):
    if name.endswith(".webp") and group in ("effects", "story", "scenery"):
        from PIL import Image
        buf = io.BytesIO()
        with Image.open(io.BytesIO(data)) as img:
            if group == "story":
                img.thumbnail((960, 540), Image.Resampling.LANCZOS)
            img.save(buf, format="WEBP", quality=62 if group == "effects" else 60, method=4)
        return min(buf.getvalue(), data, key=len)
    if name.endswith(".webm"):
        tmp = CACHE / (Path(name).stem + ".small.webm")
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error", "-i", "pipe:0", "-map", "0:v:0", "-map", "0:a?",
            "-c:a", "copy", "-vf", "scale='min(1024,iw)':-2", "-threads", "3",
            "-row-mt", "1", "-c:v", "libvpx-vp9", "-crf", "36", "-b:v", "0",
            "-cpu-used", "4", "-g", "60", str(tmp),
        ], input=data, check=True)
        return min(tmp.read_bytes(), data, key=len)
    return data


def stream(job):
    filename, digest, samples = job
    group = filename.removeprefix("9pets-").rsplit("-", 1)[0]
    target = DEST / filename.replace("9pets-", "web-", 1)
    stamp = CACHE / (target.name + ".stamp")
    fingerprint = RECIPE + digest
    if not samples and target.exists() and stamp.exists() and stamp.read_text() == fingerprint:
        return
    src = ORIG / filename
    with src.open("rb") as raw:
        if hashlib.file_digest(raw, "sha256").hexdigest() != digest:
            raise ValueError(f"Different source ZIP: {filename}")
    work = CACHE / (target.name + ".part")
    with ZipFile(src) as source, ZipFile(work, "w") as output:
        records = source.namelist()
        if samples:
            records = records[::max(1, len(records)//samples)]
        for name in records:
            data = source.read(name)
            try:
                if group in AUDIO and name.endswith((".ogg",".wav")):
                    data = encode_sound(data, name, group)
                else:
                    data = encode_visual(data, name, group)
            except Exception as exc:
                print("Retaining original", name, str(exc)[:120], flush=True)
            entry = ZipInfo(name)
            entry.compress_type = ZIP_DEFLATED if name.endswith((".json", ".moc3")) else ZIP_STORED
            output.writestr(entry, data)
    print(filename, len(records), work.stat().st_size, flush=True)
    if not samples:
        work.replace(target)
        stamp.write_text(fingerprint)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("groups", nargs="*")
    parser.add_argument("--jobs", default=min(12, os.cpu_count() or 2), type=int)
    parser.add_argument("--sample", type=int, default=0)
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True, parents=True)
    DEST.mkdir(exist_ok=True, parents=True)
    index = json.loads(INDEX.read_text(encoding="utf-8"))
    jobs = [(name, entry["sha256"], args.sample) for name,entry in index.items()
            if not args.groups or name.removeprefix("9pets-").rsplit("-",1)[0] in args.groups]
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        list(pool.map(stream, jobs))


if __name__ == "__main__":
    main()
