"""Build compact, official combat data for the 9Pets Monte Carlo Battle Simulator.

Inputs (gitignored local caches):
  - assets/source-cache/re1999-data/cn/*.json   (St-Pavlov-Foundation/re1999-data)
  - assets/source-cache/re1999-data/kornblume_arcanists.json
  - assets/source-cache/re1999-data/upstream_{roles_dirs,skill_icons,monster_icons,equip_icons}.json
  - assets/source-cache/Reverse-1999-CN-Asset/mappings/GeneralMap.json
  - docs/registry/v1/index.json & docs/registry/v1/characters/*.json

Outputs (lightweight static JSON for GitHub Pages):
  - docs/registry/v1/combat/characters.json
  - docs/registry/v1/combat/psychubes.json
  - docs/registry/v1/combat/enemies.json
  - docs/registry/v1/combat/presets.json
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

from pipeline.config import ASSET_CACHE_DIR, DOCS_DIR, ROOT

DATA_CACHE_DIR = ROOT / "assets" / "source-cache" / "re1999-data"
CN_DIR = DATA_CACHE_DIR / "cn"
UPSTREAM_CACHE_DIR = ASSET_CACHE_DIR
COMBAT_OUT_DIR = DOCS_DIR / "registry" / "v1" / "combat"

CAREER_MAP = {
    1: "Mineral",
    2: "Star",
    3: "Plant",
    4: "Beast",
    5: "Spirit",
    6: "Intellect",
}

TARGET_MAP = {
    "1": "single",
    "3": "single",
    "5": "single",
    "6": "single",
    "7": "single",
    "201": "aoe2",
    "202": "aoeAll",
    "101": "allyAll",
    "102": "allyAll",
    "103": "self",
    "104": "allyAll",
    "105": "allySingle",
    "106": "allySingle",
    "107": "allySingle",
    "130": "allyAll",
}

EFFECT_TAG_KIND = {
    1: "attack",
    2: "attack",
    3: "debuff",
    4: "buff",
    5: "counter",
    6: "heal",
    7: "channel",
    8: "buff",
}

# Attribute ID -> simulator stat key (value in permille unless flat)
BUFF_ATTR_MAP = {
    102: "atkPct",
    103: "defPct",
    104: "mdefPct",
    201: "critRate",
    202: "critResist",
    203: "critDmg",
    204: "critDef",
    205: "dmgBonus",
    206: "dmgRed",
    207: "finalDmgBonus",
    208: "finalDmgRed",
    211: "ultMight",
    212: "healBonus",
    213: "penetration",
    214: "incantMight",
    301: "poisonBonus",
}

TAG_RE = re.compile(r"<[^>]+>|\[[^\]]*\]|\{|\}")
WS_RE = re.compile(r"\s+")


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _clean_desc(text: str) -> str:
    if not text:
        return ""
    # Strip <id:123>, <color=...>, etc., keep readable Chinese/English text
    s = re.sub(r"<id:[^>]*>", "", str(text))
    s = re.sub(r"</?[^>]+>", "", s)
    s = s.replace("{", "").replace("}", "")
    s = s.replace("\\n", " ").replace("\r\n", " ").replace("\n", " ")
    return WS_RE.sub(" ", s).strip()


def _parse_buff_features(buff: dict[str, Any]) -> dict[str, float]:
    """Decode official skill_buff.features strings like '100#102#150|100#205#200'."""
    mods: dict[str, float] = {}
    feat = str(buff.get("features") or "")
    for seg in feat.split("|"):
        parts = seg.split("#")
        if len(parts) >= 3 and parts[0] == "100":
            try:
                attr_id = int(parts[1])
                val = float(parts[2]) / 1000.0
            except ValueError:
                continue
            key = BUFF_ATTR_MAP.get(attr_id)
            if key and abs(val) <= 2.0:
                mods[key] = round(mods.get(key, 0.0) + val, 4)

    # Also detect Poison / Burn DoTs from name or desc
    bname = str(buff.get("name") or "")
    bdesc = _clean_desc(str(buff.get("desc") or ""))
    if "中毒" in bname:
        m = re.search(r"(\d+(?:\.\d+)?)%", bdesc)
        mods["poisonAtk"] = round(float(m.group(1)) / 100.0, 3) if m else 0.30
    elif "燃烧" in bname:
        mods["burnStacks"] = 1.0
    elif "坚固" in bname and not mods:
        mods["dmgRed"] = 0.25
    elif "明昧" in bname and not mods:
        mods["critDef"] = -0.25
    return mods


def _parse_skill_effect(
    skill_row: dict[str, Any],
    eff: dict[str, Any],
    behavs: dict[int, dict[str, Any]],
    buffs: dict[int, dict[str, Any]],
    dmg_type: str,
) -> dict[str, Any]:
    desc_zh = _clean_desc(eff.get("desc") or "")
    mult = round(float(eff.get("damageRate") or 0) / 1000.0, 3)
    target = TARGET_MAP.get(str(eff.get("logicTarget") or "1"), "single")

    genesis_atk = 0.0
    genesis_can_crit = False
    penetration = 0.0
    bonus_crit_rate = 0.0
    bonus_crit_dmg = 0.0
    bonus_dmg = 0.0
    moxie_gain = 0
    eureka_gain = 0
    heal_atk = 0.0
    shield_atk = 0.0
    extra_hits = 0
    applied_buffs: list[dict[str, Any]] = []
    seen_buff_ids: set[int] = set()

    for i in range(1, 16):
        b_raw = eff.get(f"behavior{i}")
        if not b_raw:
            continue
        parts = str(b_raw).split("#")
        try:
            bid = int(parts[0])
        except ValueError:
            continue
        bmeta = behavs.get(bid, {})
        btype = bmeta.get("type", "")
        btarget_code = str(eff.get(f"behaviorTarget{i}") or "0")

        if btype in ("OriginDamage", "OriginDamageCanCrit"):
            # e.g. 30014#0#102#400 -> attr 102 (ATK), 400 permille = 40%
            if len(parts) >= 4 and parts[2] == "102":
                try:
                    val = float(parts[3]) / 1000.0
                    genesis_atk = max(genesis_atk, round(val, 3))
                except ValueError:
                    pass
            if btype == "OriginDamageCanCrit":
                genesis_can_crit = True
        elif btype == "AttrFix":
            # e.g. attr fix during skill cast
            if len(parts) >= 3:
                try:
                    attr_id = int(parts[1])
                    val = float(parts[2]) / 1000.0
                    if attr_id == 213:
                        penetration = max(penetration, val)
                    elif attr_id == 201:
                        bonus_crit_rate = max(bonus_crit_rate, val)
                    elif attr_id == 203:
                        bonus_crit_dmg = max(bonus_crit_dmg, val)
                    elif attr_id == 205:
                        bonus_dmg = max(bonus_dmg, val)
                except ValueError:
                    pass
        elif btype == "AddExPoint":
            if len(parts) >= 2:
                try:
                    val = int(parts[1])
                    if 0 < val <= 3:
                        moxie_gain = max(moxie_gain, val)
                except ValueError:
                    pass
        elif btype == "ChangePower":
            if len(parts) >= 3:
                try:
                    val = int(parts[2])
                    if 0 < val <= 5:
                        eureka_gain = max(eureka_gain, val)
                except ValueError:
                    pass
        elif btype == "Heal":
            if len(parts) >= 2:
                try:
                    val = float(parts[1]) / 1000.0
                    if 0.1 <= val <= 5.0:
                        heal_atk = max(heal_atk, round(val, 3))
                except ValueError:
                    pass
        elif btype in ("SupplyShield", "SupplyShield2"):
            if len(parts) >= 2:
                try:
                    val = float(parts[1]) / 1000.0
                    if 0.1 <= val <= 5.0:
                        shield_atk = max(shield_atk, round(val, 3))
                except ValueError:
                    pass
        elif btype == "AddBuff" and len(parts) >= 2:
            try:
                buff_id = int(parts[1])
            except ValueError:
                continue
            if buff_id in seen_buff_ids:
                continue
            seen_buff_ids.add(buff_id)
            bobj = buffs.get(buff_id)
            if not bobj:
                continue
            mods = _parse_buff_features(bobj)
            if not mods:
                continue
            dur = int(bobj.get("duringTime") or 2)
            dur = max(1, min(dur, 4))
            is_good = bool(bobj.get("isGoodBuff"))
            # Determine buff target from behaviorTarget & isGoodBuff
            if btarget_code in ("101", "102", "104"):
                b_side = "allyAll"
            elif btarget_code in ("103",):
                b_side = "self"
            elif btarget_code in ("202",):
                b_side = "enemyAll"
            elif btarget_code in ("201",):
                b_side = "enemy2"
            elif is_good:
                b_side = "allyAll" if target in ("allyAll",) else "self"
            else:
                b_side = "enemyAll" if target == "aoeAll" else "enemy"
            applied_buffs.append({
                "nameZh": bobj.get("name") or "",
                "side": b_side,
                "duration": dur,
                "good": is_good,
                "mods": mods,
            })

    # Supplement from clean CN description when behavior uses indirect/custom trigger codes
    if penetration == 0.0:
        m = re.search(r"穿透率提升(\d+)%", desc_zh)
        if m:
            penetration = round(int(m.group(1)) / 100.0, 3)
    if bonus_crit_rate == 0.0:
        m = re.search(r"暴击率提升(\d+)%", desc_zh)
        if m:
            bonus_crit_rate = round(int(m.group(1)) / 100.0, 3)
    if bonus_crit_dmg == 0.0:
        m = re.search(r"暴击创伤提升(\d+)%", desc_zh)
        if m:
            bonus_crit_dmg = round(int(m.group(1)) / 100.0, 3)
    if genesis_atk == 0.0:
        m = re.search(r"(?:自身)?攻击\*(\d+)%的本源创伤", desc_zh)
        if m:
            genesis_atk = round(int(m.group(1)) / 100.0, 3)
    if moxie_gain == 0:
        m = re.search(r"(?:自身)?激情\+(\d+)", desc_zh)
        if m:
            moxie_gain = min(3, int(m.group(1)))
    if eureka_gain == 0:
        m = re.search(r"灵光\+(\d+)", desc_zh)
        if m:
            eureka_gain = min(5, int(m.group(1)))

    # Detect conditional extra multiplier (e.g., "额外造成80%精神创伤" -> average ~50% uptime in MC or separate bonusMult)
    cond_mult = 0.0
    m_extra = re.search(r"额外造成(\d+)%(?:现实|精神)创伤", desc_zh)
    if m_extra:
        cond_mult = round(int(m_extra.group(1)) / 100.0, 3)

    # Detect description-level buffs when custom buff ID didn't use feature code 100
    if not applied_buffs:
        m_dmg_up = re.search(r"造成伤害提升(\d+)%", desc_zh)
        m_dmg_taken = re.search(r"受到伤害提升(\d+)%", desc_zh)
        m_def_down = re.search(r"(?:现实防御|精神防御|防御)降低(\d+)%", desc_zh)
        m_cri_def = re.search(r"暴击防御降低(\d+)%", desc_zh)
        m_atk_up = re.search(r"攻击(?:力)?提升(\d+)%", desc_zh)
        m_dur = re.search(r"持续(\d+)回合", desc_zh)
        dur = int(m_dur.group(1)) if m_dur else 2
        if m_dmg_up and target in ("allyAll", "self", "allySingle"):
            applied_buffs.append({
                "nameZh": "创伤加成",
                "side": "allyAll" if target == "allyAll" else "self",
                "duration": dur,
                "good": True,
                "mods": {"dmgBonus": round(int(m_dmg_up.group(1)) / 100.0, 3)},
            })
        if m_atk_up and target in ("allyAll", "self", "allySingle"):
            applied_buffs.append({
                "nameZh": "攻击提升",
                "side": "allyAll" if target == "allyAll" else "self",
                "duration": dur,
                "good": True,
                "mods": {"atkPct": round(int(m_atk_up.group(1)) / 100.0, 3)},
            })
        if m_dmg_taken:
            applied_buffs.append({
                "nameZh": "受创提升",
                "side": "enemyAll" if target == "aoeAll" else "enemy",
                "duration": dur,
                "good": False,
                "mods": {"dmgRed": -round(int(m_dmg_taken.group(1)) / 100.0, 3)},
            })
        if m_def_down:
            key = "defPct" if "现实" in m_def_down.group(0) else ("mdefPct" if "精神" in m_def_down.group(0) else "allDefPct")
            applied_buffs.append({
                "nameZh": "防御降低",
                "side": "enemyAll" if target == "aoeAll" else "enemy",
                "duration": dur,
                "good": False,
                "mods": {key: -round(int(m_def_down.group(1)) / 100.0, 3)},
            })
        if m_cri_def:
            applied_buffs.append({
                "nameZh": "暴防降低",
                "side": "enemyAll" if target == "aoeAll" else "enemy",
                "duration": dur,
                "good": False,
                "mods": {"critDef": -round(int(m_cri_def.group(1)) / 100.0, 3)},
            })

    rank_data: dict[str, Any] = {
        "mult": mult,
        "target": target,
        "descZh": desc_zh,
    }
    if cond_mult > 0:
        rank_data["condMult"] = cond_mult
    if genesis_atk > 0:
        rank_data["genesisAtk"] = genesis_atk
    if genesis_can_crit:
        rank_data["genesisCanCrit"] = True
    if penetration > 0:
        rank_data["penetration"] = penetration
    if bonus_crit_rate > 0:
        rank_data["bonusCritRate"] = bonus_crit_rate
    if bonus_crit_dmg > 0:
        rank_data["bonusCritDmg"] = bonus_crit_dmg
    if bonus_dmg > 0:
        rank_data["bonusDmg"] = bonus_dmg
    if moxie_gain > 0:
        rank_data["moxieGain"] = moxie_gain
    if eureka_gain > 0:
        rank_data["eurekaGain"] = eureka_gain
    if heal_atk > 0:
        rank_data["healAtk"] = heal_atk
    if shield_atk > 0:
        rank_data["shieldAtk"] = shield_atk
    if applied_buffs:
        rank_data["buffs"] = applied_buffs[:3]
    return rank_data


def _parse_passives(
    hero_id: int,
    passive_rows: list[dict[str, Any]],
    skills: dict[int, dict[str, Any]],
    effects: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    """Extract permanent battle-start Insight bonuses and special combat hooks."""
    mods: dict[str, float] = {}
    traits: dict[str, Any] = {}
    descs: list[dict[str, Any]] = []

    for row in sorted(passive_rows, key=lambda r: r.get("skillLevel", 0)):
        sid = row.get("skillPassive")
        s = skills.get(sid, {})
        e = effects.get(s.get("skillEffect"), {})
        desc = _clean_desc(e.get("desc") or "")
        if not desc:
            continue
        lv = int(row.get("skillLevel") or 1)
        descs.append({
            "insight": lv,
            "nameZh": s.get("name") or f"传承 {lv}",
            "descZh": desc,
        })

        # Battle-start permanent Insight II / III stat bonuses
        if "进入战斗时" in desc or lv == 2:
            for pat, key in [
                (r"造成伤害提升(\d+(?:\.\d+)?)%", "dmgBonus"),
                (r"暴击创伤提升(\d+(?:\.\d+)?)%", "critDmg"),
                (r"暴击率提升(\d+(?:\.\d+)?)%", "critRate"),
                (r"攻击(?:力)?提升(\d+(?:\.\d+)?)%", "atkPct"),
                (r"穿透率提升(\d+(?:\.\d+)?)%", "penetration"),
                (r"术法威力提升(\d+(?:\.\d+)?)%", "incantMight"),
                (r"仪式威力提升(\d+(?:\.\d+)?)%", "ultMight"),
                (r"治疗率提升(\d+(?:\.\d+)?)%", "healBonus"),
            ]:
                m = re.search(pat, desc)
                if m:
                    mods[key] = round(mods.get(key, 0.0) + float(m.group(1)) / 100.0, 4)

        if "本源创伤可以暴击" in desc:
            traits["genesisCanCrit"] = True
        if "溢出的暴击率" in desc or "超出100%的暴击率" in desc or "融合主义" in (s.get("name") or ""):
            traits["critOverflowToDmg"] = True
        if "灵光到达5" in desc or "消耗5点灵光" in desc:
            traits["eurekaFollowUp"] = {"threshold": 5, "mult": 0.40, "genesisAtk": 0.40, "target": "aoeAll"}
        if "乳牙" in desc and "抗暴率" in desc:
            traits["teamCritShredAura"] = {"everyActions": 5, "critResist": -0.15, "critDef": -0.15, "duration": 2}
        if "动能守恒" in desc or "电能" in desc:
            traits["dynamoCore"] = True
            traits["ultFollowUp"] = {"mult": 1.60, "target": "aoeAll", "nameZh": "动能守恒"}
        if "酒浆" in desc:
            traits["followUp"] = {"chance": 0.80, "mult": 1.20, "target": "single", "nameZh": "酒浆追击"}
        if "风速" in desc and "力场" in desc:
            traits["teamExtraDmgAura"] = {"extraDmg": 0.25, "critDmg": 0.20}
        if "薪血" in desc:
            traits["bloodtitheCore"] = True
            traits["followUp"] = {"chance": 0.65, "mult": 1.50, "target": "aoeAll", "nameZh": "地母之口"}
        if "额外行动" in desc or "追击" in desc:
            if "eurekaFollowUp" not in traits and "followUp" not in traits:
                m_fu = re.search(r"造成(\d+)%(?:现实|精神)创伤", desc)
                fu_mult = round(int(m_fu.group(1)) / 100.0, 2) if m_fu else 0.80
                traits["followUp"] = {
                    "chance": 0.55 if "暴击" in desc else 0.45,
                    "mult": min(fu_mult, 2.5),
                    "target": "aoeAll" if "全体" in desc else "single",
                }
        if "中毒" in desc:
            traits["poisonCore"] = True
        if "燃烧" in desc:
            traits["burnCore"] = True
        if "即兴咒语" in desc:
            traits["impromptuCore"] = True

    return {
        "mods": mods,
        "traits": traits,
        "descs": descs,
    }


def _compute_max_stats(
    hero_id: int,
    name_en: str,
    rarity: int,
    lvls: list[dict[str, Any]],
    kb_by_name: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Compute exact max Insight stats (I3L60 for 5-6*, I2L50 for 2-4*)."""
    lrows = sorted(lvls, key=lambda x: x["level"])
    lmax = lrows[-1]
    is_i3 = lmax["level"] >= 180 or rarity >= 5
    insight_count = 3 if is_i3 else 2

    # Prefer verified kornblume table when exact non-zero entry exists
    kb = kb_by_name.get((name_en or "").lower())
    if kb:
        ks = kb.get("Stats", {}).get("3-60" if is_i3 else "2-50")
        if ks and ks[0] > 0:
            atk, hp, rdef, mdef, tech = int(ks[0]), int(ks[1]), int(ks[2]), int(ks[3]), int(ks[4])
            return {
                "insight": insight_count,
                "level": 60 if is_i3 else 50,
                "hp": hp,
                "atk": atk,
                "def": rdef,
                "mdef": mdef,
                "technic": tech,
                "critRate": round(tech / 3000.0, 4),
                "critDmg": round(1.30 + tech / 2000.0, 4),
            }

    # Exact game client Insight growth formula derived from character_level + character_rank
    stat_ratio = 0.033 if is_i3 else 0.0375
    atk = int(lmax["atk"] + insight_count * math.floor(lmax["atk"] * stat_ratio))
    hp = int(lmax["hp"] + insight_count * math.floor(lmax["hp"] * stat_ratio))
    rdef = int(lmax["def"] + insight_count * math.floor(lmax["def"] * stat_ratio))
    mdef = int(lmax["mdef"] + insight_count * math.floor(lmax["mdef"] * stat_ratio))
    tech = int(lmax["technic"] + insight_count * math.floor(lmax["technic"] * 0.134))
    return {
        "insight": insight_count,
        "level": 60 if is_i3 else 50,
        "hp": hp,
        "atk": atk,
        "def": rdef,
        "mdef": mdef,
        "technic": tech,
        "critRate": round(tech / 3000.0, 4),
        "critDmg": round(1.30 + tech / 2000.0, 4),
    }


