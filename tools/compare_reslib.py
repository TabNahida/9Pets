"""Read-only comparison of a reslib snapshot with the project's installed assets.

Pass a directory or its localhash file. With --listing, use the actual file names
from that device instead of treating a partial local copy as a full snapshot.
Listing formats: one path per line, optionally prefixed with a decimal byte count
or an MD5 checksum. A manifest alone can never establish file availability.
"""
from collections import Counter, defaultdict
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re


ROOT = Path(__file__).resolve().parents[1]
FOLDERS = {"audios", "bundles", "configs", "luabytes", "videos", "notice"}
VERSION = "2585de5ae8274f5d0061316a8569a344"
MD5 = re.compile(r"[a-fA-F0-9]{32}")


def relative(raw):
    name = raw.replace("\\", "/")
    if name.startswith("/"):
        if "/reslib/" not in name:
            raise ValueError(f"Path outside reslib: {raw!r}")
        name = name.rsplit("/reslib/", 1)[1]
    name = name.removeprefix("./").removeprefix("reslib/")
    p = PurePosixPath(name)
    if not p.parts or ".." in p.parts or p.as_posix() != name or ":" in name or any(ord(c) < 32 for c in name):
        raise ValueError(f"Invalid reslib path: {raw!r}")
    if p.parts[0] in FOLDERS and len(p.parts) > 1:
        return name
    return None


def group(name):
    folder, *parents, file = name.split("/")
    if folder != "audios":
        return folder
    lang = next((x for x in parents if x in {"zh", "en", "jp", "kr"}), "common")
    return f"audio.{lang}.{file.rsplit('.', 1)[-1].lower()}"


def manifest(root):
    index = root / "localhash"
    if not index.is_file():
        return {}
    result = {}
    for raw, digest in json.loads(index.read_text("utf-8-sig")).items():
        key = relative(raw)
        if not key:
            continue
        if digest != "" and not MD5.fullmatch(digest):
            raise ValueError(f"Invalid MD5 in {index}: {key}")
        result[key] = digest.lower()
    return result


def read_listing(listing):
    files = {}
    for line in listing.read_text("utf-8-sig").splitlines():
        if not line.strip():
            continue
        head = re.match(r"^\s*([a-fA-F0-9]{32}|[0-9]+)\s+\*?(.*)$", line)
        key = relative(head[2] if head else line)
        if key:
            prefix = head[1] if head else ""
            digest = prefix.lower() if MD5.fullmatch(prefix) else None
            files[key] = (int(prefix) if prefix and not digest else None, digest)
    return files


def checksum(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "md5").hexdigest()


def scan(root, verify=False):
    if not root.is_dir():
        raise FileNotFoundError(root)
    files = {}
    for folder in FOLDERS:
        for path in (root / folder).rglob("*"):
            if not path.is_file() or path.is_symlink():
                continue
            key = relative(path.relative_to(root).as_posix())
            digest = checksum(path) if verify else None
            files[key] = (path.stat().st_size, digest)
    return files


def version(root):
    file = root / VERSION
    return file.read_text("utf-8-sig").strip() if file.is_file() else None


def compare(base, snapshot, listing=None, verify=False):
    only_manifest = snapshot.is_file()
    if only_manifest and snapshot.name != "localhash":
        raise ValueError("Pass a reslib directory or a localhash file")
    root = snapshot.parent if only_manifest else snapshot
    old, new = manifest(base), manifest(root)
    before = scan(base, verify)
    if listing:
        after = read_listing(listing)
    else:
        after = {} if only_manifest else scan(root, verify)
    physical = listing is not None or bool(after)
    if not new and not after:
        raise ValueError("No reslib files or localhash in snapshot")
    counts = defaultdict(Counter)
    changes, plan = {}, []
    for name in sorted(old.keys() | new.keys() | before.keys() | after.keys()):
        stat = counts[group(name)]
        old_size, old_sum = before.get(name, (None, None))
        new_size, new_sum = after.get(name, (None, None))
        if name in before:
            stat["installed"] += 1
        if name in after:
            stat["available"] += 1
        if name in new:
            stat["declared"] += 1
        if new and old and new.get(name) != old.get(name):
            stat["manifest_changes"] += 1
        old_mismatch = old_sum and old.get(name) and old_sum != old[name]
        new_mismatch = new_sum and new.get(name) and new_sum != new[name]
        if old_mismatch:
            stat["old_mismatch"] += 1
        if new_mismatch:
            stat["new_mismatch"] += 1
        if not physical:
            status = "availability_unknown"
        elif name not in after:
            status = "manifest_only" if name in new else ("local_only" if name in before else "not_installed")
        elif name not in before:
            status = "new"
        elif old_size is not None and new_size is not None and old_size != new_size:
            status = "changed"
        else:
            # Compare on disk when localhash has no digest, e.g. resinfo.dat.
            a, b = old_sum or old.get(name), new_sum or new.get(name)
            if not b and not listing:
                b = checksum(root / name)
            if b and not a:
                a = checksum(base / name)
            status = ("same" if a == b else "changed") if a and b else "unverified"
        stat[status] += 1
        if status in {"new", "changed", "unverified"}:
            plan.append(name)
            if new_size is not None:
                stat["plan_bytes"] += new_size
        if status != "same" or new.get(name) != old.get(name) or old_mismatch or new_mismatch:
            changes[name] = {"status": status, "installed": name in before,
                             "old_hash": old.get(name), "new_hash": new.get(name),
                             "old_size": old_size, "new_size": new_size}
            if old_sum:
                changes[name]["old_verified_hash"] = old_sum
            if new_sum:
                changes[name]["new_verified_hash"] = new_sum
    return {"old_version": version(base), "new_version": version(root),
            "physical_listing": physical, "groups": dict(sorted(counts.items())),
            "changes": changes, "plan": plan}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("snapshot", type=Path, help="A reslib directory or a localhash file")
    cli.add_argument("--base", type=Path, default=ROOT / "assets")
    cli.add_argument("--listing", type=Path, help="Use a device file listing in place of scanning the snapshot")
    cli.add_argument("--verify", action="store_true", help="Hash actual files in locally scanned directories")
    cli.add_argument("--json", type=Path, help="Write the detailed difference report")
    cli.add_argument("--plan", type=Path, help="List available new, changed and unverified files for copying")
    args = cli.parse_args()
    report = compare(args.base, args.snapshot, args.listing, args.verify)
    print(f"Version {report['old_version']} -> {report['new_version']}")
    if not report["physical_listing"]:
        print("Manifest only. Availability unknown. No files selected.")
    for key, counts in report["groups"].items():
        print(key, " ".join(f"{k}={n}" for k, n in sorted(counts.items())))
    print("Selected", len(report["plan"]))
    if args.json:
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.plan:
        args.plan.write_text("".join(name+"\n" for name in report["plan"]), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
