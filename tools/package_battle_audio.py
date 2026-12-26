"""Build the small supplemental battle sound pack from the user's local audio.

Use the published dialogue archive as the baseline. Keep the standalone pack
uncompressed so the same ZIP also works in the browser's offline media picker.
"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile, ZipInfo


# Confirmed fight_audio entries, including 37's QTE, the two versions of
# 6's second spell (skin 307905), and timeline IDs with trailing spaces.
EFFECTS = (
    410000048, 411000023, 430090411, 430090421, 4305631, 430660161,
    430790521, 430790522, 431400133, 431400333, 431420111, 431420131,
    431420151, 431460111, 431460121, 431460151, 431540111, 431540121,
    431540131, 431540141,
)


AISLING = (431610111, 431610121, 431610131)


def package(library, dialogue, output, *, aisling=False):
    with ZipFile(dialogue) as archive:
        data = json.loads(archive.read("reslib/events.json"))
    hosted = set(data["hosted"])
    paths = set()
    for event_id in (AISLING if aisling else EFFECTS):
        group = data["events"][str(event_id)]["common"]
        paths.update(group if isinstance(group, list) else [group])
    files = sorted(paths - hosted)
    if not files:
        raise ValueError("No missing effects")
    output.parent.mkdir(exist_ok=True, parents=True)
    with ZipFile(output, "x", compression=ZIP_STORED) as archive:
        for name in files:
            source = library / "audio" / name
            if not source.resolve().is_relative_to((library / "audio").resolve()) or source.suffix != ".ogg":
                raise ValueError(name)
            audio = source.read_bytes()
            if not audio.startswith(b"OggS"):
                raise ValueError(name)
            archive.writestr(ZipInfo("reslib/audio/" + name), audio)
    with ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise ValueError("Corrupt archive")
        meta = dict(bytes=sum(i.file_size for i in archive.infolist()), entries=len(files),
                    sha256=hashlib.sha256(output.read_bytes()).hexdigest())
    return {output.name: meta}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=Path("dist/reslib"))
    parser.add_argument("--dialogue", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--aisling", action="store_true", help="Build the standalone 3161 supplement (02)")
    args = parser.parse_args()
    print(json.dumps(package(args.library, args.dialogue, args.output, aisling=args.aisling), indent=2))