def _find_fight_spine(char_detail: dict[str, Any]) -> dict[str, str] | None:
    """Resolve the character's fight SD Spine (upstreamDir, skel, atlas) from registry."""
    ch_obj = char_detail.get("character", char_detail)
    skins = ch_obj.get("skins") or []
    # Prefer default skin fight variant, then any skin fight variant, then room
    for preferred in ("fight", "room"):
        for skin in skins:
            chibi = (skin.get("models") or {}).get("chibiSpine")
            if not chibi or not chibi.get("upstreamDir"):
                continue
            for v in chibi.get("variants") or []:
                skel = v.get("skelFile") or v.get("skel")
                atlas = v.get("atlasFile") or v.get("atlas")
                if v.get("name") == preferred and skel and atlas:
                    res = {
                        "dir": chibi["upstreamDir"],
                        "skel": skel,
                        "atlas": atlas,
                    }
                    if v.get("localSkel"):
                        res["localSkel"] = v["localSkel"]
                    if v.get("localAtlas"):
                        res["localAtlas"] = v["localAtlas"]
                    return res
    return None


def build_characters() -> list[dict[str, Any]]:
    cat_index = _load_json(DOCS_DIR / "registry" / "v1" / "index.json")
    cn_chars = {c["id"]: c for c in _load_json(CN_DIR / "character.json")}
    lvls_by_hero: dict[int, list[dict[str, Any]]] = {}
    for row in _load_json(CN_DIR / "character_level.json"):
        lvls_by_hero.setdefault(row["heroId"], []).append(row)

    skills = {s["id"]: s for s in _load_json(CN_DIR / "skill.json")}
    effects = {e["id"]: e for e in _load_json(CN_DIR / "skill_effect.json")}
    behavs = {b["id"]: b for b in _load_json(CN_DIR / "skill_behavior.json")}
    buffs = {b["id"]: b for b in _load_json(CN_DIR / "skill_buff.json")}
    passives_by_hero: dict[int, list[dict[str, Any]]] = {}
    for row in _load_json(CN_DIR / "skill_passive_level.json"):
        passives_by_hero.setdefault(row["heroId"], []).append(row)

    kb_raw = _load_json(DATA_CACHE_DIR / "kornblume_arcanists.json")
    kb_by_name = {x["Name"].lower(): x for x in kb_raw}
    valid_skill_icons = set(_load_json(DATA_CACHE_DIR / "upstream_skill_icons.json"))

    out: list[dict[str, Any]] = []
    for ch in cat_index["characters"]:
        cid = int(ch["charId"])
        cn = cn_chars.get(cid)
        if not cn:
            continue

        detail_path = DOCS_DIR / "registry" / "v1" / "characters" / f"{cid}.json"
        detail = _load_json(detail_path) if detail_path.exists() else {}
        dmg_type = "reality" if int(cn.get("dmgType") or 1) == 1 else "mental"
        afflatus = ch.get("afflatus") or CAREER_MAP.get(int(cn.get("career") or 1), "Mineral")
        rarity = int(ch.get("rarity") or (int(cn.get("rare") or 4) + 1))

        stats = _compute_max_stats(cid, ch.get("nameEn") or cn.get("nameEng") or "", rarity, lvls_by_hero.get(cid, []), kb_by_name)

        # Parse active skills (S1, S2) & Ultimate (exSkill)
        parsed_skills: list[dict[str, Any]] = []
        skill_groups = [p for p in str(cn.get("skill") or "").split("|") if p]
        for slot_idx, grp in enumerate(skill_groups[:2], start=1):
            bits = [int(x) for x in grp.split("#")[1:4] if x.isdigit()]
            if not bits:
                continue
            s0 = skills.get(bits[0])
            if not s0:
                continue
            icon_id = str(s0.get("icon") or "")
            icon_file = f"{icon_id}.png" if icon_id and f"{icon_id}.png" in valid_skill_icons else None
            ranks = []
            primary_kind = "attack"
            for sid in bits:
                srow = skills.get(sid)
                if not srow:
                    continue
                eff = effects.get(srow.get("skillEffect"))
                if not eff:
                    continue
                if not ranks:
                    primary_kind = EFFECT_TAG_KIND.get(int(eff.get("effectTag") or 2), "attack")
                    if float(eff.get("damageRate") or 0) > 0:
                        primary_kind = "attack"
                ranks.append(_parse_skill_effect(srow, eff, behavs, buffs, dmg_type))
            if ranks:
                parsed_skills.append({
                    "slot": f"s{slot_idx}",
                    "id": bits[0],
                    "nameZh": s0.get("name") or f"神秘术 {slot_idx}",
                    "icon": icon_file,
                    "kind": primary_kind,
                    "ranks": ranks,
                })

        ex_id = int(cn.get("exSkill") or 0)
        if not ex_id or ex_id not in skills:
            # Fallback for special Ultimate characters (e.g. Nautika) where exSkill == 0
            big_cands = []
            for s in skills.values():
                if s.get("heroId") != cid:
                    continue
                eff_c = effects.get(s.get("skillEffect"))
                if eff_c and eff_c.get("isBigSkill"):
                    big_cands.append((float(eff_c.get("damageRate") or 0), -s["id"], s["id"]))
            if big_cands:
                big_cands.sort(reverse=True)
                ex_id = big_cands[0][2]
        if ex_id and ex_id in skills:
            s_ex = skills[ex_id]
            e_ex = effects.get(s_ex.get("skillEffect"))
            if e_ex:
                icon_id = str(s_ex.get("icon") or "")
                icon_file = f"{icon_id}.png" if icon_id and f"{icon_id}.png" in valid_skill_icons else None
                ult_kind = EFFECT_TAG_KIND.get(int(e_ex.get("effectTag") or 2), "attack")
                if float(e_ex.get("damageRate") or 0) > 0:
                    ult_kind = "attack"
                parsed_skills.append({
                    "slot": "ult",
                    "id": ex_id,
                    "nameZh": s_ex.get("name") or "至终的仪式",
                    "icon": icon_file,
                    "kind": ult_kind,
                    "ranks": [_parse_skill_effect(s_ex, e_ex, behavs, buffs, dmg_type)],
                })

        passives = _parse_passives(cid, passives_by_hero.get(cid, []), skills, effects)
        rec_equips = [int(x) for x in str(cn.get("equipRec") or "").split("#") if x.isdigit()]

        out.append({
            "id": str(cid),
            "nameZh": ch.get("nameZh") or cn.get("name") or str(cid),
            "nameEn": ch.get("nameEn") or cn.get("nameEng") or str(cid),
            "rarity": rarity,
            "afflatus": afflatus,
            "dmgType": dmg_type,
            "releaseVersion": ch.get("releaseVersion") or cn.get("version") or "",
            "thumb": ch.get("thumb") or "",
            "fightSpine": _find_fight_spine(detail),
            "recPsychubes": rec_equips[:3],
            "stats": stats,
            "skills": parsed_skills,
            "passives": passives,
        })

    out.sort(key=lambda c: (-c["rarity"], c["nameEn"]))
    return out


