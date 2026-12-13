"""Unpack local Wwise banks and streams, rewrap Vorbis and verify playback.

Run python tools/prepare_wem.py once. Requires Python soundfile and numpy.
All media paths are relative to the input or output. Never modifies the source.
"""
from __future__ import annotations

import argparse
import csv
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import time
import wave

import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
DECODER = ROOT / ".deps/bundle-audio" / ("wem_stream.exe" if os.name == "nt" else "wem_stream")
FIELDS = "source media_id status output channels rate frames seconds codec offset size detail".split()


def parts(data, offset):
    while offset < len(data):
        tag, size = struct.unpack_from("<4sI", data, offset)
        offset += 8
        if offset + size > len(data):
            raise ValueError(f"{tag!r} exceeds end of file")
        yield tag, (offset, size)
        offset += size


def members(data, path):
    if path.suffix.lower() == ".wem":
        yield path.stem, 0, len(data)
        return
    table = dict(parts(data, 0))
    if not data.startswith(b"BKHD"):
        raise ValueError("Missing BKHD")
    if b"DIDX" not in table:
        if b"DATA" in table and table[b"DATA"][1]:
            raise ValueError("Nonempty DATA without DIDX")
        return
    base, length = table[b"DATA"]
    start, size = table[b"DIDX"]
    for mid, pos, length_wem in struct.iter_unpack("<III", data[start:start + size]):
        if pos + length_wem > length:
            raise ValueError("DIDX outside DATA")
        yield str(mid), base + pos, length_wem


def rewrap(process, raw):
    process.stdin.write(struct.pack("<I", len(raw)) + raw)
    process.stdin.flush()
    size, = struct.unpack("<I", process.stdout.read(4))
    ogg = process.stdout.read(size)
    if not ogg.startswith(b"OggS") or len(ogg) != size:
        raise ValueError(ogg[:200].decode(errors="replace"))
    return ogg


def convert(process, raw, row):
    tag, ch, rate, _, align, bits = struct.unpack_from("<HHIIHH", raw, 20)
    row.update(channels=ch, rate=rate, codec=hex(tag))
    if tag == 65535:
        frames, = struct.unpack_from("<I", raw, 44)
        return rewrap(process, raw), ".ogg", frames
    if tag in (1, 65534) and bits == 16 and align == ch * 2:
        pos, size = dict(parts(raw, 12))[b"data"]
        output = io.BytesIO()
        with wave.open(output, "wb") as w:
            w.setparams((ch, 2, rate, 0, "NONE", ""))
            w.writeframes(raw[pos:pos+size])
        return output.getvalue(), ".wav", size // align
    raise ValueError(f"Unsupported codec {tag}")


def verify(data, row, expected):
    with sf.SoundFile(io.BytesIO(data)) as sound:
        if (sound.channels, sound.samplerate) != (row["channels"], row["rate"]):
            raise ValueError("channel/rate mismatch")
        frames = sum(len(block) for block in sound.blocks(blocksize=65536, dtype="int16"))
        if frames <= 0 or frames != expected:
            raise ValueError(f"decoded {frames}, expected {expected} frames")
        row.update(frames=frames, seconds=round(frames / sound.samplerate, 6))


