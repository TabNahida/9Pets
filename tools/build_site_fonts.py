"""Build compact, renamed CJK fallbacks from Adobe's OFL Simplified Chinese fonts.

Usage and required local sources are listed in docs/assets/fonts/README.md.
The site uses the committed output directly. No font processing runs in the browser.
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

DOCS = Path(__file__).resolve().parents[1] / "docs"
DEST = DOCS / "assets" / "fonts"
CJK = re.compile(r"[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]")


def site_characters() -> set[int]:
    result = set()
    for pattern in ("*.html", "js/*.js", "css/*.css", "registry/v1/**/*.json"):
        for file in DOCS.glob(pattern):
            result.update(map(ord, CJK.findall(file.read_text(encoding="utf-8"))))
    return result


def build(source: Path, style: str, codepoints: set[int]) -> None:
    face = f"SourceHan{style}CN-Regular"
    license_text = (source / f"SourceHan{style}-OFL.txt").read_text(encoding="utf-8")
    if "SIL OPEN FONT LICENSE Version 1.1" not in license_text:
        raise ValueError(f"Missing OFL 1.1 notice for {face}")
    with TTFont(source / f"{face}.otf", recalcTimestamp=False) as font:
        if font["name"].getDebugName(6) != face:
            raise ValueError(f"Expected {face}")
        options = subset.Options()
        options.name_IDs = ["*"]
        options.layout_features = []
        sub = subset.Subsetter(options=options)
        sub.populate(unicodes=codepoints)
        sub.subset(font)
        # Both releases reserve "Source". Rename the OpenType and CFF records
        # while preserving the original attribution and license metadata.
        family = f"9Pets Han {style}"
        stem = family.replace(" ", "")
        ps_name = stem + "-Regular"
        replacements = {1: family, 3: ps_name, 4: family, 6: ps_name}
        for record in font["name"].names:
            if record.nameID in replacements:
                record.string = replacements[record.nameID].encode(record.getEncoding())
        cff = font["CFF "].cff
        cff.fontNames[0] = ps_name
        info = cff.topDictIndex[0]
        info.FullName = info.FamilyName = family
        for fd in info.FDArray:
            fd.FontName = fd.FontName.replace(face, ps_name)
        font.flavor = "woff2"
        font.save(DEST / f"{stem}.woff2")
        (DEST / f"{stem}-OFL.txt").write_text(license_text, encoding="utf-8", newline="\n")
        print(f"{family} · {len(font.getBestCmap())} characters")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Folder containing the original fonts and licenses")
    args = parser.parse_args()
    DEST.mkdir(parents=True, exist_ok=True)
    chars = site_characters()
    for kind in ("Sans", "Serif"):
        build(args.source, kind, chars)