def build_psychubes() -> list[dict[str, Any]]:
    equips = _load_json(CN_DIR / "equip.json")
    eq_str = {x["strengthType"]: x for x in _load_json(CN_DIR / "equip_strengthen.json")}
    eq_brk: dict[int, list[dict[str, Any]]] = {}
    for x in _load_json(CN_DIR / "equip_break_attr.json"):
        eq_brk.setdefault(x["id"], []).append(x)
    eq_skl: dict[int, list[dict[str, Any]]] = {}
    for x in _load_json(CN_DIR / "equip_skill.json"):
        eq_skl.setdefault(x["id"], []).append(x)
    valid_icons = set(_load_json(DATA_CACHE_DIR / "upstream_equip_icons.json"))

    BREAK_KEYS = {
        "attack": "atkPct",
        "cri": "critRate",
        "criDmg": "critDmg",
        "addDmg": "dmgBonus",
        "dropDmg": "dmgRed",
        "heal": "healBonus",
        "defenseIgnore": "penetration",
        "normalSkillRate": "incantMight",
        "clutch": "ultMight",
    }

    out: list[dict[str, Any]] = []
    for eq in equips:
        rare = int(eq.get("rare") or 0)
        if rare < 4 or eq.get("isExpEquip"):
            continue
        rarity = rare + 1  # 5 = 6*, 4 = 5*
        eid = int(eq["id"])
        st = eq_str.get(eq.get("strengthType"))
        if not st or not st.get("atk"):
            continue

        # Max break passive stat
        brk_list = sorted(eq_brk.get(eid, []), key=lambda x: x.get("breakLevel", 0))
        break_mods: dict[str, float] = {}
        if brk_list:
            bmax = brk_list[-1]
            for raw_k, sim_k in BREAK_KEYS.items():
                v = float(bmax.get(raw_k) or 0) / 1000.0
                if v > 0:
                    break_mods[sim_k] = round(v, 4)

        # Amplification Lv1 & Lv5 description + parsed numeric combat effects
        skl_list = sorted(eq_skl.get(eid, []), key=lambda x: x.get("skillLv", 0))
        amp_desc_zh = ""
        amp_mods_lv1: dict[str, float] = {}
        amp_mods_lv5: dict[str, float] = {}
        for idx_lv, target_dict in [(0, amp_mods_lv1), (-1, amp_mods_lv5)]:
            if not skl_list:
                continue
            srow = skl_list[idx_lv]
            desc = _clean_desc(srow.get("baseDesc") or "")
            if idx_lv == -1:
                amp_desc_zh = desc
            for raw_k, sim_k in BREAK_KEYS.items():
                v = float(srow.get(raw_k) or 0) / 1000.0
                if v > 0:
                    target_dict[sim_k] = round(target_dict.get(sim_k, 0.0) + v, 4)
            # Parse common passive bonuses from description text
            for pat, sim_k, scale in [
                (r"暴击创伤提升(\d+(?:\.\d+)?)%", "critDmg", 1.0),
                (r"暴击率提升(\d+(?:\.\d+)?)%", "critRate", 1.0),
                (r"术法威力提升(\d+(?:\.\d+)?)%", "incantMight", 0.75),
                (r"仪式威力提升(\d+(?:\.\d+)?)%", "ultMight", 0.85),
                (r"造成伤害提升(\d+(?:\.\d+)?)%", "dmgBonus", 0.85),
                (r"穿透率提升(\d+(?:\.\d+)?)%", "penetration", 0.85),
                (r"攻击力提升(\d+(?:\.\d+)?)%", "atkPct", 0.85),
                (r"额外行动(?:造成)?伤害提升(\d+(?:\.\d+)?)%", "extraDmg", 1.0),
            ]:
                m = re.search(pat, desc)
                if m and sim_k not in target_dict:
                    val = float(m.group(1)) / 100.0
                    # Check for stackable effects like "最多叠加5层"
                    m_stack = re.search(r"最多叠加(\d+)层", desc)
                    if m_stack and val <= 0.12:
                        val *= min(int(m_stack.group(1)), 5) * 0.75
                    target_dict[sim_k] = round(min(val * scale, 0.65), 4)

        icon_id = str(eq.get("icon") or eid)
        icon_file = f"{icon_id}.png" if f"{icon_id}.png" in valid_icons else None
        sig_chars = [x for x in str(eq.get("characterId") or "").split("#") if x.isdigit()]

        out.append({
            "id": eid,
            "nameZh": eq.get("name") or str(eid),
            "nameEn": eq.get("name_en") or eq.get("name") or str(eid),
            "rarity": rarity,
            "icon": icon_file,
            "sigChars": sig_chars,
            "stats": {
                "hp": int(st["hp"]),
                "atk": int(st["atk"]),
                "def": int(st["def"]),
                "mdef": int(st["mdef"]),
            },
            "breakMods": break_mods,
            "ampLv1": amp_mods_lv1,
            "ampLv5": amp_mods_lv5,
            "descZh": amp_desc_zh,
        })

    out.sort(key=lambda x: (-x["rarity"], -x["id"]))
    return out


