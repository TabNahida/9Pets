"""Export WebM cutscenes and their original cue sheets from local story bundles.

Run after build_story_reels.py. The default is the prologue plus 100023/24.
Use --scope main or --scope all for locally available later movies.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess

from build_story_reels import LANGUAGES, ROOT, UnityPy, audio_ref, compact, read_bundle

PROLOGUE = (100001, 100003, 100007, 100023, 100024)


def transcode(job):
    src, dst = job
    if dst.is_file() and dst.stat().st_size:
        return
    temp = dst.with_suffix(".part.webm")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?",
                    "-vf", "scale='min(1440,iw)':-2", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p",
                    "-crf", "29", "-b:v", "0", "-deadline", "good", "-cpu-used", "5", "-row-mt", "1",
                    "-tile-columns", "2", "-threads", "6", "-c:a", "libopus", "-b:a", "112k", str(temp)], check=True)
    temp.replace(dst)
    print(dst.name, dst.stat().st_size, flush=True)


def loop_wait(dialogue, lang, idx, events):
    # Looping shots wait for player input in the editor. During continuous
    # playback let each recording finish, including any initial cue delay.
    wait = dialogue[1][idx]
    if dialogue[0] not in (1, 2):
        return wait
    key, delays = audio_ref(dialogue[14])
    file = events.get(str(key), {}).get(lang)
    if isinstance(file, list):
        file = next(iter(file), None)
    if file:
        path = ROOT / "assets/audio-extracted" / file
        if path.is_file():
            result = subprocess.run(["ffprobe", "-v", "error", "-of", "csv=p=0", "-show_entries",
                                     "format=duration", str(path)], capture_output=True, text=True)
            try:
                return max(wait, float(result.stdout) + (delays[idx] if idx < len(delays) else 0) + .2)
            except ValueError:
                pass
    return max(wait, 2.2, min(8, len(dialogue[15][0]) * .13))


def cue_sheets(source, graph, start, files, out, jobs, events):
    frames = {r[0]: r for r in source[2]}
    edges = {links[0][0]: links[0][1] for links in graph if links}
    visited = set()
    cuts = []
    step, cut = start, None
    while step in frames and step not in visited:
        visited.add(step)
        row = frames[step]
        for video in row[8]:
            name, delay, operation, loop = video[:4]
            key = name.lower()
            if operation == 1:
                if cut and cut["name"] == key:
                    cut = None
                continue
            if operation != 0:
                continue
            available = {}
            for lang in ("common", "zh", "en"):
                file = files.get(key if lang == "common" else lang + "/" + key)
                if file:
                    dest = out / (lang + "-" + file.stem.lower() + ".webm")
                    available[lang] = dest.name
                    jobs[file] = dest
            if not available:
                cut = None
                continue
            cut = {"name": key, "files": available, "loop": loop, "cues": [],
                   "length": {lang: -delay[idx] for idx, lang in LANGUAGES}}
            cuts.append(cut)
        if cut:
            cut["cues"].append([step, {lang: round(t, 3) for lang, t in cut["length"].items()}])
            for idx, lang in LANGUAGES:
                wait = loop_wait(row[2], lang, idx, events) if cut["loop"] else row[2][1][idx]
                cut["length"][lang] = round(cut["length"][lang] + wait, 3)
        step = edges.get(step)
    return cuts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope", choices=["prologue", "main", "all"], default="prologue")
    parser.add_argument("--bundle", type=Path, default=ROOT / "assets/bundles/cb7baaa1e176dd91dbb5aff21abcb7b0.dat")
    parser.add_argument("--story", type=Path, default=ROOT / "dist/reslib/story")
    parser.add_argument("--out", type=Path, default=ROOT / "dist/reslib/story-video")
    parser.add_argument("--workers", type=int, default=3)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    videos = ROOT / "assets/videos"
    files = {f.relative_to(videos).as_posix().lower(): f for f in videos.rglob("*.mp4")}
    env = UnityPy.load(read_bundle(args.bundle)[0], path=str(args.out / ".unused"))
    index = {o.peek_name(): o for o in env.objects if o.type.name == "TextAsset"}

    def read(name):
        return json.loads(index[name].read().m_Script.lstrip("\ufeff"))

    if args.scope == "main":
        chapters = json.loads((ROOT / "docs/registry/v1/media/stories.json").read_text("utf-8"))["chapters"]
        scripts = {i for ch in chapters if ch["kind"] == "main" for r in ch["entries"] for i in r["storyIds"]}
    elif args.scope == "all":
        scripts = {int(p.stem) for p in (args.story / "steps").glob("*.json") if int(p.stem) >= 100000}
    else:
        scripts = PROLOGUE
    output, jobs = {}, {}
    event_file = args.story.parent / "events.json"
    events = json.loads(event_file.read_text("utf-8"))["events"] if event_file.is_file() else {}
    for script in sorted(scripts):
        path = args.story / "steps" / f"{script}.json"
        if not path.exists():
            continue
        start = json.loads(path.read_text("utf-8"))["start"]
        cuts = cue_sheets(read(f"json_story_step_{script}"), read(f"json_story_group_{script}"),
                          start, files, args.out, jobs, events)
        if cuts:
            output[script] = cuts
    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(transcode, jobs.items()))
    (args.out / "index.json").write_text(compact(output), encoding="utf-8")
    print(len(output), "scripts", len(jobs), "WebM files")


if __name__ == "__main__":
    main()
