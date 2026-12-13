"""Link Reverse:1999 event numbers to playable local Wwise media.

The public tables provide event and bank *names* only. They are never used
as a source of sound. Every output path is backed by an extracted file,
a local bank's HIRC event, its Play action, and a matching sound source.
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
import struct
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
REVISION = "4ebd80c77aa9a039c66af13dfede16aba3404620"
BASE = "https://raw.githubusercontent.com/St-Pavlov-Foundation/re1999-data/" + REVISION + "/data/json/"
TABLES = ("role_audio", "story_audio_role", "fight_audio", "story_audio",
          "story_audio_branch", "story_audio_effect", "story_audio_main", "story_audio_short",
          "story_audio_system", "story_role_audio", "ui_audio", "bg_audio")


def fnv1(name: str) -> int:
    """Wwise ShortID for ASCII event names (multiply before XOR)."""
    value = 2166136261
    for byte in name.lower().encode():
        value = ((value * 16777619) & 0xFFFFFFFF) ^ byte
    return value


def number(data, offset=0):
    return struct.unpack_from("<I", data, offset)[0]


def read_hirc(blob):
    pos = 0
    version = None
    while pos + 8 <= len(blob):
        tag, length = struct.unpack_from("<4sI", blob, pos)
        pos += 8
        end = pos + length
        if end > len(blob):
            raise ValueError("Invalid bank chunk length")
        if tag == b"BKHD":
            version = number(blob, pos)
        if tag == b"HIRC":
            if version != 150:
                raise ValueError(f"Unsupported bank version {version}")
            count = number(blob, pos)
            pos += 4
            for _ in range(count):
                kind, size, key = struct.unpack_from("<BII", blob, pos)
                if size < 4 or pos + 5 + size > end:
                    raise ValueError("Invalid HIRC object length")
                yield key, (kind, blob[pos + 9:pos + 5 + size])
                pos += 5 + size
            if pos != end:
                raise ValueError("HIRC length mismatch")
        pos = end


def load_tables(folder, fetch=False):
    folder.mkdir(exist_ok=True, parents=True)
    tables = {}
    for table in TABLES:
        path = folder / (table + ".json")
        if not path.is_file() and fetch:
            with urlopen(BASE + path.name, timeout=60) as response:
                data = response.read()
            json.loads(data)
            path.write_bytes(data)
        if not path.is_file():
            raise FileNotFoundError(f"Missing {path}. Pass --fetch to cache the public event tables.")
        tables[table] = json.loads(path.read_text("utf-8-sig"))
    return tables


def soundbank_paths(extracted):
    banks = defaultdict(dict)
    streams = {}
    with (extracted / "index.csv").open(encoding="utf-8-sig") as file:
        for row in csv.DictReader(file):
            if row["status"] not in ("ok", "linked"):
                continue
            name = row["source"]
            path = row["output"]
            if not path or ".." in Path(path).parts or Path(path).is_absolute():
                raise ValueError(f"Invalid media path {path!r}")
            if name.lower().endswith(".bnk"):
                banks[name][int(row["media_id"])] = path
            elif name.lower().endswith(".wem"):
                parent = Path(name).parent.name
                streams[(parent if parent != "Media" else "common", int(row["media_id"]))] = path
    return banks, streams


def playable_actions(objects, event_id):
    event_type, event = objects.get(event_id, (None, b""))
    if event_type != 4 or not event:
        return
    # Wwise encodes small counts in one byte. Skip unknown layouts.
    if len(event) != 1 + 4 * event[0]:
        return
    for i in range(event[0]):
        key = number(event, 1 + i * 4)
        action_type, action = objects.get(key, (None, b""))
        # 0x04 is Play. Other actions can stop/reset a sound or set state.
        if action_type == 3 and len(action) >= 9 and action[1] == 4:
            yield number(action, 2), action[7:9] == b"\0\0"


def source_graph(objects):
    """Build direct parent links. We never search arbitrary HIRC bytes for IDs."""
    parents = defaultdict(list)
    media = {}
    for key, (kind, data) in objects.items():
        if kind == 2:
            # AkBankSourceData, v150. Exclude synthesis/effect plugins, which
            # have no standalone source. The language flag is bit zero.
            if len(data) < 26 or data[0] & 15 != 1:
                continue
            media[key] = (number(data, 5), bool(data[13] & 1))
            base = 14
        elif kind == 11:
            # Single-source music tracks in v150. Skip multi-source looping
            # arrangements that cannot be represented by one browser clip.
            if len(data) < 27 or number(data, 1) != 1 or data[5] & 15 != 1:
                continue
            entries = number(data, 19)
            if entries == 0:
                continue
            base = 23 + entries * 44 + 4
            if base + 4 > len(data):
                continue
            curves = number(data, base)
            base += 4
            for _ in range(curves):
                if base + 12 > len(data):
                    break
                base += 12 + 12 * number(data, base + 8)
            if base + 12 > len(data) or objects.get(number(data, base + 8), (None,))[0] != 10:
                continue
            media[key] = (number(data, 10), bool(data[18] & 1))
        elif kind in (10, 12, 13):
            base = 1
        elif kind in (5, 6, 7, 9):
            base = 0
        else:
            continue
        # AkNodeBaseParams with no custom FX, mixer or bus metadata.
        if data[base:base + 4] == b"\0\0\0\0" and len(data) >= base + 12:
            parents[number(data, base + 8)].append(key)

    def descend(key, seen=frozenset()):
        if key in seen:
            return
        if key in media:
            yield media[key]
            return
        for child in parents.get(key, ()):
            yield from descend(child, seen | {key})
    return descend


def register(output, lang, choices, simultaneous):
    if not choices:
        return
    chosen = choices[0] if len(choices) == 1 else choices
    if lang not in output:
        output[lang] = chosen
    elif lang == "common" and simultaneous and output[lang] != chosen:
        layers = output.setdefault("layers", {}).setdefault(lang, [])
        if chosen not in layers:
            layers.append(chosen)


def bank_events(path, objects, extracted, streams, events):
    sources = source_graph(objects)
    lang = path.parent.name if path.parent.name in {"zh", "en", "jp", "kr"} else "common"
    mapped = {}
    for event_id, audio_id in events.items():
        hit = {}
        for target, immediate in playable_actions(objects, event_id):
            candidates = defaultdict(list)
            for media, localized in sources(target):
                channel = lang if localized else "common"
                file = extracted.get(media) or streams.get((channel, media))
                if file and file not in candidates[channel]:
                    candidates[channel].append(file)
            for channel, paths in candidates.items():
                register(hit, channel, paths, immediate)
        if hit:
            for key in audio_id:
                # Some voices are shared by all languages with a neutral
                # Wwise language flag. Keep the installed bank locale for
                # these voice-only entries; never move mixed skill effects.
                if 1300000 <= key < 1400000 and lang != "common" and set(hit) == {"common"}:
                    mapped[key] = {lang: hit["common"]}
                else:
                    mapped[key] = hit
    return mapped


def build(root, extracted, tables):
    lookups = defaultdict(lambda: defaultdict(set))
    names = {}
    event_names = defaultdict(set)
    for table, entries in tables.items():
        for row in entries:
            bank = row["bankName"].lower()
            event = row["eventName"].lower()
            if not bank or not event:
                continue
            pair = (bank, event)
            key = row["id"]
            names.setdefault(key, set()).add(pair)
            event_names[fnv1(event)].add(event)
            lookups[bank][fnv1(event)].add(key)

    local, streams = soundbank_paths(extracted)
    matches = defaultdict(dict)
    physical = defaultdict(set)
    # Prefer zh banks for duplicated common sources in language-specific banks.
    files = sorted(root.rglob("*.bnk"), key=lambda p: (p.parent != root, p.parent.name != "zh", p.name))
    for file in files:
        name = file.stem.lower()
        objects = dict(read_hirc(file.read_bytes()))
        for event_id, (kind, _) in objects.items():
            if kind == 4:
                physical[event_id].add(name)
        if name not in lookups:
            continue
        rel = file.relative_to(root).as_posix()
        mapping = bank_events(file, objects, local.get(rel, {}), streams, lookups[name])
        for audio_id, hit in mapping.items():
            for channel, paths in hit.items():
                matches[audio_id].setdefault(channel, paths)

    # Newer content sometimes splits a bank into several parts without
    # renaming events. Accept only a unique ShortID with one physical bank.
    moved = defaultdict(lambda: defaultdict(set))
    for key, aliases in names.items():
        if key in matches or len(aliases) != 1:
            continue
        bank, event = next(iter(aliases))
        short_id = fnv1(event)
        possible = physical.get(short_id, set())
        if len(event_names[short_id]) == len(possible) == 1 and bank not in possible:
            moved[next(iter(possible))][short_id].add(key)
    for file in files:
        moved_events = moved.get(file.stem.lower())
        if not moved_events:
            continue
        rel = file.relative_to(root).as_posix()
        mapping = bank_events(file, dict(read_hirc(file.read_bytes())), local.get(rel, {}), streams, moved_events)
        for key, hit in mapping.items():
            for channel, paths in hit.items():
                matches[key].setdefault(channel, paths)
    return matches, names


def write_json(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, default=ROOT / "assets/audios/Android")
    cli.add_argument("--extracted", type=Path, default=ROOT / "assets/audio-extracted")
    cli.add_argument("--tables", type=Path, default=ROOT / ".tmp/v2/media/event-tables")
    cli.add_argument("--out", type=Path, default=ROOT / "dist/reslib/events.json")
    cli.add_argument("--fetch", action="store_true", help="Fetch missing event tables from the pinned data snapshot")
    opts = cli.parse_args()
    tables = load_tables(opts.tables, opts.fetch)
    matches, names = build(opts.source, opts.extracted, tables)
    report = {}
    for table, entries in tables.items():
        keys = {row["id"] for row in entries}
        counts = Counter(lang for key in keys for lang in matches.get(key, {}))
        report[table] = dict(total=len(keys), matched=len(keys & matches.keys()), **counts)
    print(json.dumps(report, indent=2))
    print("Mapped", len(matches), "unique numbers. Multiple ID definitions:", sum(len(v)>1 for v in names.values()))
    # Keep Wwise bank directory names in file paths, but expose the same
    # language keys used by the browser, story tracks and imported clips.
    for row in matches.values():
        for channels in (row, row.get("layers", {})):
            for bank, locale in (("jp", "ja"), ("kr", "ko")):
                if bank in channels:
                    channels[locale] = channels.pop(bank)
    write_json(opts.out, {"version":1, "revision":REVISION, "events":dict(sorted(matches.items()))})


if __name__ == "__main__":
    main()
