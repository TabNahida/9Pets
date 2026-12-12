"""Build deterministic, seekable 9Pets web media ZIPs. Only export game events used by the site."""
import argparse
import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "dist/reslib"
AUDIO = ROOT / "assets/audio-extracted"
OUT = ROOT / "release-assets/assets-media-v2"
LIMIT = 90 * 2**20


def read(file):
    return json.loads(file.read_text(encoding="utf-8"))


def paths(group):
    if isinstance(group, str):
        yield group
    elif isinstance(group, list):
        for item in group:
            yield from paths(item)
    elif isinstance(group, dict):
        for item in group.values():
            yield from paths(item)


def media():
    events = read(LIB / "events.json")["events"]
    fonts = ROOT / "docs/assets/fonts"
    yield "site", [("site/fonts/" + p.name, p) for p in sorted(fonts.iterdir())
                   if p.suffix in {".woff2", ".ttf", ".txt"}]
    yield "core", [("events.json", LIB / "events.json")]
    for folder in ("effects", "story", "video", "story-video", "profile", "icons", "scenery", "bonus"):
        entries = [(p.relative_to(LIB).as_posix(), p) for p in sorted((LIB / folder).rglob("*"))
                   if (p.suffix in {".json", ".webp", ".webm", ".png", ".moc3"} or
                       (folder=="bonus" and p.suffix in {".ogg",".wav"})) and ".partial." not in p.name]
        if not entries and folder in ('effects', 'story'):
            raise ValueError(f"Missing {folder}")
        yield folder, entries
    cast = read(ROOT / "docs/registry/v1/media/voices.json")["characters"]
    battle = [2000035, 2000036, 3410001, 3410002]
    for path in sorted((LIB / "effects").glob("*.json")):
        for _, tracks in read(path)["timelines"].values():
            battle.extend(t[3] for t in tracks if t[0] == 10)
    seen = set()

    def audio(ids):
        for key in ids:
            for name in paths(events.get(str(key))):
                if name in seen:
                    continue
                p = AUDIO / name
                if p.suffix not in {".ogg", ".wav"} or not p.resolve().is_relative_to(AUDIO.resolve()):
                    raise ValueError(name)
                seen.add(name)
                yield "audio/" + name, p

    yield "battle", audio(battle)
    yield "cast", audio(row[0] for rows in cast.values() for row in rows)
    yield "lines", audio(read(LIB / "story-online-ids.json"))


def chunks(entries):
    size = 0
    chunk = []
    for name, path in entries:
        length = path.stat().st_size + 100 + len(name.encode()) * 2
        if chunk and size + length > LIMIT:
            yield chunk
            chunk, size = [], 0
        size += length
        chunk.append((name, path))
    if chunk:
        yield chunk


def package(groups=()):
    OUT.mkdir(exist_ok=True, parents=True)
    manifest = OUT / 'media.json'
    index = read(manifest) if groups and manifest.exists() else {}
    for group, files in media():
        if groups and group not in groups:
            continue
        index = {name: row for name, row in index.items() if name.rsplit("-", 1)[0] != f"9pets-{group}"}
        for num, chunk in enumerate(chunks(files), start=1):
            path = OUT / f"9pets-{group}-{num:02d}.zip"
            with zipfile.ZipFile(path, "w", allowZip64=False) as archive:
                for name, source in chunk:
                    archive.writestr(zipfile.ZipInfo("reslib/" + name), source.read_bytes())
            with path.open("rb") as fp:
                digest = hashlib.file_digest(fp, "sha256").hexdigest()
            index[path.name] = {"sha256": digest, "size": path.stat().st_size, "count": len(chunk)}
            print(path.name, len(chunk), path.stat().st_size, flush=True)
    (OUT / "media.json").write_text(json.dumps(index, sort_keys=True, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("groups", nargs="*", help="Rebuild only these groups, retaining all others")
    package(parser.parse_args().groups)
