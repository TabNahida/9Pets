"""Package 37's second sky layer from the local scenery bake."""
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]


def package():
    cache = ROOT / ".tmp/effects-build/scenery"
    sets = json.loads((cache / "sets.json").read_text("utf-8"))
    texture, = {row[2] for row in sets["v3a7_37/37_unique_01"] if row[3].endswith("37_obj_b")}
    pixels = (cache / f"{texture}.png").read_bytes()
    rel = "reslib/scenery/37-prism-sky.png"
    (ROOT / "dist" / rel).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / "dist" / rel).write_bytes(pixels)
    path = ROOT / ".tmp/quad/web/web-scenery-02.zip"
    path.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(path, "w") as archive:
        archive.writestr(ZipInfo(rel), pixels)
    with ZipFile(path) as archive:
        assert archive.testzip() is None
    print(json.dumps({path.name: dict(bytes=len(pixels), entries=1,
                                     sha256=sha256(path.read_bytes()).hexdigest())}))


if __name__ == "__main__":
    package()
