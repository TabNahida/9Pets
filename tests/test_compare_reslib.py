from hashlib import md5
import json

import pytest

from tools.compare_reslib import VERSION, compare, main, read_listing


def write(root, name, payload):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return path


def manifest(root, files):
    return write(root, "localhash", json.dumps(files).encode("utf-8-sig"))


def test_only_inventory_proves_presence(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    bank, stream = "audios/Android/en/shop.bnk", "audios/Android/Media/en/1.wem"
    manifest(old, {bank: "a" * 32, stream: "b" * 32})
    source = manifest(new, {bank: "a" * 32, stream: "", "videos/en/a.mp4": "c" * 32})
    write(old, VERSION, b"1.0")
    write(new, VERSION, b"2.0")
    report = compare(old, source)
    assert not report["physical_listing"] and not report["plan"]
    assert report["changes"][bank]["status"] == "availability_unknown"

    listing = write(tmp_path, "list.txt",
                    f"500 ./reslib/{bank}\n25\t/sdcard/Android/data/game/files/reslib/{stream}\n".encode())
    report = compare(old, new, listing)
    assert report["new_version"] == "2.0" and report["old_version"] == "1.0"
    assert sorted(report["plan"]) == sorted([bank, stream])
    assert report["groups"]["audio.en.wem"]["plan_bytes"] == 25
    assert report["groups"]["audio.en.bnk"]["new"] == 1
    assert report["changes"]["videos/en/a.mp4"]["status"] == "manifest_only"


def test_status_and_transfer_plan(tmp_path, monkeypatch):
    old, new = tmp_path / "old", tmp_path / "new"
    a, b, c, d = "bundles/a.dat", "configs/b.dat", "audios/Android/zh/c.bnk", "videos/d.mp4"
    manifest(old, {a: "a" * 32, c: "b" * 32, d: "c" * 32})
    manifest(new, {a: "f" * 32, c: "b" * 32, d: "c" * 32})
    for name in (a, b, c, d, "luabytes/out"):
        write(old, name, b"123")
    listing = write(tmp_path, "list.txt", f"3 {a}\n{b}\n3 {c}\n4 {d}\n".encode())
    plan, detail = tmp_path / "plan", tmp_path / "detail"
    monkeypatch.setattr("sys.argv", ["compare_reslib", str(new), "--base", str(old),
                                     "--listing", str(listing), "--plan", str(plan), "--json", str(detail)])
    main()
    assert plan.read_bytes() == f"{a}\n{b}\n{d}\n".encode()
    report = json.loads(detail.read_text(encoding="utf8"))
    assert report["changes"][b]["status"] == "unverified"
    assert report["changes"][a]["status"] == report["changes"][d]["status"] == "changed"
    assert report["groups"]["audio.zh.bnk"]["same"] == 1
    assert report["changes"]["luabytes/out"]["status"] == "local_only"


def test_snapshot_verification_detects_stale_hash(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    name = "bundles/a.dat"
    for root, payload in [(old, b"hello"), (new, b"world")]:
        write(root, name, payload)
        manifest(root, {name: md5(b"hello").hexdigest()})
    assert compare(old, new)["plan"] == []
    verified = compare(old, new, verify=True)
    assert verified["plan"] == [name]
    assert verified["groups"]["bundles"]["new_mismatch"] == 1
    assert verified["changes"][name]["new_verified_hash"] == md5(b"world").hexdigest()
    listed = write(tmp_path, "device.md5", f"{md5(b'world').hexdigest()}  ./{name}\n".encode())
    assert compare(old, new, listed)["plan"] == [name]


def test_direct_comparison_of_unlisted_local_files(tmp_path):
    old, new = tmp_path / "old", tmp_path / "new"
    path = "configs/resinfo.dat"
    write(old, path, b"abc")
    write(new, path, b"abc")
    assert compare(old, new)["plan"] == []
    write(new, path, b"def")
    assert compare(old, new)["plan"] == [path]


@pytest.mark.parametrize("path", ["bundles/../../bad", "/sdcard/other/a", "audios/../x", "C:/outside/bundles/x"])
def test_listing_rejects_traversal(path, tmp_path):
    with pytest.raises(ValueError):
        read_listing(write(tmp_path, "paths.txt", path.encode()))
