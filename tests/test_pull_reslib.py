"""The phone side is simulated. No connected device is required to run these tests."""
from hashlib import md5
import json
from pathlib import Path
import pytest

from tools import pull_reslib as phone
from tools.compare_reslib import compare, VERSION


REMOTE = "/sdcard/Android/data/com.bluepoch.m.reverse1999/files/reslib"


@pytest.mark.parametrize("path", ["/sdcard/Download", REMOTE + "/..", REMOTE + ";echo", "/data/data/game/reslib"])
def test_shared_game_root_only(path):
    with pytest.raises(ValueError):
        phone.validate_root(path)


def test_import_changed_banks_without_modifying_base(tmp_path, monkeypatch):
    old = tmp_path / "old"
    out = tmp_path / "staging"
    unchanged = "bundles/a.dat"
    added = "audios/Android/en/welcome.bnk"
    changed = "audios/Android/en/shop.bnk"
    missing = "videos/not_cached.mp4"
    extra = "configs/resinfo.dat"
    (old / unchanged).parent.mkdir(parents=True)
    (old / unchanged).write_bytes(b"000")
    (old / changed).parent.mkdir(parents=True)
    (old / changed).write_bytes(b"111")
    (old / "localhash").write_text(json.dumps({unchanged: md5(b"000").hexdigest(),
                                               changed: md5(b"111").hexdigest()}))
    copies = []
    files = {added: b"222", changed: b"333", unchanged: b"000", extra: b"444"}
    hashes = {key: md5(payload).hexdigest() for key, payload in files.items() if key != extra}
    hashes[missing] = "f" * 32

    def fake_adb(method, *args):
        if method == "shell":
            if args[0].startswith("cd "):
                return "".join(f"{len(v)} {k}\n" for k, v in files.items())
            if args[0].startswith("md5sum "):
                return md5(files[extra]).hexdigest() + "  " + extra
            assert args[0].startswith("if [ -f ")
            return "yes\n"
        assert method == "pull"
        for source in args[:-1]:
            name = source.removeprefix(REMOTE + "/")
            dest = Path(args[-1])
            if name == VERSION:
                dest.write_bytes(b"123.4")
            elif name == "localhash":
                dest.write_text(json.dumps(hashes))
            else:
                copies.append(name)
                (dest / Path(name).name).write_bytes(files[name])
        return ""

    monkeypatch.setattr(phone, "adb", fake_adb)
    snapshot, listing = phone.inventory(REMOTE, out)
    report = compare(old, snapshot, listing)
    assert report["new_version"] == "123.4"
    assert sorted(report["plan"]) == [changed, added, extra]
    phone.pull(REMOTE, out, report)
    phone.pull(REMOTE, out, report)
    assert sorted(copies) == [changed, added, extra]
    assert (snapshot / changed).read_bytes() == b"333"
    assert (old / changed).read_bytes() == b"111"
    assert not (snapshot / missing).exists()
    assert not (snapshot / unchanged).exists()


def test_invalid_transfer_is_not_installed(tmp_path, monkeypatch):
    def faulty(method, name, dest):
        assert method == "pull"
        (Path(dest) / "bad.bnk").write_bytes(b"123")

    monkeypatch.setattr(phone, "adb", faulty)
    name = "audios/Android/en/bad.bnk"
    report = {"plan": [name], "changes": {name: {"new_hash": "0"*32, "new_size": 3}}}
    with pytest.raises(ValueError, match="MD5"):
        phone.pull(REMOTE, tmp_path, report)
    assert not (tmp_path / "reslib" / name).exists()
    assert not (tmp_path / "verified.json").exists()
