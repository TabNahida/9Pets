"""Checks for the local Wwise-to-recording join, independent of game files."""
from pathlib import Path
import struct

import pytest

from tools.build_sound_events import bank_events, fnv1, read_hirc


def u(value):
    return struct.pack("<I", value)


def node(kind, short_id, data):
    return bytes([kind]) + u(4 + len(data)) + u(short_id) + data


def bank(*nodes, version=150):
    payload = u(len(nodes)) + b"".join(nodes)
    return b"BKHD" + u(4) + u(version) + b"HIRC" + u(len(payload)) + payload


def sample(short_id, media, language=False, parent=0):
    return node(2, short_id, b"\x01\x00\x04\x00\x00" + u(media) + u(32) + bytes([language])
                + bytes(8) + u(parent))


def play(short_id, target):
    return node(3, short_id, b"\x03\x04" + u(target) + bytes(12))


def test_event_name_and_bank_safety():
    assert fnv1("play_hero3066_mainvoc_1") == 1220099759
    assert fnv1("Play_Hero3066_SkillMax") == 3315863413
    with pytest.raises(ValueError, match="Unsupported"):
        list(read_hirc(bank(version=99)))
    with pytest.raises(ValueError, match="length"):
        list(read_hirc(bank(play(3, 9))[:-1]))


def test_mixed_effect_voice_and_secondary_layer():
    objects = dict(read_hirc(bank(
        sample(1, 400), sample(2, 500, True, 7), sample(3, 600, True, 7), sample(4, 700),
        node(5, 7, bytes(16)), play(11, 1), play(12, 7), play(13, 4),
        node(3, 14, b"\x04\x12" + u(1) + bytes(12)),  # Non-play action.
        node(4, 20, b"\x04" + u(11) + u(12) + u(13) + u(14)),
    )))
    clips = {400: "sfx.ogg", 500: "voice1.ogg", 600: "voice2.ogg", 700: "echo.wav"}
    actual = bank_events(Path("zh/test.bnk"), objects, clips, {}, {20: {42}, 71: {50}})
    assert actual == {42: {"common": "sfx.ogg", "zh": ["voice1.ogg", "voice2.ogg"],
                           "layers": {"common": ["echo.wav"]}}}


def test_external_media_uses_matching_language_only():
    objects = dict(read_hirc(bank(
        sample(1, 123, True), play(2, 1), node(4, 3, b"\x01" + u(2)),
    )))
    streams = {("zh", 123): "zh/line.ogg", ("en", 123): "en/line.ogg"}
    assert bank_events(Path("zh/a.bnk"), objects, {}, streams, {3: {24}}) == {24: {"zh": "zh/line.ogg"}}
    assert not bank_events(Path("jp/a.bnk"), objects, {}, streams, {3: {24}})


def test_single_music_source_follows_track_segment_and_playlist():
    track = b"\0" + u(1) + b"\x01\x00\x04\x00\x02" + u(654) + bytes(5)
    track += u(1) + bytes(44) + u(1) + u(0) + bytes(8) + u(20)
    objects = dict(read_hirc(bank(
        node(11, 10, track), node(10, 20, bytes(9) + u(30)), node(13, 30, bytes(15)),
        play(40, 30), node(4, 50, b"\x01" + u(40)),
    )))
    got = bank_events(Path("music.bnk"), objects, {}, {("common", 654): "stream.ogg"}, {50: {2}})
    assert got == {2: {"common": "stream.ogg"}}
