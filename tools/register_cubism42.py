"""Attach the exported Cubism models and pin their downloadable archives."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
REG = ROOT / "docs/registry/v1"
TAG = "assets-voices-v42"
CUBISM = ROOT / "dist/reslib/cubism42"


def read(path):
    return json.loads(path.read_text("utf8"))


def archive(skin, directory):
    filename = f"9Pets-Live2D-{skin}.zip"
    out = ROOT / "release-assets" / TAG / filename
    out.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(out, "w") as z:
        for path in sorted(directory.iterdir()):
            if path.is_file() and path.suffix in (".json", ".moc3", ".webp"):
                z.writestr(ZipInfo(path.name), path.read_bytes(), compress_type=ZIP_DEFLATED)
    return {"formatId": "live2d-std", "releaseTag": TAG, "filename": filename,
            "downloadUrl": f"https://github.com/TabNahida/9Pets/releases/download/{TAG}/{filename}",
            "bytes": out.stat().st_size, "sha256": hashlib.sha256(out.read_bytes()).hexdigest()}


def garment(path):
    sid = path.name
    refs = read(path/"model.model3.json")["FileReferences"]
    groups = {k: len(v) for k, v in refs["Motions"].items()}
    if not (path/"portrait.webp").is_file():
        raise FileNotFoundError(path/"portrait.webp")
    en, zh = {"01": ("Default", "初始衣着"), "02": ("Insight II", "洞悉Ⅱ")}.get(
        sid[-2:], (f"Garment {sid}", f"衣着 {sid}"))
    model = {"modelClass": "portrait-live2d", "resourcePath": f"cubism42/{sid}/model.model3.json",
             "texturesKept": len(refs["Textures"]), "motionGroups": groups,
             "motionsTotal": sum(groups.values()), "expressionsTotal": len(refs["Expressions"])}
    return {"skinId": sid, "skinSlug": en.replace(" ", "-"), "skinNameEn": en, "skinNameZh": zh,
            "isDefault": sid.endswith("01"), "thumb": f"reslib/cubism42/{sid}/portrait.webp",
            "models": {"live2d": model}, "artifacts": [archive(sid, path)],
            "qa": {"standingType": "live2d", "hasChibi": False}}


def update():
    index = read(REG / "index.json")
    cards = {r["charId"]: r for r in index["characters"]}
    for cid in sorted({d.name[:4] for d in CUBISM.iterdir() if d.is_dir() and d.name.isdecimal()}):
        target = REG / f"characters/{cid}.json"
        record = read(target)
        char = record["character"]
        card = cards[cid]
        skins = {s["skinId"]: s for s in char["skins"]}
        before = len(skins)
        for path in sorted(CUBISM.glob(cid + "??")):
            if not path.name.isdecimal():
                continue
            if path.name in skins and not skins[path.name]["models"].get("live2d", {}).get("resourcePath"):
                raise ValueError("Refusing to overwrite another source: "+path.name)
            skins[path.name] = garment(path)
        char["skins"] = list(skins.values())
        for row in (card, char):
            row.pop("profileOnly", None)
            if not row.get("thumb"):
                row["thumb"] = char["skins"][0]["thumb"]
        card.pop("profileModel", None)
        if (CUBISM.parent / "cards" / f"{cid}01.webp").is_file():
            card["cardThumb"] = f"reslib/cards/{cid}01.webp"
        card.update(hasLive2D=True, skinCount=len(skins),
                    skinNames=[s["skinNameEn"]+" "+s["skinNameZh"] for s in skins.values() if not s["isDefault"]])
        index["stats"]["live2dModels"] += len(skins)-before
        target.write_text(json.dumps(record, ensure_ascii=False, indent=2)+"\n", encoding="utf8", newline="\n")
    index["stats"]["skins"] = sum(r["skinCount"] for r in cards.values())
    (REG/"index.json").write_text(json.dumps(index,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8",newline="\n")


if __name__ == "__main__":
    update()
