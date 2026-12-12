"""Turn bundled scenarios into an on-demand, branched browser story library.

Run before build_story_backgrounds.py. No external dialogue or audio is fetched.
The source table is in editor order. Each edge is [fromStep,toStep,choice].
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re

from extract_bundle_audio import ROOT, UnityPy, read_bundle

LANGUAGES = ((0, "zh"), (2, "en"), (4, "ja"))
MARKUP = re.compile(r"</?(?:b|i|u|s|size|color|align|voffset|line-height|alpha|sprite|font|material|space|width|indent)(?:[ =>][^>]*)?>", re.I)


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def localized(values):
    if isinstance(values, str):
        values = [values]
    return {lang: MARKUP.sub("", values[i].replace("<br>", "\n")).strip()
            for i, lang in LANGUAGES if i < len(values) and values[i]}


def audio_ref(raw):
    parts = str(raw).split("#", 1)
    if not parts[0].isdigit() or not int(parts[0]):
        return 0, []
    try:
        delays = [float(v or 0) for v in parts[1].split("|")] if len(parts) > 1 else []
    except ValueError:
        delays = []
    return int(parts[0]), delays


def compile_story(scenario, group):
    graph = {links[0][0]: links for links in group if links}
    incoming = {b for links in group for _, b, _ in links}
    frames = {}
    stats = Counter()
    for source in scenario[2]:
        sid, dialogue = source[0], source[2]
        frame = {}
        # Type 0 is a staging cue. It can still hold a previous line and
        # sound ID in the editor, neither of which should be repeated.
        if dialogue[0] and (text := localized(dialogue[15])):
            frame["text"] = text
            if names := localized(dialogue[11]):
                frame["names"] = names
            if dialogue[0] in (2, 6, 8, 9):
                frame["title"] = True
            voice, delays = audio_ref(dialogue[14])
            if voice:
                frame["audio"] = voice
                stats["voices"] += 1
            if delays:
                frame["delay"] = delays
            if source[3]:
                frame["cast"] = [[actor[0], actor[1], *[localized(seq) for seq in actor[3:6]]]
                                 for actor in source[3]]
            stats["lines"] += 1
        if path := source[4][1]:
            frame["bg"] = path.lower()
        if source[5]:
            frame["fx"] = [[cue[0], cue[3], cue[2], cue[4]] for cue in source[5] if cue[0]]
        links = graph.get(sid, [])
        if len(links) > 1 or any(label for _, _, label in links):
            frame["options"] = [[label, target] for _, target, label in links]
            stats["choices"] += len(links) > 1
        if links:
            frame["next"] = links[0][1]
        frames[sid] = frame

    starts = [sid for sid in frames if sid not in incoming]
    # In a small number of editor scenes there are disconnected test cues.
    # Follow the longest playable root, retaining all edges for optional paths.
    def length(sid):
        seen = set()
        n = 0
        while sid in frames and sid not in seen:
            seen.add(sid)
            n += int("text" in frames[sid])
            sid = frames[sid].get("next")
        return n

    start = max(starts or list(frames), key=length)
    return {"start": start, "frames": frames}, stats


def event_order(stories, directory):
    """Put the prologue, first chapter, 37 and 6 in the first downloadable volumes."""
    chapters = json.loads(directory.read_text(encoding="utf-8"))["chapters"]

    def chapter_ids(ids):
        return [sid for n in ids for c in chapters if c["id"] == n
                for entry in c["entries"] for sid in entry["storyIds"]]

    featured = chapter_ids([1, 2, 1017]) + list(range(307901, 307913))
    main = chapter_ids(range(3, 17))
    rest = [sid for sid in stories if sid >= 100000]
    ordered = {}
    for sid in dict.fromkeys(featured + main + sorted(i for i in rest if str(i).startswith("3079")) + rest):
        if sid not in stories:
            continue
        start, frames = stories[sid]
        # The featured episodes are packed as a complete unit. For later
        # volumes, keep the main route together ahead of optional lines.
        route = {}
        if sid not in featured:
            step = start
            while step in frames and step not in route:
                route[step] = frames[step]
                step = frames[step][0]
        for _, ids in (route | frames).values():
            ordered.update(dict.fromkeys(ids))
    return list(ordered)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, default=ROOT/"assets/bundles/cb7baaa1e176dd91dbb5aff21abcb7b0.dat")
    parser.add_argument("--out", type=Path, default=ROOT/"dist/reslib/story")
    parser.add_argument("--references", type=Path, default=ROOT/".tmp/story-bgs.json")
    parser.add_argument("--chapters", type=Path, default=ROOT/"docs/registry/v1/media/stories.json")
    args = parser.parse_args()
    dest = args.out / "steps"
    dest.mkdir(parents=True, exist_ok=True)
    env = UnityPy.load(read_bundle(args.bundle)[0], path=str(dest/".unused"))
    index = {o.peek_name(): o for o in env.objects if o.type.name == "TextAsset"}

    def read(name):
        return json.loads(index[name].read().m_Script.lstrip("\ufeff"))

    scripts = {}
    audio = {}
    backgrounds = Counter()
    speaker_scores = {}
    all_stats = Counter()
    for name in sorted(index):
        if not name.startswith("json_story_step_"):
            continue
        sid = int(name.removeprefix("json_story_step_"))
        scenario = read(name)
        story, stats = compile_story(scenario, read(f"json_story_group_{sid}"))
        frames = story["frames"].values()
        backgrounds.update(x["bg"] for x in frames if x.get("bg"))
        # Tie a stage slot to a name only when the mouth track unambiguously
        # identifies the speaker. Ambiguous assignments get no animated model.
        for f in frames:
            cast = [item for item in f.get("cast", []) if item[2].get("zh")]
            speaker = f.get("names", {}).get("zh", "")
            if len(cast) == 1 and speaker and "？" not in speaker:
                speaker_scores.setdefault(cast[0][0], Counter())[speaker] += 1
        all_stats.update(stats)
        if stats["lines"]:
            audio[sid] = (story["start"], {
                step: (f.get("next"), ([f["audio"]] if "audio" in f else []) + [cue[0] for cue in f.get("fx", [])])
                for step, f in story["frames"].items()
            })
            (dest / f"{sid}.json").write_text(compact(story), encoding="utf-8")
            scripts[sid] = {"name": scenario[0], "lines": stats["lines"], "voices": stats["voices"],
                            "cover": next((x["bg"] for x in frames if x.get("bg") and "heiping" not in x["bg"]), "")}
    cast = {}
    for slot, names in speaker_scores.items():
        name, hits = names.most_common(1)[0]
        if hits >= 2 and hits / sum(names.values()) > .64:
            cast[slot] = name
    (args.out/"index.json").write_text(compact({"version": 1, "scripts": scripts, "cast": cast}), encoding="utf-8")
    (args.out.parent/"story-online-ids.json").write_text(compact(event_order(audio, args.chapters)), encoding="utf-8")
    args.references.parent.mkdir(parents=True, exist_ok=True)
    args.references.write_text(compact(backgrounds), encoding="utf-8")
    print(len(scripts), "scripts", dict(all_stats), len(cast), "stage slots", len(backgrounds), "backdrops")


if __name__ == "__main__":
    main()
