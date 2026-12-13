"""Character records may precede the model releases. Keep them out of model totals."""

import json
from pathlib import Path

from pipeline.registry.profiles import append_profiles, battle_profile


V1 = Path(__file__).resolve().parents[1] / "docs/registry/v1"


def load(name):
    return json.loads((V1 / name).read_text(encoding="utf-8"))


def test_profile_data():
    index = load("index.json")
    cards = {c["charId"]: c for c in index["characters"]}
    assert len(cards) == len(index["characters"]) == index["stats"]["characters"]
    assert sum(c["skinCount"] for c in cards.values()) == index["stats"]["skins"]
    birthdays = load("media/birthdays.json")["characters"]
    playable = {str(c["id"]) for c in load("combat/characters.json")["characters"]}
    for cid, name in [("3161", "爱丝琳"), ("3162", "诺格青枝"), ("3167", "波泽蒂")]:
        row = cards[cid]
        assert row["releaseVersion"] == "4.2" and row["nameZh"] == name
        assert birthdays[cid]["name"] == name and len(birthdays[cid]["lines"]) >= 3
        if not row.get("profileOnly"):
            profile = load(f"characters/{cid}.json")["character"]
            assert row["hasLive2D"] and not row.get("profileModel")
            assert len(profile["skins"]) == row["skinCount"] >= 2
            for skin in profile["skins"][:2]:
                live = skin["models"]["live2d"]
                assert live["motionsTotal"] and live["expressionsTotal"]
                assert skin["skinId"] in live.get("resourcePath", live.get("localPath", ""))
            continue
        assert cid not in playable
        assert not row["thumb"] and not row["skinCount"] and not row["hasChibiSpine"]
        profile = load(f"characters/{cid}.json")["character"]
        assert profile["profileOnly"] and not profile["skins"]
        data = profile["battleProfile"]
        assert row["hasSkills"] == bool(data)
        if not data:
            assert cid == "3162"
            continue
        assert [len(group) for group in data["skills"]] == [3, 3, 1]
        assert [p["insight"] for p in data["passives"]] == [0, 1, 2, 3]
        assert [p["level"] for p in data["portrays"]] == [1, 2, 3, 4, 5]
        assert len(data["stats"]) == 5
        assert data["stats"][0]["hp"] < data["stats"][-1]["hp"]
        for mark in ("▩", "%s", "<id:", "？？？"):
            assert mark not in str(data)


def test_placeholder_stats_are_not_shown():
    rows = [{"heroId": 3162, "level": lvl, "hp": 1000} for lvl in [1, 30, 70, 120, 180]]
    assert battle_profile({"id": 3162}, {"character_level": rows}) is None


def test_model_supersedes_profile_without_overwriting_model(tmp_path):
    actual = {"charId": "3161", "skinCount": 2}
    profile = {"charId": "3161", "profileOnly": True}
    index = {"characters": [actual, profile], "stats": {"skins": 2}}
    append_profiles(index, [profile], tmp_path)
    assert index == {"characters": [actual], "stats": {"skins": 2, "characters": 1, "storyLive2dModels": 0}}
    assert not list(tmp_path.rglob("*.json"))
