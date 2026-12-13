"""Read a USB-connected game's public reslib into an isolated PC directory.

Only game data under Android/data/<game>/files/.../reslib is read. The default
mode fetches the manifest and inventories actual files. --pull downloads the
delta after that comparison. No device writes, installation or account access.
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
from tempfile import TemporaryDirectory

if __package__:
    from .compare_reslib import ROOT, FOLDERS, VERSION, compare, read_listing
else:
    from compare_reslib import ROOT, FOLDERS, VERSION, compare, read_listing

# Omit settings, account data, logs and transient files.
FORMATS = {"audios": {".bnk", ".wem"}, "bundles": {".dat"}, "configs": {".dat", ".json"},
           "videos": {".mp4", ".webm", ".usm"}, "luabytes": {".dat"},
           "notice": {".jpg", ".webp", ".png"}}


def validate_root(value):
    path = PurePosixPath(value)
    if (not re.fullmatch(r"/(?:sdcard|storage/emulated/0)/Android/data/[A-Za-z0-9_.]+/files/"
                         r"(?:reslib|ResLib)(?:/Android)?", value)
            or ".." in path.parts or path.as_posix() != value):
        raise ValueError("Expected the game's shared Android/data/<package>/files/.../reslib")
    return value


def allowed(name):
    path = PurePosixPath(name)
    return bool(re.fullmatch(r"[A-Za-z0-9._/-]+", name) and path.parts and
                path.as_posix() == name and ".." not in path.parts and
                path.suffix.lower() in FORMATS.get(path.parts[0], set()))


def adb(*args):
    cmd = ["adb", "-d", *args]
    result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        message = (result.stderr or result.stdout).decode("utf-8", "replace").strip()
        raise RuntimeError(f"ADB {args[0]} failed: {message[-450:]}")
    return result.stdout.decode("utf-8", "replace")


def inventory(remote, dest):
    remote = validate_root(remote)
    snapshot = dest / "reslib"
    snapshot.mkdir(exist_ok=True, parents=True)
    listing = dest / "device-files.txt"
    # Each file listed is a regular file, not an entry merely named in localhash.
    folders = " ".join(sorted(FOLDERS))
    result = adb("shell", "cd " + remote + " || exit 1; "
                 "for dir in " + folders + "; do if [ -d \"$dir\" ]; then "
                 "find \"$dir\" -type f -exec stat -c '%s %n' {} + || exit 1; fi; done")
    if not result.strip() or any(not re.fullmatch(r"[0-9]+ .+", r) for r in result.splitlines()):
        raise ValueError("Incomplete device inventory. Check the reslib path and phone access.")
    items = [line for line in result.splitlines() if allowed(line.split(" ", 1)[1])]
    ignored = len(result.splitlines()) - len(items)
    if ignored:
        print("Ignored", ignored, "files outside known game resource formats")
    listing.write_text("\n".join(items)+"\n", encoding="utf-8", newline="\n")
    if not read_listing(listing):
        raise ValueError("No game files listed")
    with TemporaryDirectory(dir=dest) as staging:
        for name in ("localhash", VERSION):
            if name == VERSION and adb("shell", f"if [ -f {remote}/{name} ]; then echo yes; fi").strip() != "yes":
                if (snapshot/name).exists():
                    raise ValueError("No version marker on device. Use a new destination.")
                continue
            path = Path(staging) / name
            adb("pull", f"{remote}/{name}", str(path))
            if name == "localhash":
                json.loads(path.read_text("utf-8-sig"))
            else:
                if not re.fullmatch(r"[0-9.]+", path.read_text("utf-8-sig").strip()):
                    raise ValueError("Unexpected version marker")
            if (snapshot / name).exists() and (snapshot / name).read_bytes() != path.read_bytes():
                raise ValueError("Device version changed. Use another destination to retain the existing snapshot.")
            path.replace(snapshot / name)
    return snapshot, listing


def checksum(path):
    with path.open("rb") as fp:
        return hashlib.file_digest(fp, "md5").hexdigest()


def verify(path, meta):
    if not path.is_file() or path.stat().st_size != meta["new_size"]:
        raise ValueError(f"Missing or incomplete file: {path.name}")
    digest = checksum(path)
    if meta["new_hash"] and meta["new_hash"] != digest:
        raise ValueError(f"Device manifest MD5 mismatch: {path.name}")
    return digest


def pull(remote, dest, report):
    remote = validate_root(remote)
    snapshot = dest / "reslib"
    batches = defaultdict(list)
    for name in report["plan"]:
        if not allowed(name):
            raise ValueError(f"Unexpected resource type: {name}")
        target = snapshot / name
        if not target.resolve().is_relative_to(snapshot.resolve()):
            raise ValueError(name)
        batches[target.parent].append(name)
    results = {}
    with TemporaryDirectory(dir=dest) as staging:
        for folder, paths in batches.items():
            folder.mkdir(parents=True, exist_ok=True)
            # Bound the Windows command line even with long paths.
            for pos in range(0, len(paths), 32):
                batch = paths[pos:pos+32]
                todo = [name for name in batch if not (snapshot / name).exists()]
                if todo:
                    adb("pull", *(remote+"/"+name for name in todo), staging)
                for name in batch:
                    target = snapshot / name
                    meta = report["changes"][name]
                    candidate = Path(staging) / target.name if name in todo else target
                    digest = verify(candidate, meta)
                    if not meta["new_hash"]:
                        device_hash = adb("shell", f"md5sum {remote}/{name}").split()[0]
                        if digest != device_hash:
                            raise ValueError(f"Device checksum mismatch: {name}")
                    if candidate != target:
                        candidate.replace(target)
                    results[name] = digest
                print(f"Verified {len(results)}/{len(report['plan'])}", flush=True)
    (dest / "verified.json").write_text(json.dumps(results, indent=2)+"\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("remote", type=validate_root)
    parser.add_argument("--out", type=Path, required=True, help="New or resumable directory inside .tmp")
    parser.add_argument("--pull", action="store_true")
    args = parser.parse_args()
    dest = args.out.resolve()
    work = (ROOT / ".tmp").resolve()
    if dest == work or not dest.is_relative_to(work):
        parser.error("Choose a dedicated subdirectory in .tmp")
    snapshot, listing = inventory(args.remote, dest)
    report = compare(ROOT/"assets", snapshot, listing)
    (dest/"comparison.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print("Versions", report["old_version"], "->", report["new_version"])
    for key, counts in report["groups"].items():
        print(key, counts)
    print("Delta", len(report["plan"]), "files", flush=True)
    if args.pull:
        pull(args.remote, dest, report)


if __name__ == "__main__":
    main()
