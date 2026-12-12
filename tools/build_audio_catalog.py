"""Build a portable, offline listening page next to extract_wwise.py output."""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def category(key):
    if re.search(r"ma?i?nvoc|mianvoc|_vo_skin", key):
        return "主页与衣着"
    if re.search(r"skill|fight|combat|^hit_", key):
        return "战斗"
    if re.search(r"plotvoc|mainstory|prologue|cutscene|story", key):
        return "剧情"
    if "music" in key or "bgm" in key:
        return "音乐"
    if "activity" in key:
        return "活动"
    if key.startswith("ui_"):
        return "界面"
    return "其他"


def build(out):
    heroes = json.loads((ROOT / "docs/registry/v1/index.json").read_text("utf-8"))["characters"]
    names = {r["charId"]: [r["nameZh"], r["nameEn"]] for r in heroes}
    groups = defaultdict(list)
    with (out / "index.csv").open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if r["status"] != "ok":
                continue
            path = Path(r["output"])
            if path.is_absolute() or ".." in path.parts:
                raise ValueError(path)
            groups[path.parent.as_posix()].append([path.name, round(float(r["seconds"]), 3)])
    entries = []
    for parent, tracks in groups.items():
        p = Path(parent)
        match = re.search(r"hero(\d{4})", p.name, flags=re.I)
        hero = match[1] if match else ""
        language = next((s for s in p.parts if s in ("zh", "en", "jp", "kr")), "common")
        entries.append([parent, language, category(p.name.lower()), *names.get(hero, ["", ""]), tracks])

    def order(entry):
        path, lang, group, zh, en, _ = entry
        return (lang != "zh", lang, group != "主页与衣着", group != "战斗",
                group, zh not in ("37", "6", "未锈铠"), not zh, zh, path)

    entries.sort(key=order)
    text = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    shell = Path(__file__).with_name("audio_catalog.html").read_text("utf-8")
    (out / "试听.html").write_text(shell.replace("/*CATALOG*/[]", text), encoding="utf-8")
    print(len(entries), "groups,", sum(map(len, groups.values())), "playable tracks")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "assets/audio-extracted")
    build(parser.parse_args().out)
