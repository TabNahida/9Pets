"""Import visible CN arcanist cards locally. See tools/read_roster.md."""
from __future__ import annotations

import argparse
import glob
import io
import json
from pathlib import Path
import re
import subprocess
import time

import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
DEFAULT_OUT = ROOT / ".tmp" / "account-roster.json"
CAPS = (30, 40, 50, 60)
# SimSun has half-width Latin glyphs. Match the widths used on the CN cards.
LATIN_LABELS = {"37": (36, 22), "6": (16, 22), "J": (18, 21), "X": (22, 21),
                "APPLe": (95, 23), "TTT": (58, 22)}


def score(region, template):
    return float(cv.matchTemplate(region, template, cv.TM_CCOEFF_NORMED).max())


def card_edges(gray, centers):
    """Look for the drop in brightness at the bottom edge, above the row shadow."""
    mean = np.mean([gray[:, x-108:x+108].mean(1) for x in centers], axis=0)
    drop = mean[:-4] - mean[4:]
    drop[mean[4:] > 39] = 0
    # Both the insight badge and the bottom of the card must be on screen.
    drop[:330] = drop[1119:] = 0
    edges = []
    for _ in range(2):
        peak = int(drop.argmax())
        if drop[peak] < 14:
            break
        edges.append(peak + 2)
        drop[max(0, peak-600):peak+600] = 0
    return sorted(edges)


def read_portray(gray, x, y):
    # A lit bar is bright along its whole width. At P0 the track is hidden.
    bars = []
    for offset in (-80, -40, 0, 40, 80):
        mid = x + offset
        strip = gray[y-15:y-8, mid-11:mid+11].mean(1)
        bars.append(strip.max() > 203)
    return int(sum(bars)) if bars == sorted(bars, reverse=True) else None


class Reader:
    def __init__(self, font=None):
        for path in ([font] if font else ["STZHONGS.TTF", "simsun.ttc"]):
            try:
                self.font = ImageFont.truetype(path, 93)
                break
            except OSError:
                pass
        else:
            raise ValueError("Chinese serif font required. Try --font C:/Windows/Fonts/simsun.ttc")
        src = DOCS / "registry/v1/combat/characters.json"
        self.names = {}
        self.characters = {}
        for ch in json.loads(src.read_text("utf-8"))["characters"]:
            if ch["id"] in ("3999", "9998"):
                continue
            name = ch["nameZh"]
            self.characters[name] = ch
            template = self.glyph(name)
            if name in LATIN_LABELS:
                template = cv.resize(template, LATIN_LABELS[name])
            elif "&" in name and template.shape[1] < 174:
                start = name.index("&") * 31 - 1
                template = np.hstack((template[:, :start],
                                      cv.resize(template[:, start:start+16], (26, len(template))),
                                      template[:, start+16:]))
            self.names[name] = template
        self.playable = set(self.characters)
        # CN 3161 appears on the roster before her combat profile is available.
        if "爱丝琳" not in self.characters:
            self.characters["爱丝琳"] = {"id": "3161", "stats": {"insight": 3}}
            self.names["爱丝琳"] = self.glyph("爱丝琳")
        self.levels = {}
        for i in range(1, 61):
            width = 12 if i == 1 else 17 if i < 10 else 33 if "1" in str(i) else 37
            self.levels[i] = cv.resize(self.glyph(str(i)), (width, 23))
        self.icons = {}
        for i in range(1, 4):
            with Image.open(DOCS / f"assets/fight/insight-{i}.webp") as im:
                self.icons[i] = cv.resize(np.array(im.getchannel("A")), (68, 56))
        # Alternate forms show a title above the regular name.
        self.titles = {"红弩箭": "狩勋女巫", "小春雀儿": "银装"}

    def glyph(self, text):
        image = Image.new("L", (1200, 180))
        ImageDraw.Draw(image).text((2, 2), text, font=self.font, fill=255)
        image = image.crop(image.getbbox())
        size = min(225, round(image.width / 3)), round(image.height / 3)
        return cv.resize(np.array(image), size, interpolation=cv.INTER_AREA)

    @staticmethod
    def ranked(region, templates):
        # Search only around the expected centre so a single glyph cannot
        # accidentally match part of a longer name or a two-digit level.
        center = region.shape[1] // 2
        values = []
        for key, tpl in templates.items():
            half = tpl.shape[1] // 2 + 5
            area = region[:, center-half:center+half]
            values.append((score(area, tpl), key))
        return sorted(values, reverse=True)

    def card(self, pic, gray, x, y):
        blue = pic[:, :, 0]
        region = blue[y-78:y-39, x-124:x+124]
        ranked = self.ranked(region, self.names)
        # A letter can match a single stroke inside a much wider name.
        if np.count_nonzero(region[:, :106] > 190) + np.count_nonzero(region[:, -106:] > 190) > 45:
            ranked = [(s, n) for s, n in ranked if len(n) > 1]
        if ranked[0][0] < .56:
            # Slightly different serif bearings in fallback fonts.
            adjusted = {}
            for _, candidate in ranked[:3]:
                glyph = self.names[candidate]
                h, w = glyph.shape
                adjusted[candidate] = cv.resize(glyph, (w + 1, h - 1))
            ranked = self.ranked(region, adjusted)
        (confidence, name), (second, _) = ranked[:2]
        if confidence < .56 or confidence - second < .045:
            return None
        item = {"name": name}
        item["portray"] = read_portray(gray, x, y)
        title = self.titles.get(name)
        if title and score(blue[y-114:y-78, x-70:x+70], self.glyph(title)) > .55:
            item["name"] = name = title + name
            y -= 39
        ch = self.characters[name]
        item["charId"] = ch["id"]
        badge = pic[y-189:y-116, x-40:x+40].min(axis=2)
        ink = cv.subtract(badge, cv.GaussianBlur(badge, (17, 17), 4))
        rating, insight = max((score(ink, logo), i) for i, logo in self.icons.items())
        if rating < .34:
            item["insight"] = 0
        elif rating >= .43 and insight <= ch["stats"]["insight"]:
            item["insight"] = insight
        digits = blue[y-110:y-78, x-12:x+44]
        (quality, level), (runner, _) = self.ranked(digits, self.levels)[:2]
        if quality >= .65 and quality - runner >= .025 and level <= CAPS[item.get("insight", 3)]:
            item["level"] = level
        return {k: v for k, v in item.items() if v is not None}

    def scan(self, image):
        height, width = image.shape[:2]
        size = round(width * 1200 / height)
        if size < 1800:
            raise ValueError("Expected an uncropped landscape roster screenshot.")
        pic = cv.resize(image, (size, 1200))
        gray = cv.cvtColor(pic, cv.COLOR_BGR2GRAY)
        centers = [round(size / 2 + 8.5 + (i-2.5)*297.8) for i in range(6)]
        result, skipped = [], []
        for y in card_edges(gray, centers):
            for i, x in enumerate(centers):
                item = self.card(pic, gray, x, y)
                if item:
                    result.append(item)
                elif gray[y-76:y-42, x-80:x+80].max() > 185:
                    skipped.append(f"row end {round(y/12)}%, column {i+1}")
        return result, skipped