def worker(task):
    source, out, paths, streams = task
    banks, records = [], []
    with subprocess.Popen([str(DECODER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        for rel, checksum in paths:
            path = source / rel
            info = dict(source=rel, count=0, md5="", check="", error="")
            banks.append(info)
            try:
                data = path.read_bytes()
                info["md5"] = hashlib.md5(data).hexdigest()
                info["check"] = "ok" if info["md5"] == checksum else ("different" if checksum else "unlisted")
                folder = out / Path(rel).with_suffix("")
                entries = list(members(data, path))
                if entries:
                    folder.mkdir(parents=True, exist_ok=True)
                info["count"] = len(entries)
                used = set()
                for mid, offset, size in entries:
                    row = dict(source=rel, media_id=mid, status="error", offset=offset, size=size)
                    records.append(row)
                    try:
                        raw = data[offset:offset+size]
                        if not (raw.startswith(b"RIFF") and raw[8:16] == b"WAVEfmt "):
                            raise ValueError("unexpected media header")
                        declared = struct.unpack_from("<I", raw, 4)[0] + 8
                        if declared > size:
                            # Prefetch fragments are deliberately short. Only link
                            # a stream if its full header and prefix match exactly.
                            lang = path.parent.name if path.parent != source else ""
                            candidate = streams.get((lang, mid))
                            row.update(status="partial", detail=f"{size}/{declared}")
                            if candidate:
                                full = (source / candidate).read_bytes()
                                if len(full) == declared and full.startswith(raw):
                                    row.update(status="linked", detail=candidate)
                            continue
                        payload, ext, frames = convert(process, raw, row)
                        verify(payload, row, frames)
                        name = mid if mid not in used else f"{mid}_{offset}"
                        used.add(mid)
                        dest = folder / (name + ext)
                        if not dest.exists() or dest.read_bytes() != payload:
                            tmp = dest.with_suffix(ext + ".partial")
                            tmp.write_bytes(payload)
                            tmp.replace(dest)
                        row.update(status="ok", output=dest.relative_to(out).as_posix())
                    except Exception as ex:
                        row.update(status="error", detail=str(ex))
            except Exception as ex:
                info["error"] = str(ex)
        process.stdin.close()
    return banks, records


def save(path, rows, fields):
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, default=ROOT / "assets/audios/Android")
    cli.add_argument("--out", type=Path, default=ROOT / "assets/audio-extracted")
    cli.add_argument("--workers", type=int, default=8)
    cli.add_argument("--filter", default="")
    args = cli.parse_args()
    source, out = args.source.resolve(), args.out.resolve()
    if not DECODER.exists():
        cli.error("Run python tools/prepare_wem.py first")
    if out.is_relative_to(source) or source.is_relative_to(out):
        cli.error("Use separate input and output directories")
    paths = [p for p in source.rglob("*") if p.suffix.lower() in {".bnk", ".wem"} and args.filter in p.name]
    if not paths:
        cli.error("No audio banks found")
    paths.sort(key=lambda p: -p.stat().st_size)
    out.mkdir(exist_ok=True, parents=True)
    manifest = source.parent.parent / "localhash"
    hashes = json.loads(manifest.read_text("utf-8-sig")) if manifest.exists() else {}
    prefix = source.relative_to(manifest.parent).as_posix() + "/"
    files = [(p.relative_to(source).as_posix(), hashes.get(p.relative_to(manifest.parent).as_posix())) for p in paths]
    streams = {(p.parent.name if p.parent.name != "Media" else "", p.stem): p.relative_to(source).as_posix()
               for p in paths if p.suffix.lower() == ".wem"}
    records, banks = [], []
    start = time.monotonic()
    batches = min(len(files), 4 * args.workers)
    tasks = [(source, out, files[i::batches], streams) for i in range(batches)]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for info, rows in pool.map(worker, tasks):
            banks.extend(info)
            records.extend(rows)
            print(round(time.monotonic()-start, 1), len(banks), "sources", Counter(r["status"] for r in records), flush=True)
    banks.sort(key=lambda b: b["source"])
    records.sort(key=lambda r: (r["source"], r["offset"]))
    full = {r["source"]:r["output"] for r in records if r["status"] == "ok" and r["source"].endswith(".wem")}
    for r in records:
        if r["status"] == "linked":
            if r["detail"] in full:
                r["output"] = full[r["detail"]]
            else:
                r["status"] = "partial"
    save(out/"index.csv", records, FIELDS)
    save(out/"sources.csv", banks, ["source","count","md5","check","error"])
    save(out/"incomplete.csv", [r for r in records if r["status"] not in ("ok","linked")], FIELDS)
    missing = sorted(k for k in hashes if k.startswith(prefix) and not (manifest.parent/k).exists())
    (out/"manifest-missing.txt").write_text("\n".join(missing), encoding="utf-8")
    ok = [r for r in records if r["status"] == "ok"]
    result = dict(source_files=len(banks), checks=Counter(b["check"] for b in banks),
                  bank_errors=sum(bool(b["error"]) for b in banks), manifest_missing=len(missing),
                  no_media=sum(not b["count"] for b in banks), records=len(records),
                  status=Counter(r["status"] for r in records),
                  formats=Counter(Path(r["output"]).suffix for r in ok),
                  folders=Counter(next((x for x in Path(r["source"]).parts[:-1] if x != "Media"),"common") for r in ok),
                  hours=round(sum(r["seconds"] for r in ok)/3600, 3))
    (out/"summary.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(result)
    if result["bank_errors"] or result["status"]["error"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
