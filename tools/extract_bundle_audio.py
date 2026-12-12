"""Inventory local 9Pets Unity bundles and export their embedded audio.

Install UnityPy into .deps/bundle-audio and run from the repository root.
The input is read-only. The generated inventory also records media references
so a missing external soundbank can be distinguished from embedded audio.
"""
import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import re
import struct
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".deps/bundle-audio"))
import UnityPy

MAGIC = b"UnityFS\0"
NAMES = re.compile(r"audio|soundbank|wwise|voice|\.bnk\b|\.wem\b|\.ogg\b|\.wav\b|\.pck\b|\.mp3\b|\.fsb\b", re.I)
SIGNS = (b"BKHD", b"AKPK", b"WAVEfmt ", b"FSB5", b"OggS\x00\x02", b"fLaC\x00", b"ftyp")
SOUND_EXTS = {".wem", ".wav", ".ogg", ".bnk", ".pck", ".fsb", ".mp3", ".flac", ".m4a", ".aac"}


def read_bundle(path):
    with path.open("rb") as f:
        head = f.read(128)
        start = head.find(MAGIC, 0, 32)
        if start == -1:
            # Legacy format described by https://github.com/66hh/1999decrypt
            size = path.stat().st_size
            decoded = bytes(b ^ ((size + i) & 255) for i, b in enumerate(head[:32]))
            if not decoded.startswith(MAGIC):
                raise ValueError("unrecognized bundle signature")
            f.seek(32)
            block = bytes(b ^ (i & 255) for i, b in enumerate(f.read(4064), 32))
            return decoded + block + f.read(), "legacy", 0
        end = head.index(0, head.index(0, start + 12) + 1) + 1
        length = struct.unpack_from(">Q", head, end)[0]
        extra = path.stat().st_size - start - length
        if extra < 0 or length < 48:
            raise ValueError("invalid UnityFS size")
        f.seek(start)
        return f.read(length), start, extra


def safe(name):
    return re.sub(r'[^\w. -]', '_', name).strip('. ')[:100] or "clip"


def scan(task):
    path, out = task
    row = dict(file=path.name, types={}, containers=0, references=[], signatures={}, exports=[], errors=[])
    try:
        blob, row["prefix"], row["extra"] = read_bundle(path)
        # Never resolve external CABs against the working tree. This index
        # describes exactly what each individual bundle contains.
        def parse(data):
            return UnityPy.load(data, path=str(out / ".no-dependencies"))

        try:
            env = parse(blob)
        except Exception:
            # One padded source has a zero gap just before the declared EOF.
            # Confirm the moved tail by parsing the complete block table.
            gap = len(blob) - len(blob.rstrip(b"\0"))
            if not 64 <= gap <= min(row["extra"], 65536):
                raise
            with path.open("rb") as f:
                f.seek(row["prefix"] + len(blob))
                tail = f.read(gap)
            env = parse(blob[:-gap] + tail)
            row["recovered_tail"] = gap
        objects = env.objects
        row["types"] = dict(Counter(obj.type.name for obj in objects))
        if not objects:
            raise ValueError("no serialized objects")
        paths = list(env.container)
        row["containers"] = len(paths)
        row["sample"] = paths[:1]
        row["references"] = [p for p in paths if NAMES.search(p)]
        for file in next(iter(env.files.values())).files.values():
            data = getattr(file, "reader", file).bytes
            for sig in SIGNS:
                at = data.find(sig)
                if at >= 0:
                    row["signatures"].setdefault(sig.hex(), []).append(at)
        for obj in objects:
            kind = obj.type.name
            if kind not in ("TextAsset", "AudioClip", "VideoClip", "MovieTexture"):
                continue
            name = obj.peek_name() or str(obj.path_id)
            if kind in ("VideoClip", "MovieTexture"):
                row.setdefault("video", []).append(name)
                continue
            if kind == "TextAsset" and not NAMES.search(name):
                continue
            try:
                if kind == "AudioClip":
                    samples = obj.read().samples
                    if not samples:
                        raise ValueError("empty audio clip")
                    files = [(Path("clips") / safe(n), b) for n, b in samples.items()]
                else:
                    b = obj.read().m_Script
                    if isinstance(b, str):
                        b = b.encode("utf-8", "surrogateescape")
                    folder = "banks" if Path(name).suffix.lower() in SOUND_EXTS else "metadata"
                    files = [(Path(folder) / safe(name), b)]
                for dest, payload in files:
                    dest = dest.parent / (path.stem + "_" + str(obj.path_id) + "_" + dest.name)
                    (out / dest.parent).mkdir(exist_ok=True, parents=True)
                    (out / dest).write_bytes(payload)
                    row["exports"].append(dest.as_posix())
            except Exception as exc:
                row["errors"].append(f"{kind} {name}: {exc}")
    except Exception as exc:
        row["errors"].append(f"{type(exc).__name__}: {exc}")
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", type=Path, default=ROOT / "assets/bundles")
    parser.add_argument("--out", type=Path, default=ROOT / "assets/bundles-audio")
    parser.add_argument("--workers", type=int, default=5)
    args = parser.parse_args()
    paths = sorted(args.src.glob("*.dat"))
    if not paths:
        parser.error("No .dat bundles")
    args.out.mkdir(exist_ok=True, parents=True)
    start = time.monotonic()
    stats = Counter()
    types = Counter()
    with ProcessPoolExecutor(max_workers=args.workers) as pool, \
            (args.out / "inventory.jsonl").open("w", encoding="utf-8") as log:
        for row in pool.map(scan, ((p, args.out) for p in paths), chunksize=6):
            stats["bundles"] += 1
            stats["objects"] += sum(row["types"].values())
            stats["exports"] += len(row["exports"])
            stats["errors"] += len(row["errors"])
            stats["references"] += len(row["references"])
            stats["signatures"] += len(row["signatures"])
            types.update(row["types"])
            print(json.dumps(row, ensure_ascii=False), file=log)
            if stats["bundles"] % 200 == 0:
                log.flush()
                print(int(time.monotonic() - start), dict(stats), flush=True)
    print(dict(stats), types, flush=True)


if __name__ == "__main__":
    main()