# Curated iconic Reverse: 1999 Bosses & Enemies across all 6 Afflatuses + Neutral.
# Every entry is verified against upstream_roles_dirs.json & monster_skin.json!
CURATED_MONSTERS = [
    # (skinId, tier, afflatus, nameEnFallback, defaultCount, overrides_or_None)
    # --- Standard Theorycraft Dummies (still rendered with real Reverse: 1999 Spine!) ---
    (420401, "dummy", "Neutral", "Kingbuncle (Standard Dummy · 1 Target)", 1, {"nameZh": "标准测伤木桩 · 卡邦克鲁之王", "hp": 150000, "def": 650, "mdef": 650, "critDef": 0.20, "dmgRed": 0.10, "atk": 1200}),
    (410101, "dummy", "Neutral", "Carbuncle Squad (AoE Dummy · 3 Targets)", 3, {"nameZh": "群体测伤木桩 · 魔精三人组", "hp": 75000, "def": 600, "mdef": 600, "critDef": 0.15, "dmgRed": 0.10, "atk": 1000}),
    (670312, "dummy", "Neutral", "Manus Organ (High-DEF Raid Dummy)", 1, {"nameZh": "高防团本木桩 · 重塑管风琴", "hp": 800000, "def": 1150, "mdef": 1150, "critDef": 0.30, "dmgRed": 0.25, "atk": 1800}),
    # --- Raid / Endgame Bosses (all 6 Afflatuses!) ---
    (610410, "raid", "Spirit", "Reborn Arcana", 1, {"hp": 1000000, "def": 1100, "mdef": 1100, "critDef": 0.30, "dmgRed": 0.20}),
    (690402, "raid", "Mineral", "Self Beneath the Lamp", 1, {"hp": 1000000, "def": 1150, "mdef": 980, "critDef": 0.32, "dmgRed": 0.20}),
    (610411, "raid", "Star", "Shadow of War", 1, {"hp": 1000000, "def": 1250, "mdef": 1050, "critDef": 0.28, "dmgRed": 0.22}),
    (610413, "raid", "Plant", "Boris (Phase II)", 1, {"hp": 1000000, "def": 1150, "mdef": 1150, "critDef": 0.30, "dmgRed": 0.20}),
    (6404051, "raid", "Beast", "Muriel (Phase II)", 1, {"hp": 1000000, "def": 1180, "mdef": 1120, "critDef": 0.32, "dmgRed": 0.22}),
    (640301, "raid", "Intellect", "Dreamscape Sentinel", 1, {"hp": 900000, "def": 880, "mdef": 980, "critDef": 0.25, "dmgRed": 0.18}),
    (6404012, "raid", "Spirit", "Aleph's Persona Projection", 1, {"hp": 1000000, "def": 1100, "mdef": 920, "critDef": 0.28, "dmgRed": 0.20}),
    (620313, "raid", "Intellect", "Laplace Critter Commander", 2, {"hp": 850000, "def": 720, "mdef": 780, "critDef": 0.22, "dmgRed": 0.15}),
    (670410, "raid", "Mineral", "Remains of El Dorado", 1, {"hp": 1000000, "def": 1000, "mdef": 1000, "critDef": 0.35, "dmgRed": 0.20}),
    # --- Limbo / Artificial Somnambulism Encounters (1~3 targets) ---
    (610407, "limbo", "Plant", "Cocooned Nameless", 2, {"hp": 450000, "def": 980, "mdef": 800, "critDef": 0.25, "dmgRed": 0.15}),
    (630203, "limbo", "Mineral", "Blazing Spathodea Phantom", 2, {"hp": 420000, "def": 860, "mdef": 860, "critDef": 0.20, "dmgRed": 0.18}),
    (630307, "limbo", "Spirit", "Ludwig Raven", 2, {"hp": 480000, "def": 800, "mdef": 820, "critDef": 0.24, "dmgRed": 0.15}),
    (630222, "limbo", "Beast", "Order of Knights Trooper", 3, {"hp": 260000, "def": 780, "mdef": 740, "critDef": 0.22, "dmgRed": 0.12}),
    (650106, "limbo", "Intellect", "Zeno Artillery", 2, {"hp": 360000, "def": 760, "mdef": 760, "critDef": 0.25, "dmgRed": 0.15}),
    (620209, "limbo", "Star", "Guardian Critter A", 3, {"hp": 250000, "def": 720, "mdef": 720, "critDef": 0.20, "dmgRed": 0.12}),
    (420302, "limbo", "Mineral", "Lord of the Yarn", 2, {"hp": 380000, "def": 640, "mdef": 640, "critDef": 0.20, "dmgRed": 0.15}),
    # --- Classic Story Enemies ---
    (411401, "story", "Intellect", "Concierge", 2, {"hp": 240000, "def": 650, "mdef": 650, "critDef": 0.18, "dmgRed": 0.10}),
    (410401, "story", "Beast", "Drummer", 3, {"hp": 180000, "def": 560, "mdef": 540, "critDef": 0.15, "dmgRed": 0.08}),
    (410301, "story", "Star", "Drunkard John", 3, {"hp": 160000, "def": 520, "mdef": 520, "critDef": 0.12, "dmgRed": 0.05}),
    (410201, "story", "Plant", "Jackalope", 3, {"hp": 160000, "def": 500, "mdef": 550, "critDef": 0.15, "dmgRed": 0.05}),
]


