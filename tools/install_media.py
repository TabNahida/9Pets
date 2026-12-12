"""Install the pinned Release media into a local Web checkout, using the standard library."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import argparse
import hashlib
import json
import shutil
import time
import zipfile


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "release-assets/assets-media-v2"
URL = "https://github.com/TabNahida/9Pets/releases/download/assets-media-v2/"
INDEX = ROOT / "docs/registry/v1/media/packs.json"


def verify(path, expected):
    if not path.is_file() or path.stat().st_size != expected["size"]:
        return False
    h = hashlib.sha256()
    with path.open("rb") as fp:
        for chunk in iter(lambda: fp.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest() == expected["sha256"]


def obtain(name, expected, offline):
    path = CACHE / name
    if verify(path, expected):
        return path
    if offline:
        raise ValueError(f"Missing or invalid ZIP: {path}")
    tmp = path.with_suffix(".part")
    for attempt in range(3):
        try:
            with urlopen(URL + name, timeout=120) as response, tmp.open("wb") as fp:
                shutil.copyfileobj(response, fp, length=1024 * 1024)
            if not verify(tmp, expected):
                raise ValueError(f"Checksum mismatch: {name}")
            tmp.replace(path)
            return path
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def install(archive, dest):
    with zipfile.ZipFile(archive) as pack:
        for entry in pack.infolist():
            name = entry.filename
            if not name.startswith("reslib/") or "\\" in name or ":" in name or ".." in name:
                raise ValueError(name)
            if name.startswith("reslib/site/fonts/"):
                name = "assets/fonts/" + name.split("/")[-1]
            target = (dest / name).resolve()
            if not target.is_relative_to(dest.resolve()):
                raise ValueError(name)
            target.parent.mkdir(exist_ok=True, parents=True)
            with pack.open(entry) as src, target.open("wb") as fp:
                shutil.copyfileobj(src, fp)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Only use already downloaded ZIPs")
    parser.add_argument("--verify-only", action="store_true", help="Check the local cached files without writing")
    parser.add_argument("--groups", nargs="+", help="Only install these groups, e.g. core battle cast effects video")
    options = parser.parse_args()
    entries = json.loads(INDEX.read_text(encoding="utf8"))
    def group_name(name):
        return name.removeprefix("9pets-").rsplit("-", 1)[0]
    groups = {group_name(n) for n in entries}
    if options.groups and set(options.groups) - groups:
        parser.error("Groups: " + ", ".join(sorted(groups)))
    CACHE.mkdir(parents=True, exist_ok=True)
    def process(name):
        if options.groups and group_name(name) not in options.groups:
            return
        path = obtain(name, entries[name], options.offline or options.verify_only)
        if not options.verify_only:
            install(path, ROOT / "docs")
        print("OK", name, flush=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(process, entries))
    if not options.verify_only and options.groups:
        target = ROOT / "docs/reslib"
        index = target / "events.json"
        if index.exists():
            audio = target / "audio"
            data = json.loads(index.read_text(encoding="utf8"))
            data["hosted"] = [f.relative_to(audio).as_posix() for f in audio.rglob("*") if f.is_file()]
            index.write_text(json.dumps(data, separators=(",", ":")), encoding="utf8")


if __name__ == "__main__":
    main()