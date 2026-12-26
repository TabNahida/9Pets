"""Public UI recognition, mocked device I/O, and browser import validation."""
from pathlib import Path
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_browser_roster_parser():
    subprocess.run(["node", "--input-type=module", "-e", """
        import assert from 'node:assert/strict';
        import {parseAccountRoster} from './docs/js/account-roster.js';
        const chars = [{id:'3066',nameZh:'37',nameEn:'37',stats:{insight:3}},
                       {id:'3028',nameZh:'APPLe',nameEn:'APPLe',stats:{insight:2}}];
        const parse = data => parseAccountRoster(data, chars, [{id:13}]);
        const rows = [{id:3066,level:'60',insight:3,portray:5,psychubeId:13,resonance:10,
                      euphoriaLevel:4,ignored:'extra'}, {name:'apple',level:1,insight:0,portray:0}];
        const slots = [{charId:'3066',level:60,insight:3,portray:5,psychubeId:13,resonance:10,
                        euphoriaLevel:4}, {charId:'3028',level:1,insight:0,portray:0}];
        assert.deepEqual(parse({characters:rows}), slots);
        assert.deepEqual(parse({slots}), slots);
        assert.deepEqual(parse([{name:37}]), [{charId:'3066'}]);
        assert.throws(() => parse([rows[0], {name:'37'}]), /duplicate/);
        for (const invalid of [[], [null], {}, [{id:3999}], [{id:3028,insight:3}],
                 [{id:3028,level:31,insight:0}], [{id:3066,level:-1}], [{id:3066,level:true}],
                 [{id:3066,portray:6}], [{id:3066,resonance:16}], [{id:3066,euphoriaLevel:5}],
                 [{id:3066,psychubeId:1}], [{id:3066,psychubeAmp:0}]]) {
            assert.throws(() => parse(invalid));
        }
    """], check=True, cwd=ROOT)


@pytest.fixture
def scan():
    pytest.importorskip("cv2")
    from tools import read_roster
    return read_roster


def test_ocr_rolls_up_repeated_cards_and_stops_swiping(scan, monkeypatch):
    try:
        reader = scan.Reader()
    except ValueError as exc:
        pytest.skip(str(exc))
    # Synthetic layout, with no account screenshots committed to the repository.
    gray = scan.np.full((1200, 2608), 24, dtype="uint8")

    def draw(template, cx, cy):
        h, w = template.shape
        y, x = cy - h//2, cx - w//2
        gray[y:y+h, x:x+w] = template

    for i, x in enumerate((568, 866, 1164, 1461, 1759, 2057)):
        gray[156:740, x-124:x+124] = 85
        draw(reader.names[("TTT", "APPLe", "X", "J", "6", "37")[i]], x, 681)
        draw(reader.levels[10+i*10], x+16, 645)
        if i:
            draw(reader.icons[min(i, 3)], x, 587)
        gray[726:730, x-96:x-96+40*i] = 224
    data = scan.cv.imencode(".png", gray)[1].tobytes()
    calls = []
    monkeypatch.setattr(scan.subprocess, "check_output", lambda *a, **kw: data)
    monkeypatch.setattr(scan.subprocess, "run", lambda args, **kw: calls.append(args))
    monkeypatch.setattr(scan.time, "sleep", lambda seconds: None)
    result = scan.read_pages(reader, scan.capture("mock", 6, None), live=True)
    assert [r["name"] for r in result] == ["TTT", "APPLe", "X", "J", "6", "37"]
    assert [r["portray"] for r in result] == list(range(6))
    assert [r["insight"] for r in result] == [0, 1, 2, 3, 3, 3]
    assert [r["level"] for r in result] == [10, 20, 30, 40, 50, 60]
    assert len(calls) == 1 and calls[0][1:4] == ["shell", "input", "swipe"]


def test_unrecognized_screen_does_not_scroll(scan, monkeypatch):
    image = scan.np.zeros((600, 1200), dtype="uint8")
    raw = scan.cv.imencode(".png", image)[1].tobytes()
    monkeypatch.setattr(scan.subprocess, "check_output", lambda *a, **kw: raw)
    monkeypatch.setattr(scan.subprocess, "run", lambda *a, **kw: pytest.fail("unexpected swipe"))
    with pytest.raises(ValueError, match="no recognized cards"):
        scan.read_pages(scan.Reader.__new__(scan.Reader), scan.capture("mock", 2, None), live=True)