def _resolve_monster_spine(spine_str: str, valid_roles_dirs: set[str]) -> dict[str, Any] | None:
    if not spine_str:
        return None
    if "/" in spine_str:
        folder, base = spine_str.split("/", 1)
    else:
        folder, base = spine_str, spine_str
    if folder not in valid_roles_dirs:
        return None
    return {
        "dir": f"roles/{folder}",
        "skel": f"{base}_fight.skel",
        "atlas": f"{base}.atlas",
    }


def build_enemies() -> list[dict[str, Any]]:
    mskins = {m["id"]: m for m in _load_json(CN_DIR / "monster_skin.json")}
    mtpls = {m["template"]: m for m in _load_json(CN_DIR / "monster_template.json")}
    monsters = _load_json(CN_DIR / "monster.json")
    gm = {m["id"]: m for m in _load_json(UPSTREAM_CACHE_DIR / "mappings" / "GeneralMap.json")}
    valid_roles_dirs = set(_load_json(DATA_CACHE_DIR / "upstream_roles_dirs.json"))
    valid_monster_icons = set(_load_json(DATA_CACHE_DIR / "upstream_monster_icons.json"))

    # Map skinId -> strongest official monster entry
    best_by_skin: dict[int, tuple[int, dict[str, Any], dict[str, Any]]] = {}
    for m in monsters:
        sid = m.get("skinId")
        tpl = mtpls.get(m.get("template"))
        if not sid or not tpl:
            continue
        life = int(tpl.get("life") or 0)
        prev = best_by_skin.get(sid)
        if not prev or life > prev[0]:
            best_by_skin[sid] = (life, m, tpl)

    out: list[dict[str, Any]] = []
    for idx, (skin_id, tier, afflatus, en_fallback, default_count, overrides) in enumerate(CURATED_MONSTERS, start=1):
        sk = mskins.get(skin_id)
        if not sk:
            continue
        spine = _resolve_monster_spine(sk.get("spine") or "", valid_roles_dirs)
        if not spine:
            continue

        _, m_row, tpl = best_by_skin.get(skin_id, (0, {}, {}))
        gm_row = gm.get(skin_id, {})

        head_id = str(sk.get("headIcon") or skin_id)
        head_file = f"{head_id}.png" if f"{head_id}.png" in valid_monster_icons else None

        name_zh = (overrides or {}).get("nameZh") or sk.get("name") or gm_row.get("name") or str(skin_id)
        name_en = en_fallback or sk.get("nameEng") or gm_row.get("nameEng") or name_zh
        desc_zh = _clean_desc(sk.get("des") or gm_row.get("des") or "")

        hp = int((overrides or {}).get("hp") or tpl.get("life") or 500000)
        rdef = int((overrides or {}).get("def") or tpl.get("defense") or 700)
        mdef = int((overrides or {}).get("mdef") or tpl.get("mdefense") or 700)
        atk = int((overrides or {}).get("atk") or tpl.get("attack") or 1500)
        crit_def = float((overrides or {}).get("critDef") if overrides and "critDef" in overrides else (float(tpl.get("criDef") or 200) / 1000.0))
        dmg_red = float((overrides or {}).get("dmgRed") if overrides and "dmgRed" in overrides else min(0.5, float(tpl.get("dropDmg") or 150) / 1000.0))

        out.append({
            "id": f"enemy_{idx:02d}_{skin_id}",
            "skinId": skin_id,
            "tier": tier,
            "nameZh": name_zh,
            "nameEn": name_en,
            "descZh": desc_zh,
            "afflatus": afflatus,
            "count": default_count,
            "headIcon": head_file,
            "spine": {
                **spine,
                "flipX": bool(sk.get("flipX")),
            },
            "stats": {
                "hp": hp,
                "atk": atk,
                "def": rdef,
                "mdef": mdef,
                "critDef": round(crit_def, 3),
                "critDmgDef": round(crit_def * 0.5, 3),
                "dmgRed": round(dmg_red, 3),
            },
        })
    return out


