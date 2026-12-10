"""Normalized character & skin catalog resolver from Reverse-1999-CN-Asset mappings."""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from pipeline.config import ASSET_CACHE_DIR
from pipeline.sync.upstream import build_local_id_index, extract_repo_path, is_specific_asset_dir


def slugify(text: str) -> str:
    raw = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode("ascii")
    cleaned = re.sub(r"[^A-Za-z0-9]+", "-", raw).strip("-")
    return cleaned or "unnamed"


def skin_slug(name_en: str, name_zh: str, skin_id: str, is_default: bool) -> str:
    if is_default:
        return "Default"
    en = (name_en or "").strip()
    if en:
        s = slugify(en)
        if s and s != "unnamed":
            return s
    return f"Skin-{skin_id}"


def clean_display_skin(name_en: str, name_zh: str, des: str, is_default: bool) -> tuple[str, str]:
    """Return (display_en, display_zh) for a skin."""
    if is_default:
        return ("Default", "初始衣着")
    zh = (name_zh or "").strip() or (des or "").strip() or "默认衣着"
    en = (name_en or "").strip() or zh
    return (en, zh)


@dataclass
class SkinSource:
    skin_id: str
    char_id: str
    char_name_en: str
    char_name_zh: str
    char_slug: str
    skin_name_en: str
    skin_name_zh: str
    skin_slug: str
    skin_description: str
    des: str
    is_default: bool
    live2d_dir: str = ""
    standing_spine_dir: str = ""
    chibi_spine_dir: str = ""
    headicon_path: str = ""
    store_art_path: str = ""
    upstream_live2d_path: str = ""
    upstream_spine_path: str = ""
    upstream_standing_spine_path: str = ""


@dataclass
class CharacterRecord:
    char_id: str
    slug: str
    name_en: str
    name_zh: str
    birthday: str
    handbook_icon_path: str = ""
    signature_path: str = ""
    skins: list[SkinSource] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _detect_is_default(skin: dict[str, Any], index: int) -> bool:
    des = str(skin.get("des") or "").strip()
    cskin = str(skin.get("characterSkin") or "").strip()
    cskin_en = str(skin.get("characterSkinNameEng") or "").strip()
    sid = str(skin.get("id") or "")
    if "初始" in des:
        return True
    if not cskin and not cskin_en and (index == 0 or sid.endswith("01")):
        return True
    return False


def _match_story_spine_index(cache_dir: Path) -> dict[str, str]:
    """Build skin_id -> relative path in rolesstory/rolesprefab/* from StorySpriteMap + local cache."""
    result: dict[str, str] = {}
    local_story = build_local_id_index(cache_dir / "rolesstory" / "rolesprefab")
    for sid, path in local_story.items():
        result[sid] = path.relative_to(cache_dir).as_posix()

    story_map_path = cache_dir / "mappings" / "StorySpriteMap.json"
    if story_map_path.exists():
        entries = json.loads(story_map_path.read_text(encoding="utf-8"))
        for entry in entries:
            sp = extract_repo_path(entry.get("spine"))
            if not sp.startswith("rolesstory/rolesprefab/"):
                continue
            m = re.search(r"(?:^|[_/])(\d{6,8})(?:[_/]|$)", sp)
            if not m:
                continue
            sid = m.group(1)
            if sid not in result and (cache_dir / sp).exists():
                result[sid] = sp
    return result


