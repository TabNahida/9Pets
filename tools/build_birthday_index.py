"""Build the birthday reading index from the existing character table."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets/source-cache/re1999-data/cn/character.json"
REGISTRY = ROOT / "docs/registry/v1"
INDEX = REGISTRY / "media/birthdays.json"

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def build_index():
    catalog = {row["charId"]: row for row in read_json(REGISTRY / "index.json")["characters"]}
    characters = {}
    for row in read_json(SOURCE):
        key = str(int(row["id"]))
        if key not in catalog:
            continue
        lines = []
        for raw in (row.get("desc") or "").split("|"):
            text = re.sub(r"[\u200b\ufeff]", "", raw).strip()
            if re.search(r"[\u3400-\u9fffA-Za-z]", text):
                lines.append(text)
        if lines:
            characters[key] = {"name": catalog[key]["nameZh"] or row["name"],
                               "birthday": row.get("roleBirthday") or catalog[key]["birthday"],
                               "lines": lines}
    if not characters:
        raise ValueError("No usable birthday stories found")
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    data = {"version": 1, "characters": characters}
    INDEX.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return data


if __name__ == "__main__":
    data = build_index()
    print(sum(len(c["lines"]) for c in data["characters"].values()), "birthday passages")
