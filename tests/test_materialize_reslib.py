from hashlib import md5
import json

import pytest

from tools.materialize_reslib import VERSION, materialize


def write(root, name, data):
    path = root / name
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes(data)


def example(tmp_path):
    base, imported, out = tmp_path / "old", tmp_path / "import", tmp_path / "current/reslib"
    delta = imported / "reslib"
    write(base, "audios/Android/en/a.bnk", b"base")
    write(base, "videos/absent.mp4", b"old")
    write(base, "bundles/b.dat", b"old")
    write(delta, "bundles/b.dat", b"new")
    write(delta, "configs/resinfo.dat", b"extra")
    write(delta, "notice/unused.jpg", b"ignore")
    write(delta, VERSION, b"123.4")
    write(imported, "device-files.txt", b"4 audios/Android/en/a.bnk\n3 bundles/b.dat\n5 configs/resinfo.dat\n")
    checks = {"bundles/b.dat": md5(b"new").hexdigest(), "configs/resinfo.dat": md5(b"extra").hexdigest()}
    write(imported, "verified.json", json.dumps(checks).encode())
    hashes = {"audios/Android/en/a.bnk": md5(b"base").hexdigest(), "bundles/b.dat": checks["bundles/b.dat"],
              "videos/absent.mp4": md5(b"old").hexdigest()}
    write(delta, "localhash", json.dumps(hashes).encode())
    return base, imported, out


def test_only_physical_files_are_copied_and_outputs_are_independent(tmp_path):
    base, imported, out = example(tmp_path)
    result = materialize(base, imported, out)
    assert result["version"] == "123.4" and result["files"] == 5 and result["delta"] == 2
    assert (out / "bundles/b.dat").read_bytes() == b"new"
    assert (out / "configs/resinfo.dat").read_bytes() == b"extra"
    assert not (out / "videos/absent.mp4").exists() and not (out / "notice/unused.jpg").exists()
    assert not (out / "audios/Android/en/a.bnk").samefile(base / "audios/Android/en/a.bnk")
    assert not (out / "bundles/b.dat").samefile(imported / "reslib/bundles/b.dat")
    assert (out / "localhash").read_bytes() == (imported / "reslib/localhash").read_bytes()
    with pytest.raises(FileExistsError):
        materialize(base, imported, out)


@pytest.mark.parametrize("changed", ["old/audios/Android/en/a.bnk", "import/reslib/bundles/b.dat"])
def test_full_validation_rejects_same_length_corruption_before_publishing(tmp_path, changed):
    base, imported, out = example(tmp_path)
    target = tmp_path / changed
    target.write_bytes(b"x" * target.stat().st_size)
    with pytest.raises(ValueError, match="failed validation"):
        materialize(base, imported, out)
    assert not out.exists()


def test_invalid_input_and_overlapping_destination_are_rejected(tmp_path):
    base, imported, out = example(tmp_path)
    with pytest.raises(ValueError, match="outside both"):
        materialize(base, imported, base / "new")
    write(imported, "device-files.txt", b"3 bundles/../../bad.dat\n")
    with pytest.raises(ValueError):
        materialize(base, imported, out)
    assert not out.exists()
