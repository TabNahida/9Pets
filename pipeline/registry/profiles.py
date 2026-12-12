"""Publish CN character records whose model bundles are not in the catalog yet.

Run python -m pipeline.registry.profiles, then python tools/build_birthday_index.py.
The full registry build also calls append_profiles. A real model always wins.
"""
from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import quote

from pipeline.combat.build_combat_data import CAREER_MAP, CN_DIR
from pipeline.config import DOCS_REGISTRY_DIR

STATS = ("hp", "atk", "def", "mdef", "technic")
# A pre-release NPC model is not a battle skin. Keep it outside the skin array.
STORY_MODELS = {
    "3161": {"profileModel": "profile/3161/model.model3.json", "profileVoices": "profile/3161/lines.json"},
}
# Config level is cumulative. Keep raw attributes without resonance or equipment.
LEVELS = {1: (0, 1), 30: (0, 30), 70: (1, 40), 120: (2, 50), 180: (3, 60)}


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def clean(text):
    return re.sub(r"<id:\d+>", "", text).strip()


def battle_profile(hero, tables):
    cid = hero["id"]
    levels = sorted((r for r in tables["character_level"]
                     if r["heroId"] == cid and r["level"] in LEVELS), key=lambda row: row["level"])
    # Unreleased units may contain generic attacks, anonymous spells and
    # identical 1000s in every stat. Never display them as playable data.
    if len(levels) < 2 or levels[-1]["hp"] <= levels[0]["hp"]:
        return None
    stats = []
    for r in levels:
        insight, level = LEVELS[r["level"]]
        stats.append({"insight": insight, "level": level, **{k: r[k] for k in STATS}})

    def spell(skill_id):
        s = tables["skill"].get(skill_id, {})
        effect = tables["skill_effect"].get(s.get("skillEffect"), {})
        if s.get("heroId") != cid or not s.get("name") or not effect.get("desc"):
            raise ValueError(f"Missing or invalid spell {skill_id} for character {cid}")
        result = {"id": skill_id, "name": s["name"], "desc": clean(effect["desc"])}
        if s["desc_art"]:
            result["quote"] = clean(s["desc_art"])
        return result

    groups = [[spell(int(s)) for s in group.split("#")[1:4]]
              for group in hero["skill"].split("|")[:2]]
    groups.append([spell(hero["exSkill"])])
    passives = sorted(({"insight": row["skillLevel"], **spell(row["skillPassive"])}
                       for row in tables["skill_passive_level"] if row["heroId"] == cid),
                      key=lambda row: row["insight"])
    labels = ["传承", *(group[0]["name"] for group in groups)]
    portrays = []
    for row in tables["skill_ex_level"]:
        if row["heroId"] != cid:
            continue
        desc = re.sub(r"▩(\d)%s\s*", lambda m: labels[int(m[1])] + " · ", clean(row["desc"]))
        portrays.append({"level": row["skillLevel"], "desc": desc.replace("|", " / ")})
    return {"stats": stats, "skills": groups, "passives": passives,
            "portrays": sorted(portrays, key=lambda row: row["level"])}


def read_profiles(source=CN_DIR):
    source = Path(source)
    heroes = [r for r in load(source / "character.json") if r.get("version") == "v4.2"]
    ids = {h["id"] for h in heroes}
    tables = {}
    for name in ("character_level", "skill_passive_level", "skill_ex_level", "skill", "skill_effect"):
        rows = load(source / f"{name}.json")
        if name == "skill":
            tables[name] = {r["id"]: r for r in rows if r["heroId"] in ids}
        elif name == "skill_effect":
            used = {s["skillEffect"] for s in tables["skill"].values()}
            tables[name] = {r["id"]: r for r in rows if r["id"] in used}
        else:
            tables[name] = [r for r in rows if r["heroId"] in ids]
    result = []
    for hero in heroes:
        slug = unicodedata.normalize("NFKD", hero["nameEng"]).encode("ascii", "ignore").decode()
        version = hero["version"].removeprefix("v")
        major, minor = map(int, version.split("."))
        result.append({
            "charId": str(hero["id"]), "slug": slug.replace(" ", "-"),
            "nameEn": hero["nameEng"], "nameZh": hero["name"], "birthday": hero["roleBirthday"],
            "rarity": hero["rare"] + 1, "afflatus": CAREER_MAP[hero["career"]],
            "releaseVersion": version, "releaseSortKey": major * 100 + minor,
            "thumb": "", "skins": [], "profileOnly": True,
            "profileImage": f"profile/{hero['id']}.png",
            **STORY_MODELS.get(str(hero["id"]), {}),
            "huijiUrl": "https://res1999.huijiwiki.com/wiki/" + quote(hero["name"]),
            "intro": hero["desc2"], "damage": "reality" if hero["dmgType"] == 1 else "mental",
            "battleProfile": battle_profile(hero, tables),
        })
    return result


def available_profiles(registry_dir):
    if (CN_DIR / "character.json").is_file():
        return read_profiles()
    # A model rebuild in a checkout without the optional CN cache must
    # preserve the checked-in profiles.
    index = registry_dir / "index.json"
    if not index.is_file():
        return []
    return [load(registry_dir / "characters" / f"{c['charId']}.json")["character"]
            for c in load(index)["characters"] if c.get("profileOnly")]


def append_profiles(index, profiles, registry_dir):
    entries = [c for c in index["characters"] if not c.get("profileOnly")]
    model_ids = {c["charId"] for c in entries}
    for profile in profiles:
        cid = profile["charId"]
        if cid in model_ids:
            continue
        entry = {k: profile[k] for k in ("charId", "slug", "nameEn", "nameZh", "birthday",
                                         "rarity", "afflatus", "releaseVersion", "releaseSortKey",
                                         "thumb", "profileOnly", "profileImage")}
        if profile.get("profileModel"):
            entry["profileModel"] = profile["profileModel"]
        entries.append({**entry, "skinCount": 0, "skinNames": [], "hasLive2D": bool(profile.get("profileModel")),
                        "hasStandingSpine": False, "hasChibiSpine": False, "hasCodex": False,
                        "hasSkills": bool(profile["battleProfile"]), "bestGrade": None,
                        "detailUrl": f"registry/v1/characters/{cid}.json"})
        path = registry_dir / "characters" / f"{cid}.json"
        payload = {"schemaVersion": 2, "generatedAt": index["generatedAt"], "character": profile}
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index["characters"] = entries
    index["stats"]["characters"] = len(entries)
    index["stats"]["storyLive2dModels"] = sum(bool(c.get("profileModel")) for c in entries)


def refresh(registry_dir=DOCS_REGISTRY_DIR):
    path = registry_dir / "index.json"
    catalog = load(path)
    profiles = read_profiles()
    if not profiles:
        raise ValueError("No v4.2 character records found")
    catalog["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    append_profiles(catalog, profiles, registry_dir)
    path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("Catalog profiles:", sum(1 for c in catalog["characters"] if c.get("profileOnly")))


if __name__ == "__main__":
    refresh()
