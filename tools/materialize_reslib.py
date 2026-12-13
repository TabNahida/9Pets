"""Build a separate, fully verified reslib from a local base and a pull_reslib import."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

if __package__:
    from .compare_reslib import ROOT, MD5, VERSION, checksum, manifest, read_listing, version
    from .pull_reslib import allowed
else:
    from compare_reslib import ROOT, MD5, VERSION, checksum, manifest, read_listing, version
    from pull_reslib import allowed


def plan(base, imported):
    snapshot = imported / "reslib"
    listing = imported / "device-files.txt"
    entries = read_listing(listing)
    keys = {k.casefold() for k in entries}
    if not entries or len(keys) != len(listing.read_text("utf-8-sig").splitlines()):
        raise ValueError("Empty, duplicate or unsupported names in device inventory")
    declared = manifest(snapshot)
    pulled = json.loads((imported / "verified.json").read_text(encoding="utf-8-sig"))
    if not declared or not isinstance(pulled, dict) or pulled.keys() - entries.keys():
        raise ValueError("Inconsistent delta metadata")
    jobs = []
    for name, (size, _) in entries.items():
        if not allowed(name) or size is None:
            raise ValueError(f"Unexpected resource or missing size: {name}")
        source = snapshot if name in pulled else base
        expected = pulled.get(name) if name in pulled else declared.get(name)
        if not expected or not MD5.fullmatch(expected) or declared.get(name) not in (None, "", expected):
            raise ValueError(f"Missing or inconsistent digest: {name}")
        path = source / name
        if (not path.is_file() or path.stat().st_size != size or
                not path.resolve().is_relative_to(source)):
            raise ValueError(f"Missing or incomplete resource: {name}")
        jobs.append((path, name, size, expected))
    for name in ("localhash", VERSION):
        path = snapshot / name
        if name == VERSION and not path.exists():
            continue
        if not path.resolve().is_relative_to(snapshot):
            raise ValueError(name)
        jobs.append((path, name, path.stat().st_size, checksum(path)))
    return jobs, len(pulled)


def materialize(base, imported, out, workers=4):
    base, imported = base.resolve(), imported.resolve()
    if out.exists() or out.is_symlink():
        raise FileExistsError(out)
    out = out.resolve()
    if out.is_relative_to(imported) or out.is_relative_to(base):
        raise ValueError("Choose a destination outside both sources")
    jobs, delta = plan(base, imported)
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp) / "reslib"
        stage.mkdir()

        def copy(job):
            src, name, size, expected = job
            target = stage / name
            target.parent.mkdir(exist_ok=True, parents=True)
            with src.open("rb") as source, target.open("xb") as dest:
                shutil.copyfileobj(source, dest, length=1024 * 1024)
            if target.stat().st_size != size or checksum(target) != expected:
                raise ValueError(f"Copied file failed validation: {name}")
            return size

        total = 0
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for i, size in enumerate(pool.map(copy, jobs), 1):
                total += size
                if i % 1000 == 0:
                    print(f"Verified {i}/{len(jobs)}", flush=True)
        if out.exists() or out.is_symlink():
            raise FileExistsError(out)
        stage.rename(out)
    return {"version": version(out), "files": len(jobs), "bytes": total, "delta": delta}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("imported", type=Path, help="Directory containing device-files.txt, verified.json and reslib")
    cli.add_argument("--base", type=Path, default=ROOT / "assets")
    cli.add_argument("--out", type=Path, required=True, help="New reslib directory, must not exist")
    cli.add_argument("--workers", type=int, default=4)
    options = cli.parse_args()
    print(json.dumps(materialize(options.base, options.imported, options.out, options.workers)))


if __name__ == "__main__":
    main()
