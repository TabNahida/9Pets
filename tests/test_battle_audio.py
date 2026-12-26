import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_STORED, ZipFile

import pytest

from tools import package_battle_audio, prepare_pages


def test_battle_zip_and_deployed_availability(tmp_path, monkeypatch):
    media = tmp_path / "reslib"
    sound = media / "audio" / "skill" / "a.ogg"
    sound.parent.mkdir(parents=True)
    sound.write_bytes(b"OggS" + bytes(30))
    events = {"hosted": ["skill/b.ogg"], "events": {
        "45": {"common": ["skill/a.ogg", "skill/b.ogg"], "en": "en/hero.ogg"},
    }}
    original = tmp_path / "web-dialogue-07.zip"
    with ZipFile(original, "w") as archive:
        archive.writestr("reslib/events.json", json.dumps(events))
        for name in ("story/index", "effects/3066", "video/cues", "scenery/index",
                     "story-video/index", "bonus/index"):
            archive.writestr("reslib/" + name + ".json", "{}")
    supplement = tmp_path / "web-voices-battle-01.zip"
    monkeypatch.setattr(package_battle_audio, "EFFECTS", (45,))
    manifest = package_battle_audio.package(media, original, supplement)
    with ZipFile(supplement) as archive:
        assert archive.namelist() == ["reslib/audio/skill/a.ogg"]
        assert archive.infolist()[0].compress_type == ZIP_STORED
        assert archive.read(archive.namelist()[0]) == sound.read_bytes()
    manifest[original.name] = {"sha256": hashlib.sha256(original.read_bytes()).hexdigest()}
    site = tmp_path / "site"
    prepare_pages.extract(tmp_path, site, manifest)
    dest = site / "reslib" / "events.json"
    patched = json.loads(dest.read_bytes())
    assert patched["hosted"] == ["skill/a.ogg", "skill/b.ogg"]
    assert patched["events"] == events["events"]
    assert prepare_pages.include_battle_sounds(dest, set()) == 0
    with pytest.raises(ValueError, match="Unmapped battle sound"):
        prepare_pages.include_battle_sounds(dest, {"en/hero.ogg"})
    assert json.loads(dest.read_bytes()) == patched


def test_voice_effect_separation_and_language():
    script = r"""
import assert from "node:assert/strict";
import {battleCues} from "./docs/js/battle-audio.js";
globalThis.window = new EventTarget();
const {audioHub:hub} = await import("./docs/js/audio-hub.js");
hub.settings.lang = "en";
hub.hosted = new Set(["v.ogg","z.ogg","a.ogg","b.ogg","call.ogg"]);
hub.events = {
  4303931:{common:"a.ogg"}, 1303929:{en:"v.ogg",zh:"z.ogg"},
  431360312:{common:"call.ogg"}, 431360311:{common:"a.ogg"},
  430790523:{en:"v.ogg"}, 430790521:{common:"a.ogg"}, 430790522:{common:"b.ogg"},
  431580131:{common:"a.ogg"}, 431580132:{en:"v.ogg",zh:"z.ogg"}, 431580133:{common:"b.ogg"},
};
const event = {};
function plan(ids,lang) {
  return battleCues({sounds:new Map([[0,new Set(ids)]])},event,hub,lang)[0];
}
assert.equal(plan(["4303931"]).voice,"1303929");
assert.equal(plan(["4303931"],"ja").voice,undefined);
assert.deepEqual(plan(["431360311","431360312"]),
  {time:0, effects:["431360311"], voice:"431360312"});
assert.equal(hub.getClip({audio:"431360312"},"en","en").path,"call.ogg");
const chosen = plan(["430790523"]);
assert.equal(chosen.voice,"430790523");
assert.equal(chosen.effects.length,1);
assert.deepEqual(plan(["430790523"]),chosen);
const late = battleCues({sounds:new Map([[0,["431580131"]],[2.4,["431580132","431580133"]]])},event,hub);
assert.deepEqual(late.map(x=>x.voice),[undefined,"431580132"]);
assert.deepEqual(late.map(x=>x.effects),[["431580131"],["431580133"]]);
hub.hosted.delete("v.ogg");
assert.equal(plan(["4303931"]).voice,undefined);
assert.equal(plan(["4303931"],"zh").voice,"1303929");
"""
    subprocess.run(["node", "--input-type=module"], input=script, encoding="utf-8",
                   cwd=Path(__file__).resolve().parents[1], timeout=20, check=True)