def load_catalog(cache_dir: Path = ASSET_CACHE_DIR) -> list[CharacterRecord]:
    arcanists = json.loads((cache_dir / "mappings" / "ArcanistMap.json").read_text(encoding="utf-8"))
    local_l2d = build_local_id_index(cache_dir / "live2d" / "roles")
    local_roles = build_local_id_index(cache_dir / "roles")
    story_spine_by_id = _match_story_spine_index(cache_dir)

    characters: list[CharacterRecord] = []
    seen_char_ids: set[str] = set()

    for raw in arcanists:
        char_id = str(raw.get("id", "")).strip()
        if not char_id or char_id in seen_char_ids:
            continue
        seen_char_ids.add(char_id)

        name_zh = str(raw.get("name") or "").strip()
        name_en = str(raw.get("nameEng") or "").strip() or name_zh
        c_slug = slugify(name_en) if slugify(name_en) != "unnamed" else f"char-{char_id}"
        birthday = str(raw.get("roleBirthday") or "").strip()

        handbook_rel = f"singlebg/handbookheroicon/{char_id}.png"
        handbook_path = handbook_rel if (cache_dir / handbook_rel).exists() else ""
        sig_rel = extract_repo_path(raw.get("signature"))
        sig_path = sig_rel if (sig_rel and (cache_dir / sig_rel).exists()) else ""

        skins_out: list[SkinSource] = []
        seen_skin_ids: set[str] = set()
        raw_skins = raw.get("live2d") or []

        for idx, skin in enumerate(raw_skins):
            skin_id = str(skin.get("id", "")).strip()
            if not skin_id or skin_id in seen_skin_ids:
                continue
            seen_skin_ids.add(skin_id)

            is_def = _detect_is_default(skin, idx)
            s_en, s_zh = clean_display_skin(
                str(skin.get("characterSkinNameEng") or ""),
                str(skin.get("characterSkin") or ""),
                str(skin.get("des") or ""),
                is_def,
            )
            s_slug = skin_slug(s_en, s_zh, skin_id, is_def)

            # Resolve Live2D
            up_l2d = extract_repo_path(skin.get("cubism"))
            l2d_dir = ""
            if is_specific_asset_dir(up_l2d, "live2d/roles") and (cache_dir / up_l2d).exists():
                l2d_dir = up_l2d
            elif skin_id in local_l2d:
                l2d_dir = local_l2d[skin_id].relative_to(cache_dir).as_posix()

            # Resolve Chibi / In-Game SD Spine
            up_spine = extract_repo_path(skin.get("spine"))
            chibi_dir = ""
            if is_specific_asset_dir(up_spine, "roles") and (cache_dir / up_spine).exists():
                chibi_dir = up_spine
            elif skin_id in local_roles:
                chibi_dir = local_roles[skin_id].relative_to(cache_dir).as_posix()

            # Secondary 6-to-8-digit ID from spine folder (e.g., Regulus 302501 uses 500501_xingti2hao)
            spine_sid_match = re.search(r"(?:^|[_/])(\d{6,8})(?:[_/]|$)", chibi_dir or up_spine)
            alt_sid = spine_sid_match.group(1) if spine_sid_match else ""

            # Resolve Standing Portrait Spine (rolesstory/rolesprefab/*_p)
            standing_dir = story_spine_by_id.get(skin_id, "")
            if not standing_dir and alt_sid:
                standing_dir = story_spine_by_id.get(alt_sid, "")

            # Resolve crisp portrait & handbook icon (both use 6-digit skin ID!)
            head_path = ""
            for cand_id in (skin_id, alt_sid):
                if cand_id and (cache_dir / f"singlebg/headicon_img/{cand_id}.png").exists():
                    head_path = f"singlebg/headicon_img/{cand_id}.png"
                    break
            store_rel = f"singlebg/store/{skin_id}.png"
            store_path = store_rel if (cache_dir / store_rel).exists() else ""
            if not handbook_path:
                for cand_id in (skin_id, alt_sid):
                    if cand_id and (cache_dir / f"singlebg/handbookheroicon/{cand_id}.png").exists():
                        handbook_path = f"singlebg/handbookheroicon/{cand_id}.png"
                        break

            skins_out.append(
                SkinSource(
                    skin_id=skin_id,
                    char_id=char_id,
                    char_name_en=name_en,
                    char_name_zh=name_zh,
                    char_slug=c_slug,
                    skin_name_en=s_en,
                    skin_name_zh=s_zh,
                    skin_slug=s_slug,
                    skin_description=str(skin.get("skinDescription") or "").strip(),
                    des=str(skin.get("des") or "").strip(),
                    is_default=is_def,
                    live2d_dir=l2d_dir,
                    standing_spine_dir=standing_dir,
                    chibi_spine_dir=chibi_dir,
                    headicon_path=head_path,
                    store_art_path=store_path,
                    upstream_live2d_path=up_l2d if is_specific_asset_dir(up_l2d, "live2d/roles") else "",
                    upstream_spine_path=up_spine if is_specific_asset_dir(up_spine, "roles") else "",
                    upstream_standing_spine_path=standing_dir,
                )
            )

        characters.append(
            CharacterRecord(
                char_id=char_id,
                slug=c_slug,
                name_en=name_en,
                name_zh=name_zh,
                birthday=birthday,
                handbook_icon_path=handbook_path,
                signature_path=sig_path,
                skins=skins_out,
            )
        )

    characters.sort(key=lambda c: (c.name_en.lower(), c.char_id))
    return characters
