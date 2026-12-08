"""Unit tests for the 9Pets v2 sanitization, catalog, packaging, and QA pipeline."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

from PIL import Image

from pipeline.exporters.packager import zip_directory_deterministic
from pipeline.qa.verify import grade_skin
from pipeline.registry.build_registry import make_smart_portrait_card
from pipeline.sanitize.live2d import count_motion_segments, repair_motion_data, sanitize_live2d_model
from pipeline.sanitize.spine import detect_skel_version, parse_atlas, sanitize_spine_model


def test_live2d_index_safe_bloom_and_missing_texture_replacement(tmp_path: Path) -> None:
    """Deleting intermediate bloom textures shifts textureIndex; sanitizer must preserve slot positions."""
    src = tmp_path / "src_l2d"
    (src / "textures").mkdir(parents=True)
    (src / "motions").mkdir()
    (src / "expressions").mkdir()

    (src / "demo.moc3").write_bytes(b"MOC3DEMO")
    (src / "textures" / "char_00.png").write_bytes(b"PNG00")
    (src / "textures" / "char_00_bloom.png").write_bytes(b"BLOOM00")
    (src / "textures" / "char_01.png").write_bytes(b"PNG01")
    (src / "textures" / "char_bloom_01.png").write_bytes(b"BLOOM01")

    model3 = {
        "Version": 3,
        "FileReferences": {
            "Moc": "demo.moc3",
            "Textures": [
                "textures/char_00.png",
                "textures/char_00_bloom.png",
                "textures/char_01.png",
                "textures/char_bloom_01.png",
                "textures/noise_missing.png",
            ],
            "Physics": None,
            "Motions": {"": [{"File": "motions/b_idle.motion3.json"}]},
        },
        "Groups": [],
    }
    (src / "demo.model3.json").write_text(json.dumps(model3), encoding="utf-8")

    # Motion with broken/zero Meta counts
    bad_motion = {
        "Version": 3,
        "Meta": {"Duration": 1.0, "Fps": 30.0},
        "Curves": [
            {"Target": "Parameter", "Id": "ParamAngleX", "Segments": [0, 0, 0, 0.5, 10, 1, 0.6, 10, 0.8, 0, 1.0, 0]}
        ],
    }
    (src / "motions" / "b_idle.motion3.json").write_text(json.dumps(bad_motion), encoding="utf-8")
    (src / "motions" / "t_kaixin.motion3.json").write_text(json.dumps(bad_motion), encoding="utf-8")
    (src / "expressions" / "e_happy.exp3.json").write_text(json.dumps({"Type": "Live2D Expression"}), encoding="utf-8")

    out = tmp_path / "out_l2d"
    rep = sanitize_live2d_model(src, out, char_name="TestChar", skin_name="Default")

    assert not rep.errors
    assert rep.textures_total == 5
    assert rep.textures_kept == 2
    assert rep.textures_bloom_replaced == 2
    assert rep.textures_missing_replaced == 1
    assert rep.motions_repaired == 2
    assert rep.expressions_total == 1

    cleaned = json.loads((out / "demo.model3.json").read_text(encoding="utf-8"))
    texs = cleaned["FileReferences"]["Textures"]
    # Exact slot preservation! index 0 = char_00, index 2 = char_01
    assert len(texs) == 5
    assert texs[0] == "textures/char_00.png"
    assert texs[1] == "textures/_empty.png"
    assert texs[2] == "textures/char_01.png"
    assert texs[3] == "textures/_empty.png"
    assert texs[4] == "textures/_empty.png"
    assert (out / "textures" / "_empty.png").exists()

    # Expressions registered & motions semantically grouped
    assert len(cleaned["FileReferences"]["Expressions"]) == 1
    assert "Idle" in cleaned["FileReferences"]["Motions"]
    assert "Mood" in cleaned["FileReferences"]["Motions"]

    # Motion3 Meta repaired
    repaired_m = json.loads((out / "motions" / "b_idle.motion3.json").read_text(encoding="utf-8"))
    assert repaired_m["Meta"]["CurveCount"] == 1
    assert repaired_m["Meta"]["TotalSegmentCount"] == 2
    assert repaired_m["Meta"]["TotalPointCount"] == 5


def test_spine_chibi_split_and_version_detection(tmp_path: Path) -> None:
    src = tmp_path / "src_spine"
    src.mkdir()
    (src / "306601_room.skel").write_bytes(b"\x00\x004.2.36\x00SKELROOM")
    (src / "306601_fight.skel").write_bytes(b"\x00\x004.2.36\x00SKELFIGHT")
    (src / "306601_ui.skel").write_bytes(b"\x00\x004.2.36\x00SKELUI")
    (src / "306601.atlas").write_text("\n306601.png\nsize: 512,512\npma: true\n", encoding="utf-8")
    (src / "306601.png").write_bytes(b"PNGDATA")
    (src / "306601_bloom.png").write_bytes(b"UNUSED_BLOOM")

    assert detect_skel_version(src / "306601_room.skel") == "4.2.36"
    pages, pma = parse_atlas(src / "306601.atlas")
    assert pages == ["306601.png"]
    assert pma is True

    out = tmp_path / "out_spine"
    rep = sanitize_spine_model(src, out, kind="chibi", char_name="37", skin_name="Default")
    assert not rep.errors
    assert rep.spine_versions == ["4.2.36"]
    assert [v.variant for v in rep.variants] == ["room", "fight"]
    assert (out / "room" / "306601_room.skel").exists()
    assert (out / "room" / "306601.png").exists()
    assert not (out / "room" / "306601_bloom.png").exists()

    # Deterministic zip check
    zp = tmp_path / "pkg.zip"
    size, sha1 = zip_directory_deterministic(out, zp, "9Pets-Spine-Chibi-37")
    size2, sha2 = zip_directory_deterministic(out, zp, "9Pets-Spine-Chibi-37")
    assert size == size2 and sha1 == sha2
    with zipfile.ZipFile(zp) as zf:
        assert "9Pets-Spine-Chibi-37/room/306601_room.skel" in zf.namelist()
        assert "9Pets-Spine-Chibi-37/9pets-meta.json" in zf.namelist()


def test_qa_grading() -> None:
    class DummyRep:
        def __init__(self, errors=None, warnings=None):
            self.errors = errors or []
            self.warnings = warnings or []
            self.textures_bloom_replaced = 1
            self.textures_missing_replaced = 0
            self.motions_repaired = 0
            self.expressions_registered = True
            self.expressions_total = 3
            self.spine_versions = ["4.2.36"]

    res = grade_skin(
        skin_id="306601",
        char_id="3066",
        char_name_en="37",
        char_name_zh="37",
        skin_name_en="Default",
        live2d_report=DummyRep(),
        standing_spine_report=None,
        chibi_spine_report=DummyRep(),
    )
    assert res.grade == "A"
    assert res.standing_type == "live2d"
    assert res.has_chibi_model is True


def test_smart_portrait_card_tall_and_square(tmp_path: Path) -> None:
    tall = Image.new("RGBA", (600, 1400), (0, 0, 0, 0))
    for y in range(100, 1300):
        for x in range(150, 450):
            tall.putpixel((x, y), (200, 180, 140, 255))
    src_tall = tmp_path / "tall.png"
    tall.save(src_tall)
    dst_tall = tmp_path / "tall.webp"
    assert make_smart_portrait_card(src_tall, dst_tall, out_w=480, out_h=640, force=True)
    with Image.open(dst_tall) as out_im:
        assert out_im.size == (480, 640)
        assert out_im.getchannel("A").getbbox() is not None

    sq = Image.new("RGBA", (500, 500), (0, 0, 0, 0))
    for y in range(50, 450):
        for x in range(50, 450):
            sq.putpixel((x, y), (180, 60, 40, 255))
    src_sq = tmp_path / "sq.png"
    sq.save(src_sq)
    dst_sq = tmp_path / "sq.webp"
    assert make_smart_portrait_card(src_sq, dst_sq, out_w=480, out_h=640, force=True)
    with Image.open(dst_sq) as out_im:
        assert out_im.size == (480, 640)
        assert out_im.getchannel("A").getbbox() is not None

