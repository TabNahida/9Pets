"""Index voiced story lines for each named character without copying dialogue or media.

Run after build_story_reels.py and build_sound_events.py. The UI loads the selected
script and language on demand. Unnamed, unreachable and conflicting lines stay
in their story context only.
"""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / "dist/reslib"
REGISTRY = ROOT / "docs/registry/v1"
LANGUAGES = ("zh", "en", "ja", "ko")
HERO_BANK = re.compile(r"hero_?(3\d{3})", re.I)
# Story captions keep these characters' ordinary names after a costume change.
# The bank ID distinguishes the two separate playable identities.
ALT_ROLES = {("3004", "3155"), ("3006", "3154")}


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def playable_steps(script):
    """Walk the default route and all choices, keeping scene order and avoiding loops."""
    stack, seen = [script["start"]], set()
    while stack:
        step = stack.pop()
        if step in seen:
            continue
        seen.add(step)
        frame = script["frames"].get(str(step))
        if not frame:
            continue
        yield int(step), frame
        stack.extend(target for _, target in reversed(frame.get("options", [])))
        if "next" in frame:
            stack.append(frame["next"])


def speaker(role, event):
    declared = set()
    for lang in LANGUAGES:
        clip = event.get(lang)
        if not clip:
            continue
        # A randomized sound is not a reliable recording of one caption.
        if not isinstance(clip, str) or "common_npc" in clip:
            return None
        declared.update(HERO_BANK.findall(clip))
    if not declared or declared == {role}:
        return role
    if len(declared) == 1:
        alternate = next(iter(declared))
        if (role, alternate) in ALT_ROLES:
            return alternate
    return None


def build(characters, stories, events, included):
    names = defaultdict(set)
    for row in characters:
        if not row.get("profileOnly") and row.get("nameZh"):
            names[row["nameZh"]].add(str(row["charId"]))
    valid_roles = {role for values in names.values() for role in values}
    candidates = {}
    conflicts = set()
    for script_id, script in stories:
        for step, frame in playable_steps(script):
            audio = frame.get("audio")
            if audio not in included or not any(frame.get("text", {}).get(l) for l in LANGUAGES):
                continue
            event = events.get(str(audio), {})
            if not any(event.get(l) for l in LANGUAGES):
                continue
            caption = frame.get("names", {}).get("zh")
            owners = names.get(caption, set())
            # Chapter 15 credits Ògail as Angelica. Only accept the alias
            # when the localized recording itself identifies the same hero.
            if (caption == "安琪蕾特" and "3162" in valid_roles and not owners
                    and any("hero3162" in str(event.get(l, "")) for l in LANGUAGES)):
                owners = {"3162"}
            if (script_id == 101435 and "3161" in valid_roles and not owners
                    and any("/plotvoc_npc539503chapter14/" in str(event.get(l, "")) for l in LANGUAGES)):
                owners = {"3161"}
            if len(owners) != 1:
                continue
            role = speaker(next(iter(owners)), event)
            if role not in valid_roles:
                continue
            row = (role, [script_id, step, audio])
            if candidates.setdefault(audio, row)[0] != role:
                conflicts.add(audio)
    result = defaultdict(list)
    recordings = set()
    for audio, (role, line) in candidates.items():
        signature = tuple(events[str(audio)].get(lang) for lang in LANGUAGES)
        if audio in conflicts or signature in recordings:
            continue
        recordings.add(signature)
        result[role].append(line)
    return dict(sorted(result.items()))


def main():
    characters = read(REGISTRY / "index.json")["characters"]
    events = read(MEDIA / "events.json")["events"]
    included = set(read(MEDIA / "story-online-ids.json"))
    included.difference_update(row[0] for rows in read(REGISTRY / "media/voices.json")["characters"].values()
                               for row in rows)
    chapters = read(REGISTRY / "media/stories.json")["chapters"]
    linked = {sid for c in chapters for e in c["entries"] for sid in e["storyIds"]}
    # Match the chapter list and extraChapters in docs/js/story-reel.js.
    scripts = read(MEDIA / "story/index.json")["scripts"]
    ids = sorted(int(sid) for sid, script in scripts.items()
                 if int(sid) in linked or (int(sid) >= 100000 and "测试" not in script["name"]))
    stories = ((sid, read(MEDIA / f"story/steps/{sid}.json")) for sid in ids)
    result = build(characters, stories, events, included)
    for lang in LANGUAGES:
        counts = Counter(role for role, lines in result.items() for _, _, audio in lines if events[str(audio)].get(lang))
        print(lang, len(counts), "characters,", sum(counts.values()), "lines")
    output = REGISTRY / "media/role-dialogue.json"
    output.write_text(json.dumps({"characters": result}, separators=(",", ":")) + "\n",
                      encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
