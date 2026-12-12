"""Cross-check the static voice and story catalogs against the shipped site."""

import json
from pathlib import Path


DOCS = Path(__file__).resolve().parents[1] / "docs"
V1 = DOCS / "registry" / "v1"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_voice_index():
    data = load(V1 / "media" / "voices.json")
    assert data["version"] == 1
    assert data["fields"] == ["audio", "type", "skins", "different", "mouth"]
    ids = set()
    for hero, rows in data["characters"].items():
        assert int(hero) > 0 and rows
        for audio, event, skins, different, mouth in rows:
            assert audio > 0 and audio not in ids
            ids.add(audio)
            assert 1 <= event <= 27
            assert all(isinstance(s, int) and s > 0 for s in skins)
            assert different in (0, 1) and mouth in (0, 1, 2)
    catalog = {c["charId"] for c in load(V1 / "index.json")["characters"]}
    assert len(ids) >= 7966
    assert len(catalog.intersection(data["characters"])) >= 140


def test_chapter_links_and_identifiers():
    data = load(V1 / "media" / "stories.json")
    assert data["version"] == 1
    chapters = data["chapters"]
    catalog = {int(c["charId"]): c["nameZh"] for c in load(V1 / "index.json")["characters"]}
    assert len({c["id"] for c in chapters}) == len(chapters) >= 56
    ids = set()
    for chapter in chapters:
        assert chapter["title"] and chapter["entries"]
        assert chapter["kind"] in {"main", "episode", "plot", "cg"}
        if chapter.get("heroId"):
            assert chapter["hero"] == catalog[chapter["heroId"]]
        for row in chapter["entries"]:
            assert row["name"] and row["id"] > 0 and row["id"] not in ids
            ids.add(row["id"])
            assert all(i > 0 for i in row["storyIds"])
    assert len(ids) >= 630


def test_media_example_uses_real_links():
    story = load(DOCS / "media-example.json")
    voices = load(V1 / "media" / "voices.json")["characters"]
    chapter = next(c for c in load(V1 / "media" / "stories.json")["chapters"] if c.get("heroId") == 3066)
    entry = story["stories"][0]
    assert entry["entry"] in {row["id"] for row in chapter["entries"]}
    line = entry["lines"][0]
    assert line["heroId"] == chapter["heroId"]
    assert line["audio"] == story["clips"][0]["audio"]
    assert any(row[0] == line["audio"] and line["skinId"] in row[2] for row in voices["3066"])


def test_birthday_and_chapter_text():
    people = load(V1 / "media" / "birthdays.json")["characters"]
    catalog = {row["charId"] for row in load(V1 / "index.json")["characters"]}
    assert set(people) <= catalog
    assert len(people) >= 140
    passages = 0
    for hero, item in people.items():
        assert item["name"] and item["birthday"] and item["lines"]
        for line in item["lines"]:
            assert line.strip() and not line.startswith("language_")
            passages += 1
    assert passages >= 625
    chapters = load(V1 / "media" / "stories.json")["chapters"]
    notes = load(V1 / "media" / "reading-notes.json")
    assert set(notes) == {str(row["id"]) for row in chapters if row["kind"] == "main"}
    assert all(note["text"] and note["url"].startswith("https://") for note in notes.values())


def test_site_uses_recorded_voices_only():
    for folder in ("radio", "callouts", "narration"):
        assert not list((DOCS / "assets" / folder).glob("*.mp3"))
    audio = (DOCS / "js/audio-hub.js").read_text(encoding="utf-8")
    assert "speechSynthesis" not in audio and "recordedNarration" not in audio