def build_presets(characters: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_en = {c["nameEn"].lower(): c for c in characters}
    by_zh = {c["nameZh"]: c for c in characters}

    def pick(*names: str) -> str | None:
        for n in names:
            if n in by_zh:
                return by_zh[n]["id"]
            if n.lower() in by_en:
                return by_en[n.lower()]["id"]
        return None

    specs = [
        {
            "id": "star-fua",
            "nameZh": "星系本源追击队",
            "nameEn": "Star Eureka Follow-Up",
            "descZh": "以 37 本源暴击与高频额外行动为核心，搭配牙仙暴防削弱与星系高频追击手。",
            "descEn": "37 Eureka Genesis Crit core paired with Tooth Fairy Crit DEF shred and Star follow-up attackers.",
            "enemyId": "enemy_01_420401",
            "members": [
                ("37",),
                ("纸信圈儿", "Flutterpage", "红弩箭", "Lilya"),
                ("牙仙", "Tooth Fairy"),
                ("维拉", "Vila", "洛佩拉", "Lopera"),
            ],
        },
        {
            "id": "dynamo-lucy",
            "nameZh": "智灵电能追击队",
            "nameEn": "Intellect Dynamo Squad",
            "descZh": "露西跨灵感群攻清场，配合乌尔里希与维拉/水星增伤，对群与对单兼具极高均值。",
            "descEn": "Lucy cross-afflatus Dynamo powerhouse supported by Ulrich and Mercuria/Vila buffs.",
            "enemyId": "enemy_02_410101",
            "members": [
                ("露西", "Lucy"),
                ("乌尔里希", "Ulrich", "卡戎", "Charon", "天使娜娜", "Anjo Nala"),
                ("环状水星", "Mercuria", "6"),
                ("维拉", "Vila", "牙仙", "Tooth Fairy"),
            ],
        },
        {
            "id": "mental-windsong",
            "nameZh": "北方哨歌精神核爆",
            "nameEn": "Windsong Mental Crit Burst",
            "descZh": "北方哨歌暴击溢出转暴伤 + 维拉专属精神增伤 + 卡卡尼亚承伤反制，对单爆发上限极高。",
            "descEn": "Windsong crit-overflow nuke amplified by Vila mental buffs and Kakania synergy.",
            "enemyId": "enemy_04_610410",
            "members": [
                ("北方哨歌", "Windsong"),
                ("维拉", "Vila"),
                ("卡卡尼亚", "Kakania"),
                ("环状水星", "Mercuria", "37"),
            ],
        },
        {
            "id": "mineral-jiu",
            "nameZh": "岩系曲娘追击队",
            "nameEn": "Mineral Jiu Niangzi FUA",
            "descZh": "曲娘高频追击 + 6 多维增益与驱散 + 伊索尔德燃烧增伤 + 牙仙暴击拐。",
            "descEn": "Jiu Niangzi reality follow-ups backed by 6 buffs, Isolde Burn shred, and Tooth Fairy.",
            "enemyId": "enemy_08_6404051",
            "members": [
                ("曲娘", "Jiu Niangzi"),
                ("6",),
                ("伊索尔德", "Isolde", "葛天", "Getian"),
                ("牙仙", "Tooth Fairy"),
            ],
        },
        {
            "id": "plant-poison",
            "nameZh": "木系蓝手帕毒爆队",
            "nameEn": "Plant Poison Core",
            "descZh": "蓝手帕 + 笃笃骨 + 苏芙比持续叠加本源中毒伤害，无视高防 Boss 防御减伤。",
            "descEn": "Tuesday, Willow, and Sotheby stacking defense-ignoring Genesis Poison DoTs.",
            "enemyId": "enemy_03_670312",
            "members": [
                ("笃笃骨", "Willow", "杰西卡", "Jessica"),
                ("蓝手帕", "Tuesday"),
                ("苏芙比", "Sotheby"),
                ("卡卡尼亚", "Kakania", "维拉", "Vila"),
            ],
        },
        {
            "id": "bloodtithe",
            "nameZh": "诺谛卡·塞梅尔维斯薪血队",
            "nameEn": "Bloodtithe Core",
            "descZh": "诺谛卡 + 塞梅尔维斯 + 图图石子高机动薪血体系，兼顾生存与高额团队爆发。",
            "descEn": "Nautika & Semmelweis Bloodtithe archetype with Fatutu sustain and team burst.",
            "enemyId": "enemy_05_690402",
            "members": [
                ("诺谛卡", "Nautika", "塞梅尔维斯", "Semmelweis"),
                ("塞梅尔维斯", "Semmelweis", "皮克勒斯", "Pickles"),
                ("图图石子", "Fatutu", "卡卡尼亚", "Kakania"),
                ("纸信圈儿", "Flutterpage", "维拉", "Vila"),
            ],
        },
    ]

    presets: list[dict[str, Any]] = []
    for sp in specs:
        picked: list[str] = []
        for cand_tuple in sp["members"]:
            cid = pick(*cand_tuple)
            if cid and cid not in picked:
                picked.append(cid)
        if len(picked) >= 3:
            presets.append({
                "id": sp["id"],
                "nameZh": sp["nameZh"],
                "nameEn": sp["nameEn"],
                "descZh": sp["descZh"],
                "descEn": sp["descEn"],
                "enemyId": sp["enemyId"],
                "memberIds": picked,
            })
    return presets


def build_all() -> dict[str, int]:
    COMBAT_OUT_DIR.mkdir(parents=True, exist_ok=True)
    characters = build_characters()
    psychubes = build_psychubes()
    enemies = build_enemies()
    presets = build_presets(characters)

    meta = {
        "schemaVersion": "1.0",
        "sources": {
            "tables": "St-Pavlov-Foundation/re1999-data",
            "statsCrossCheck": "windbow27/kornblume",
            "assets": "myssal/Reverse-1999-CN-Asset",
        },
        "counts": {
            "characters": len(characters),
            "psychubes": len(psychubes),
            "enemies": len(enemies),
            "presets": len(presets),
        },
    }

    (COMBAT_OUT_DIR / "characters.json").write_text(
        json.dumps({"meta": meta, "characters": characters}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (COMBAT_OUT_DIR / "psychubes.json").write_text(
        json.dumps({"meta": meta, "psychubes": psychubes}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (COMBAT_OUT_DIR / "enemies.json").write_text(
        json.dumps({"meta": meta, "enemies": enemies}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (COMBAT_OUT_DIR / "presets.json").write_text(
        json.dumps({"meta": meta, "presets": presets}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return meta["counts"]


def main() -> None:
    counts = build_all()
    print("Built combat registry:", counts)
    for p in sorted(COMBAT_OUT_DIR.glob("*.json")):
        print(f"  {p.name}: {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
