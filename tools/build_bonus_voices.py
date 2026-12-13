"""Collect actor-specific Wwise lines not used by the main site or story reels.

Run after build_sound_events.py and build_story_reels.py. The event tables and
the local auto_mouth bundle supply names only. Every take must resolve to a
single playable file from the same localized bank as its named Wwise event.
"""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import shutil

if __package__:
    from .build_sound_events import ROOT, bank_events, fnv1, load_tables, read_hirc, soundbank_paths
    from .package_reslib import AUDIO, LIB, paths, read
else:
    from build_sound_events import ROOT, bank_events, fnv1, load_tables, read_hirc, soundbank_paths
    from package_reslib import AUDIO, LIB, paths, read


BANKS = ROOT / "assets/audios/Android"
OUT = LIB / "bonus"
LANGUAGES = ("zh", "en", "ja", "ko")
BANK_CODES = {"ja": "jp", "ko": "kr"}
HERO = re.compile(r"hero_?(3\d{3})(?!\d)")


def identify(bank, event):
    shop = re.fullmatch(r"systemvoc_shop(3\d{3})", bank)
    if shop and re.fullmatch(rf"play_{bank}_\d+", event):
        return shop[1], "shop"
    # A mention in a plot or activity title alone is not a speaker credit.
    # Require an explicit actor ID in both the physical bank and the Play event.
    roles = HERO.findall(bank)
    if len(roles) != 1 or HERO.findall(event) != roles or not event.startswith("play_"):
        return None
    if "npc" in event or "sfx" in event or "monster" in event:
        return None
    if "activityvoc" in bank or "_activitystory" in bank or "illusion_" in bank:
        return roles[0], "activity"
    if "_level_" in bank:
        return roles[0], "level"
    if "_mainstory" in bank or bank.startswith(("plotvoc_", "dungeon_story_")):
        return roles[0], "story"
    return None


def shop_events():
    if __package__:
        from .extract_bundle_audio import UnityPy, read_bundle
    else:
        from extract_bundle_audio import UnityPy, read_bundle
    bundle = ROOT / "assets/bundles/f6df1b8346464bb049b59c5900591cb8.dat"
    env = UnityPy.load(read_bundle(bundle)[0], path=str(OUT / ".unused"))
    for obj in env.objects:
        if obj.type.name == "TextAsset" and obj.peek_name().startswith("systemvoc_shop"):
            for name in json.loads(obj.read().m_Script.lstrip("\ufeff")):
                yield obj.peek_name().lower(), name.lower()


def original_paths():
    events = read(LIB / "events.json")["events"]
    ids = set(read(LIB / "story-online-ids.json"))
    ids.update([2000035, 2000036, 3410001, 3410002])
    for path in sorted((LIB / "effects").glob("*.json")):
        for _, tracks in read(path)["timelines"].values():
            ids.update(track[3] for track in tracks if track[0] == 10)
    cast = read(ROOT / "docs/registry/v1/media/voices.json")["characters"]
    ids.update(item[0] for entries in cast.values() for item in entries)
    return {file for key in ids for file in paths(events.get(str(key)))}


def collect(named, roster, used):
    lookup = defaultdict(dict)
    for bank, event in sorted(set(named)):
        owner = identify(bank, event)
        if not owner or owner[0] not in roster:
            continue
        key = fnv1(event)
        if lookup[bank].setdefault(key, (event, *owner))[0] != event:
            raise ValueError(f"Conflicting Wwise events in {bank}")
    extracted, streams = soundbank_paths(AUDIO)
    result = defaultdict(list)
    for bank, events in lookup.items():
        sources = {}
        for lang in LANGUAGES:
            rel = f"{BANK_CODES.get(lang,lang)}/{bank}.bnk"
            if rel not in extracted:
                continue
            file = BANKS / rel
            objects = dict(read_hirc(file.read_bytes()))
            # Look up by ShortID rather than assigning new game event numbers.
            sources[lang] = bank_events(file, objects, extracted[rel], streams, {k: {k} for k in events})
        for key, (event, role, kind) in events.items():
            row = {"event": event, "type": kind}
            for lang, matches in sources.items():
                folder = BANK_CODES.get(lang, lang)
                src = matches.get(key, {}).get(folder)
                if not isinstance(src, str) or src in used:
                    continue
                if not src.startswith(f"{folder}/{bank}/") or not src.endswith((".ogg", ".wav")):
                    continue
                if not (AUDIO / src).resolve().is_relative_to(AUDIO.resolve()):
                    raise ValueError(src)
                if not (AUDIO / src).is_file():
                    raise FileNotFoundError(src)
                row[lang] = src
                used.add(src)
            if any(lang in row for lang in LANGUAGES):
                result[role].append(row)
    for rows in result.values():
        rows.sort(key=lambda r: (r["type"] != "shop", r["type"],
                                 [int(s) if s.isdigit() else s for s in re.split(r"(\d+)", r["event"])]))
    return dict(sorted(result.items()))


def main():
    tables = load_tables(ROOT / ".tmp/v2/media/event-tables")
    events = [(r["bankName"].lower(), r["eventName"].lower()) for table in tables.values() for r in table]
    events.extend(shop_events())
    roster = {row["charId"] for row in read(ROOT / "docs/registry/v1/index.json")["characters"]
              if not row.get("profileOnly")}
    characters = collect(events, roster, original_paths())
    for lang in LANGUAGES:
        counts = Counter()
        for rows in characters.values():
            for row in rows:
                if src := row.get(lang):
                    target = OUT / "audio" / src
                    target.parent.mkdir(exist_ok=True, parents=True)
                    shutil.copyfile(AUDIO / src, target)
                    counts[row["type"]] += 1
        print(lang, sum(any(lang in r for r in rows) for rows in characters.values()),
              "characters,", sum(counts.values()), "lines", counts)
    (OUT / "index.json").write_text(json.dumps({"characters": characters}, separators=(",", ":")) + "\n",
                                    encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