def screenshots(paths):
    files = []
    for path in paths:
        if Path(path).is_file():
            files.append(path)
        else:
            files.extend(sorted(glob.glob(path), key=lambda s: re.sub(r"\d+", lambda m: m[0].zfill(8), s)))
    if not files:
        raise ValueError("No matching screenshots")
    for file in files:
        yield Path(file).name, Path(file).read_bytes()


def capture(adb, pages, serial):
    device = [adb] + (["-s", serial] if serial else [])
    for page in range(1, pages+1):
        if page > 1:
            # Only reached after the caller has validated the previous screen.
            x, y1, y2 = map(str, (round(width*.67), round(height*.792), round(height*.424)))
            subprocess.run([*device, "shell", "input", "swipe", x, y1, x, y2, "790"],
                           timeout=10, check=True)
            time.sleep(.7)
        data = subprocess.check_output([*device, "exec-out", "screencap", "-p"], timeout=20)
        with Image.open(io.BytesIO(data)) as image:
            width, height = image.size
        yield f"page {page}", data


def read_pages(reader, frames, live=False):
    collected = {}
    previous = None
    for page, data in frames:
        image = cv.imdecode(np.frombuffer(data, np.uint8), cv.IMREAD_COLOR)
        if image is None:
            raise ValueError(f"{page}: invalid image")
        items, skipped = reader.scan(image)
        if not items:
            raise ValueError(f"{page}: no recognized cards. Open the CN character list.")
        current = [item["charId"] for item in items]
        print(f"{page}: {len(items)} cards, {len(skipped)} unrecognized")
        for position in skipped:
            print(f"  Review {position}")
        for item in items:
            row = collected.setdefault(item["charId"], {})
            for key, value in item.items():
                if key in row and row[key] != value:
                    print(f"  Review {item['charId']} {key}: {row[key]} vs {value}")
                else:
                    row[key] = value
        if live and (current == previous or len(items) < 2):
            break
        previous = current
    return list(collected.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("screenshots", nargs="*", help="PNG files or glob")
    parser.add_argument("--adb", action="store_true", help="capture and scroll the open roster")
    parser.add_argument("--adb-path", default="adb")
    parser.add_argument("--serial")
    parser.add_argument("--pages", type=int, default=35, help="maximum captures, 1 for no scrolling")
    parser.add_argument("--font", help="path to a local Chinese serif font")
    parser.add_argument("-o", "--output", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    if args.adb == bool(args.screenshots) or not 1 <= args.pages <= 100:
        parser.error("Choose --adb or screenshot files, with 1–100 pages")
    frames = capture(args.adb_path, args.pages, args.serial) if args.adb else screenshots(args.screenshots)
    try:
        reader = Reader(args.font)
        items = read_pages(reader, frames, live=args.adb)
        for item in items:
            missing = sorted({"level", "insight", "portray"} - item.keys())
            if missing:
                print(f"Review {item['charId']}: missing {', '.join(missing)}")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        playable = [item for item in items if item["name"] in reader.playable]
        unavailable = [item for item in items if item["name"] not in reader.playable]
        payload = json.dumps({"characters": playable, "unavailable": unavailable}, ensure_ascii=False, indent=2)
        args.output.write_text(payload + "\n", encoding="utf-8")
        print(f"{len(items)} arcanists ({len(playable)} playable) saved to {args.output}")
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
