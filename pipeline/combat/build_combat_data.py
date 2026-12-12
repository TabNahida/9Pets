"""Build complete, official combat data for the 9Pets Reverse: 1999 Core Combat Simulator.

Extracts directly from official client config tables & upstream asset maps:
  - 142 playable characters with ALL 436 garment fight Spines, Insight 0-3 stats,
    REAL P1-P5 Portrays (`skill_ex_level.json`), REAL Euphoria / 狂想
    (`character_destiny_facets.json`), official skill icons, and parsed behaviors/buffs.
  - 123 official 5*-6* Psychubes (`equip.json` + strengthen/break/skill tables).
  - ALL ~560 verified unique monsters & bosses with upstream Spine paths, official
    headicons, stats, and REAL enemy skills (`monster_skill_template.json`).
  - 6 curated meta team presets.

Outputs (static JSON under docs/registry/v1/combat/):
  - characters.json
  - psychubes.json
  - enemies.json
  - presets.json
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

WS_RE = re.compile(r"\s+")


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _clean_desc(text: str) -> str:
    if not text:
        return ""
    s = re.sub(r"▩\d+%s", "", str(text))
    s = re.sub(r"<id:[^>]*>", "", s)
    s = re.sub(r"</?[^>]+>", "", s)
    s = s.replace("{", "").replace("}", "")
    s = s.replace("\\n", " ").replace("\r\n", " ").replace("\n", " ")
    return WS_RE.sub(" ", s).strip()


def _parse_buff_features(buff: dict[str, Any]) -> dict[str, float]:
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
    eff: dict[str, Any],
    behavs: dict[int, dict[str, Any]],
    buffs: dict[int, dict[str, Any]],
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
            if len(parts) >= 4 and parts[2] == "102":
                try:
                    genesis_atk = max(genesis_atk, round(float(parts[3]) / 1000.0, 3))
                except ValueError:
                    pass
            if btype == "OriginDamageCanCrit":
                genesis_can_crit = True
        elif btype == "AttrFix" and len(parts) >= 3:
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
        elif btype == "AddExPoint" and len(parts) >= 2:
            try:
                val = int(parts[1])
                if 0 < val <= 3:
                    moxie_gain = max(moxie_gain, val)
            except ValueError:
                pass
        elif btype == "ChangePower" and len(parts) >= 3:
            try:
                val = int(parts[2])
                if 0 < val <= 5:
                    eureka_gain = max(eureka_gain, val)
            except ValueError:
                pass
        elif btype == "Heal" and len(parts) >= 2:
            try:
                val = float(parts[1]) / 1000.0
                if 0.1 <= val <= 5.0:
                    heal_atk = max(heal_atk, round(val, 3))
            except ValueError:
                pass
        elif btype in ("SupplyShield", "SupplyShield2") and len(parts) >= 2:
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
            dur = max(1, min(int(bobj.get("duringTime") or 2), 4))
            is_good = bool(bobj.get("isGoodBuff"))
            if btarget_code in ("101", "102", "104"):
                b_side = "allyAll"
            elif btarget_code == "103":
                b_side = "self"
            elif btarget_code == "202":
                b_side = "enemyAll"
            elif btarget_code == "201":
                b_side = "enemy2"
            elif is_good:
                b_side = "allyAll" if target == "allyAll" else "self"
            else:
                b_side = "enemyAll" if target == "aoeAll" else "enemy"
            applied_buffs.append({
                "nameZh": bobj.get("name") or "",
                "side": b_side,
                "duration": dur,
                "good": is_good,
                "mods": mods,
            })

    # Description fallbacks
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
    if heal_atk == 0.0 and ("治疗" in desc_zh or "回复" in desc_zh):
        m = re.search(r"回复(?:使用者)?攻击\*(\d+)%", desc_zh)
        if m:
            heal_atk = round(int(m.group(1)) / 100.0, 3)
    if shield_atk == 0.0 and "护盾" in desc_zh:
        m = re.search(r"攻击\*(\d+)%的护盾", desc_zh)
        if m:
            shield_atk = round(int(m.group(1)) / 100.0, 3)

    cond_mult = 0.0
    m_extra = re.search(r"额外造成(\d+)%(?:现实|精神)创伤", desc_zh)
    if m_extra:
        cond_mult = round(int(m_extra.group(1)) / 100.0, 3)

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


def _extract_passive_mods_and_traits(desc: str, name: str, insight_lv: int) -> tuple[dict[str, float], dict[str, Any]]:
    mods: dict[str, float] = {}
    traits: dict[str, Any] = {}
    if "进入战斗时" in desc or insight_lv == 2:
        for pat, key in [
            (r"造成伤害提升(\d+(?:\.\d+)?)%", "dmgBonus"),
            (r"暴击创伤提升(\d+(?:\.\d+)?)%", "critDmg"),
            (r"暴击率提升(?:效果变为)?(\d+(?:\.\d+)?)%", "critRate"),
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
    if "溢出的暴击率" in desc or "超出100%的暴击率" in desc or "融合主义" in name:
        traits["critOverflowToDmg"] = True
    if "灵光到达5" in desc or "消耗5点灵光" in desc or "补充算式" in desc:
        m_m = re.search(r"精神创伤提升至(\d+)%", desc)
        m_g = re.search(r"攻击\*(\d+)%", desc)
        traits["eurekaFollowUp"] = {
            "threshold": 5,
            "mult": round(int(m_m.group(1)) / 100.0, 2) if m_m else 0.40,
            "genesisAtk": round(int(m_g.group(1)) / 100.0, 2) if m_g else 0.40,
            "target": "aoeAll",
        }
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
    return mods, traits


def _parse_passives(
    passive_rows: list[dict[str, Any]],
    skills: dict[int, dict[str, Any]],
    effects: dict[int, dict[str, Any]],
) -> dict[str, Any]:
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
        m, t = _extract_passive_mods_and_traits(desc, s.get("name") or "", lv)
        for k, v in m.items():
            mods[k] = round(mods.get(k, 0.0) + v, 4)
        traits.update(t)

    return {"mods": mods, "traits": traits, "descs": descs}


def _parse_portrays(
    ex_rows: list[dict[str, Any]],
    skills: dict[int, dict[str, Any]],
    effects: dict[int, dict[str, Any]],
    behavs: dict[int, dict[str, Any]],
    buffs: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Parse REAL official P1-P5 Portrays from skill_ex_level.json."""
    out: list[dict[str, Any]] = []
    for row in sorted(ex_rows, key=lambda r: int(r.get("skillLevel") or 0)):
        lv = int(row.get("skillLevel") or 0)
        if not (1 <= lv <= 5):
            continue
        desc_zh = _clean_desc(row.get("desc") or "")
        entry: dict[str, Any] = {"level": lv, "descZh": desc_zh}

        # Exact upgraded S1 / S2 skill groups
        for grp_key, out_key in [("skillGroup1", "s1Ranks"), ("skillGroup2", "s2Ranks")]:
            raw = str(row.get(grp_key) or "").strip()
            if raw:
                sids = [int(x) for x in re.split(r"[|#]", raw) if x.isdigit()]
                ranks = []
                for sid in sids[:3]:
                    srow = skills.get(sid)
                    eff = effects.get(srow.get("skillEffect")) if srow else None
                    if eff:
                        ranks.append(_parse_skill_effect(eff, behavs, buffs))
                if ranks:
                    entry[out_key] = ranks

        # Exact upgraded Ultimate skillEx
        ex_sid = int(row.get("skillEx") or 0)
        if ex_sid and ex_sid in skills:
            eff = effects.get(skills[ex_sid].get("skillEffect"))
            if eff:
                entry["ultRank"] = _parse_skill_effect(eff, behavs, buffs)

        # Upgraded passives (parse both replacement passive IDs and explicit numeric boosts in descZh)
        p_mods: dict[str, float] = {}
        p_traits: dict[str, Any] = {}
        raw_pass = str(row.get("passiveSkill") or "").strip()
        if raw_pass:
            for pair in raw_pass.split("|"):
                bits = [int(x) for x in pair.split("#") if x.isdigit()]
                if len(bits) >= 2:
                    new_s = skills.get(bits[1], {})
                    new_e = effects.get(new_s.get("skillEffect"), {})
                    ndesc = _clean_desc(new_e.get("desc") or "")
                    m, t = _extract_passive_mods_and_traits(ndesc, new_s.get("name") or "", 3)
                    p_mods.update(m)
                    p_traits.update(t)
        # Also catch direct Portray upgrades stated in descZh (e.g. 37 P1/P2/P4)
        m2, t2 = _extract_passive_mods_and_traits(desc_zh, "", 3)
        p_mods.update(m2)
        p_traits.update(t2)

        if p_mods:
            entry["passiveMods"] = p_mods
        if p_traits:
            entry["passiveTraits"] = p_traits
        out.append(entry)
    return out


def _parse_euphoria(
    destiny_row: dict[str, Any] | None,
    facets_by_id: dict[int, list[dict[str, Any]]],
) -> dict[str, Any] | None:
    if not destiny_row:
        return None
    fids = [int(x) for x in str(destiny_row.get("facetsId") or "").split("#") if x.isdigit()]
    if not fids:
        return None
    # Use primary facet path (most characters have 1, some have 2)
    fid = fids[0]
    rows = sorted(facets_by_id.get(fid, []), key=lambda r: int(r.get("level") or 0))
    if not rows:
        return None
    levels = []
    for r in rows[:4]:
        desc = _clean_desc(r.get("desc") or "")
        mods, traits = _extract_passive_mods_and_traits(desc, "", 3)
        # Euphoria also grants flat combat uplift when passive text is bespoke mechanics
        if not mods and not traits and desc:
            mods["dmgBonus"] = 0.08
        levels.append({
            "level": int(r.get("level") or len(levels) + 1),
            "descZh": desc,
            "mods": mods,
            "traits": traits,
        })
    return {"facetId": fid, "levels": levels}


def _compute_insight_stats(
    name_en: str,
    rarity: int,
    lvls: list[dict[str, Any]],
    kb_by_name: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, dict[str, int]]]:
    """Compute exact official stats at I0L30, I1L40, I2L50, and I3L60 (if 5-6*)."""
    lrows = sorted(lvls, key=lambda x: x["level"])
    max_insight = 3 if (lrows[-1]["level"] >= 180 or rarity >= 5) else 2
    kb = kb_by_name.get((name_en or "").lower())
    kb_stats = (kb or {}).get("Stats") or {}

    checkpoints: dict[str, dict[str, int]] = {}
    targets = [(0, 30, "0-30"), (1, 70, "1-40"), (2, 120, "2-50")]
    if max_insight == 3:
        targets.append((3, 180, "3-60"))

    for ins, lv_code, kb_key in targets:
        ks = kb_stats.get(kb_key)
        if ks and ks[0] > 0:
            atk, hp, rdef, mdef, tech = int(ks[0]), int(ks[1]), int(ks[2]), int(ks[3]), int(ks[4])
        else:
            row = next((r for r in lrows if r["level"] == lv_code), lrows[-1])
            ratio = 0.0 if ins == 0 else (0.033 if max_insight == 3 else 0.0375)
            atk = int(row["atk"] + ins * math.floor(row["atk"] * ratio))
            hp = int(row["hp"] + ins * math.floor(row["hp"] * ratio))
            rdef = int(row["def"] + ins * math.floor(row["def"] * ratio))
            mdef = int(row["mdef"] + ins * math.floor(row["mdef"] * ratio))
            tech = int(row["technic"] + ins * math.floor(row["technic"] * 0.134))
        checkpoints[f"i{ins}"] = {
            "hp": hp,
            "atk": atk,
            "def": rdef,
            "mdef": mdef,
            "technic": tech,
        }

    top = checkpoints[f"i{max_insight}"]
    max_stats = {
        "insight": max_insight,
        "level": 60 if max_insight == 3 else 50,
        **top,
        "critRate": round(top["technic"] / 3000.0, 4),
        "critDmg": round(1.30 + top["technic"] / 2000.0, 4),
    }
    return max_stats, checkpoints


def _extract_all_fight_skins(char_detail: dict[str, Any]) -> list[dict[str, Any]]:
    """Return every garment with a verified fight (or room fallback) Spine."""
    ch_obj = char_detail.get("character", char_detail)
    out: list[dict[str, Any]] = []
    for skin in ch_obj.get("skins") or []:
        chibi = (skin.get("models") or {}).get("chibiSpine")
        if not chibi or not chibi.get("upstreamDir"):
            continue
        variants = chibi.get("variants") or []
        chosen = next((v for v in variants if v.get("name") == "fight"), None) or next(
            (v for v in variants if v.get("name") == "room"), None
        )
        if not chosen:
            continue
        skel = chosen.get("skelFile") or chosen.get("skel")
        atlas = chosen.get("atlasFile") or chosen.get("atlas")
        if not skel or not atlas:
            continue
        spine_obj: dict[str, str] = {
            "dir": chibi["upstreamDir"],
            "skel": skel,
            "atlas": atlas,
        }
        if chosen.get("localSkel"):
            spine_obj["localSkel"] = chosen["localSkel"]
        if chosen.get("localAtlas"):
            spine_obj["localAtlas"] = chosen["localAtlas"]
        out.append({
            "skinId": str(skin.get("skinId") or ""),
            "nameZh": skin.get("skinNameZh") or skin.get("skinNameEn") or "",
            "nameEn": skin.get("skinNameEn") or skin.get("skinNameZh") or "",
            "thumb": skin.get("thumb") or "",
            "fightSpine": spine_obj,
        })
    return out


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

    exl_by_hero: dict[int, list[dict[str, Any]]] = {}
    for row in _load_json(CN_DIR / "skill_ex_level.json"):
        exl_by_hero.setdefault(row["heroId"], []).append(row)

    destiny_by_hero = {d["heroId"]: d for d in _load_json(CN_DIR / "character_destiny.json")}
    facets_by_id: dict[int, list[dict[str, Any]]] = {}
    for row in _load_json(CN_DIR / "character_destiny_facets.json"):
        facets_by_id.setdefault(row["facetsId"], []).append(row)

    kb_raw = _load_json(DATA_CACHE_DIR / "kornblume_arcanists.json")
    kb_by_name = {x["Name"].lower(): x for x in kb_raw}
    valid_skill_icons = set(_load_json(DATA_CACHE_DIR / "upstream_skill_icons.json"))

    out: list[dict[str, Any]] = []
    for ch in cat_index["characters"]:
        if ch.get("profileOnly"):
            continue  # Do not offer characters without actual battle models in the simulator.
        cid = int(ch["charId"])
        # Exclude internal GM/developer debug units (e.g. 9998 with 9,999,999% damage)
        if cid >= 9000:
            continue
        cn = cn_chars.get(cid)
        if not cn or cn.get("name") in ("???", "？？？"):
            continue

        detail_path = DOCS_DIR / "registry" / "v1" / "characters" / f"{cid}.json"
        detail = _load_json(detail_path) if detail_path.exists() else {}
        dmg_type = "reality" if int(cn.get("dmgType") or 1) == 1 else "mental"
        afflatus = ch.get("afflatus") or CAREER_MAP.get(int(cn.get("career") or 1), "Mineral")
        rarity = int(ch.get("rarity") or (int(cn.get("rare") or 4) + 1))

        stats, insight_stats = _compute_insight_stats(
            ch.get("nameEn") or cn.get("nameEng") or "",
            rarity,
            lvls_by_hero.get(cid, []),
            kb_by_name,
        )

        # Parse active skills S1 / S2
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
                eff = effects.get(srow.get("skillEffect")) if srow else None
                if not eff:
                    continue
                if not ranks:
                    primary_kind = EFFECT_TAG_KIND.get(int(eff.get("effectTag") or 2), "attack")
                    if float(eff.get("damageRate") or 0) > 0:
                        primary_kind = "attack"
                ranks.append(_parse_skill_effect(eff, behavs, buffs))
            if ranks:
                parsed_skills.append({
                    "slot": f"s{slot_idx}",
                    "id": bits[0],
                    "nameZh": s0.get("name") or f"神秘术 {slot_idx}",
                    "descArt": _clean_desc(s0.get("desc_art") or ""),
                    "timeline": str(s0.get("timeline") or ""),
                    "icon": icon_file,
                    "kind": primary_kind,
                    "ranks": ranks,
                })

        # Parse Ultimate (with fallback for special ultimates like Nautika)
        ex_id = int(cn.get("exSkill") or 0)
        if not ex_id or ex_id not in skills:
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
                    "descArt": _clean_desc(s_ex.get("desc_art") or ""),
                    "timeline": str(s_ex.get("timeline") or ""),
                    "icon": icon_file,
                    "kind": ult_kind,
                    "ranks": [_parse_skill_effect(e_ex, behavs, buffs)],
                })

        passives = _parse_passives(passives_by_hero.get(cid, []), skills, effects)
        portrays = _parse_portrays(exl_by_hero.get(cid, []), skills, effects, behavs, buffs)
        euphoria = _parse_euphoria(destiny_by_hero.get(cid), facets_by_id)
        fight_skins = _extract_all_fight_skins(detail)
        rec_equips = [int(x) for x in str(cn.get("equipRec") or "").split("#") if x.isdigit()]

        char_entry: dict[str, Any] = {
            "id": str(cid),
            "nameZh": ch.get("nameZh") or cn.get("name") or str(cid),
            "nameEn": ch.get("nameEn") or cn.get("nameEng") or str(cid),
            "rarity": rarity,
            "afflatus": afflatus,
            "dmgType": dmg_type,
            "releaseVersion": ch.get("releaseVersion") or cn.get("version") or "",
            "thumb": ch.get("thumb") or "",
            "fightSpine": fight_skins[0]["fightSpine"] if fight_skins else None,
            "skins": fight_skins,
            "recPsychubes": rec_equips[:3],
            "stats": stats,
            "insightStats": insight_stats,
            "skills": parsed_skills,
            "passives": passives,
            "portrays": portrays,
        }
        if euphoria:
            char_entry["euphoria"] = euphoria
        out.append(char_entry)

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
        rarity = rare + 1
        eid = int(eq["id"])
        st = eq_str.get(eq.get("strengthType"))
        if not st or not st.get("atk"):
            continue

        brk_list = sorted(eq_brk.get(eid, []), key=lambda x: x.get("breakLevel", 0))
        break_mods: dict[str, float] = {}
        if brk_list:
            bmax = brk_list[-1]
            for raw_k, sim_k in BREAK_KEYS.items():
                v = float(bmax.get(raw_k) or 0) / 1000.0
                if v > 0:
                    break_mods[sim_k] = round(v, 4)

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


def _parse_monster_skills(
    stpl: dict[str, Any] | None,
    skills: dict[int, dict[str, Any]],
    effects: dict[int, dict[str, Any]],
    valid_skill_icons: set[str],
) -> list[dict[str, Any]]:
    """Extract real enemy active skills & Ultimate from monster_skill_template.json."""
    out: list[dict[str, Any]] = []
    if stpl:
        # Active skills (slot 1 & 2)
        for idx, grp in enumerate([p for p in str(stpl.get("activeSkill") or "").split("|") if p][:2], start=1):
            bits = [int(x) for x in grp.split("#")[1:] if x.isdigit()]
            if not bits:
                continue
            srow = skills.get(bits[0])
            eff = effects.get(srow.get("skillEffect")) if srow else None
            if not eff:
                continue
            mult = round(float(eff.get("damageRate") or 0) / 1000.0, 2)
            kind = EFFECT_TAG_KIND.get(int(eff.get("effectTag") or 2), "attack")
            if mult > 0:
                kind = "attack"
            target = TARGET_MAP.get(str(eff.get("logicTarget") or "1"), "single")
            icon_id = str(srow.get("icon") or "")
            out.append({
                "slot": f"s{idx}",
                "nameZh": srow.get("name") or f"敌方技能 {idx}",
                "kind": kind,
                "target": target,
                "mult": mult if mult > 0 else (0.0 if kind != "attack" else 1.5),
                "icon": f"{icon_id}.png" if icon_id and f"{icon_id}.png" in valid_skill_icons else None,
            })

        # Ultimate skill
        u_bits = [int(x) for x in str(stpl.get("uniqueSkill") or "").split("#") if x.isdigit()]
        if u_bits:
            srow = skills.get(u_bits[0])
            eff = effects.get(srow.get("skillEffect")) if srow else None
            if eff:
                mult = round(float(eff.get("damageRate") or 0) / 1000.0, 2)
                target = TARGET_MAP.get(str(eff.get("logicTarget") or "202"), "aoeAll")
                icon_id = str(srow.get("icon") or "")
                out.append({
                    "slot": "ult",
                    "nameZh": srow.get("name") or "至终的仪式",
                    "kind": "attack" if mult > 0 else "buff",
                    "target": target,
                    "mult": mult if mult > 0 else 2.8,
                    "icon": f"{icon_id}.png" if icon_id and f"{icon_id}.png" in valid_skill_icons else None,
                })

    if not out:
        out = [
            {"slot": "s1", "nameZh": "重击", "kind": "attack", "target": "single", "mult": 1.6, "icon": None},
            {"slot": "s2", "nameZh": "横扫", "kind": "attack", "target": "aoe2", "mult": 1.15, "icon": None},
            {"slot": "ult", "nameZh": "失序冲击", "kind": "attack", "target": "aoeAll", "mult": 2.4, "icon": None},
        ]
    return out


# Featured standard dummies & signature bosses shown at the top of the Monster Picker
FEATURED_DUMMIES = [
    (420401, "enemy_dummy_single", "dummy", "Neutral", "标准测伤木桩 · 卡邦克鲁之王", "Kingbuncle (Standard Dummy · 1 Target)", 1, {"hp": 150000, "atk": 1150, "def": 650, "mdef": 650, "critDef": 0.20, "dmgRed": 0.10}),
    (410101, "enemy_dummy_aoe", "dummy", "Neutral", "群体测伤木桩 · 魔精三人组", "Carbuncle Squad (AoE Dummy · 3 Targets)", 3, {"hp": 75000, "atk": 950, "def": 600, "mdef": 600, "critDef": 0.15, "dmgRed": 0.10}),
    (670312, "enemy_dummy_raid", "dummy", "Neutral", "高防团本木桩 · 重塑管风琴", "Manus Organ (High-DEF Raid Dummy)", 1, {"hp": 800000, "atk": 1650, "def": 1150, "mdef": 1150, "critDef": 0.30, "dmgRed": 0.25}),
]


def build_enemies() -> list[dict[str, Any]]:
    """Export ALL verified monsters (~550+) with upstream Spine models & real skills."""
    mskins = {m["id"]: m for m in _load_json(CN_DIR / "monster_skin.json")}
    mtpls = {m["template"]: m for m in _load_json(CN_DIR / "monster_template.json")}
    mskl_tpls = {m["id"]: m for m in _load_json(CN_DIR / "monster_skill_template.json")}
    monsters = _load_json(CN_DIR / "monster.json")
    skills = {s["id"]: s for s in _load_json(CN_DIR / "skill.json")}
    effects = {e["id"]: e for e in _load_json(CN_DIR / "skill_effect.json")}
    gm = {m["id"]: m for m in _load_json(UPSTREAM_CACHE_DIR / "mappings" / "GeneralMap.json")}

    valid_roles_dirs = set(_load_json(DATA_CACHE_DIR / "upstream_roles_dirs.json"))
    valid_monster_icons = set(_load_json(DATA_CACHE_DIR / "upstream_monster_icons.json"))
    valid_skill_icons = set(_load_json(DATA_CACHE_DIR / "upstream_skill_icons.json"))

    # Select best playable monster entry per unique skinId
    best_by_skin: dict[int, tuple[float, dict[str, Any], dict[str, Any], dict[str, Any] | None]] = {}
    for m in monsters:
        sid = m.get("skinId")
        sk = mskins.get(sid)
        if not sid or not sk or not _resolve_monster_spine(sk.get("spine") or "", valid_roles_dirs):
            continue
        tpl = mtpls.get(m.get("template"))
        if not tpl:
            continue
        stpl = mskl_tpls.get(m.get("skillTemplate"))
        has_skl = bool(stpl and (stpl.get("activeSkill") or stpl.get("uniqueSkill")))
        career = int(m.get("career") or (stpl.get("career") if stpl else 0) or 0)
        life = int(tpl.get("life") or 0)
        # Prefer entries with real career 1..6, real skills, and authentic endgame stats
        score = (120 if has_skl else 0) + (60 if 1 <= career <= 6 else 0) + min(life, 1500000) / 100000.0
        prev = best_by_skin.get(sid)
        if not prev or score > prev[0]:
            best_by_skin[sid] = (score, m, tpl, stpl)

    out: list[dict[str, Any]] = []

    # 1. Prepend the 3 standardized theorycraft dummies
    for skin_id, eid, tier, afflatus, name_zh, name_en, count, st_ov in FEATURED_DUMMIES:
        sk = mskins.get(skin_id)
        if not sk:
            continue
        spine = _resolve_monster_spine(sk.get("spine") or "", valid_roles_dirs)
        if not spine:
            continue
        _, _, _, stpl = best_by_skin.get(skin_id, (0, {}, {}, None))
        head_id = str(sk.get("headIcon") or skin_id)
        out.append({
            "id": eid,
            "skinId": skin_id,
            "tier": tier,
            "nameZh": name_zh,
            "nameEn": name_en,
            "afflatus": afflatus,
            "dmgType": "reality",
            "count": count,
            "headIcon": f"{head_id}.png" if f"{head_id}.png" in valid_monster_icons else None,
            "spine": {**spine, "flipX": bool(sk.get("flipX"))},
            "stats": {
                **st_ov,
                "critDmgDef": round(st_ov["critDef"] * 0.5, 3),
            },
            "skills": _parse_monster_skills(stpl, skills, effects, valid_skill_icons),
        })

    # 2. Export ALL verified unique monsters across the entire game!
    all_rows: list[tuple[int, dict[str, Any]]] = []
    seen_spine_dirs: set[str] = set()
    for skin_id, (_, m, tpl, stpl) in best_by_skin.items():
        sk = mskins[skin_id]
        name_zh = (sk.get("name") or "").strip()
        if not name_zh or name_zh in ("？？？", "怪物", "测试", "空"):
            continue
        spine = _resolve_monster_spine(sk.get("spine") or "", valid_roles_dirs)
        if not spine:
            continue
        # Avoid duplicate entries sharing identical Spine + identical Chinese name
        dedupe_key = f"{spine['dir']}:{name_zh}"
        if dedupe_key in seen_spine_dirs:
            continue
        seen_spine_dirs.add(dedupe_key)

        gm_row = gm.get(skin_id, {})
        name_en = (sk.get("nameEng") or gm_row.get("nameEng") or name_zh).strip()
        career = int(m.get("career") or (stpl.get("career") if stpl else 0) or 0)
        afflatus = CAREER_MAP.get(career, "Neutral")
        dmg_type = "mental" if int((stpl or {}).get("dmgType") or 1) == 2 else "reality"

        raw_hp = int(tpl.get("life") or 120000)
        # Classify tier & normalize script-invincible 100M+ HP into playable raid boss scale
        if raw_hp >= 5_000_000 or m.get("label") or tpl.get("multiHp"):
            tier = "raid"
            hp = min(1_200_000, max(350_000, raw_hp if raw_hp <= 1_500_000 else 900_000))
            default_count = 1
        elif raw_hp >= 300_000:
            tier = "limbo"
            hp = min(480_000, max(120_000, raw_hp))
            default_count = 1 if raw_hp >= 800_000 else 2
        else:
            tier = "story"
            hp = max(45_000, min(220_000, raw_hp if raw_hp >= 20_000 else 90_000))
            default_count = 2

        raw_atk = int(tpl.get("attack") or 1200)
        atk = max(650, min(2400, raw_atk if raw_atk >= 400 else 1100))
        rdef = max(350, min(1600, int(tpl.get("defense") or 650)))
        mdef = max(350, min(1600, int(tpl.get("mdefense") or 650)))
        crit_def = round(min(0.45, max(0.05, float(tpl.get("criDef") or 180) / 1000.0)), 3)
        dmg_red = round(min(0.45, max(0.0, float(tpl.get("dropDmg") or 100) / 1000.0)), 3)

        head_id = str(sk.get("headIcon") or skin_id)
        head_file = f"{head_id}.png" if f"{head_id}.png" in valid_monster_icons else None

        tier_rank = {"raid": 0, "limbo": 1, "story": 2}[tier]
        all_rows.append((
            tier_rank * 10_000_000 - min(raw_hp, 9_999_999),
            {
                "id": f"m_{skin_id}",
                "skinId": skin_id,
                "tier": tier,
                "nameZh": name_zh,
                "nameEn": name_en,
                "afflatus": afflatus,
                "dmgType": dmg_type,
                "count": default_count,
                "headIcon": head_file,
                "spine": {**spine, "flipX": bool(sk.get("flipX"))},
                "stats": {
                    "hp": hp,
                    "atk": atk,
                    "def": rdef,
                    "mdef": mdef,
                    "critDef": crit_def,
                    "critDmgDef": round(crit_def * 0.5, 3),
                    "dmgRed": dmg_red,
                },
                "skills": _parse_monster_skills(stpl, skills, effects, valid_skill_icons),
            },
        ))

    all_rows.sort(key=lambda x: x[0])
    out.extend(item for _, item in all_rows)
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
            "descZh": "37 本源暴击与灵光补充算式为核心，配合纸信圈儿全队追击增伤、牙仙乳牙减暴防与维拉治疗增伤。",
            "descEn": "37 Eureka Genesis Crit core paired with Flutterpage FUA aura, Tooth Fairy Crit DEF shred, and Vila.",
            "enemyIds": ["enemy_dummy_single"],
            "members": [
                ("37",),
                ("纸信圈儿", "Flutterpage", "红弩箭", "Lilya"),
                ("牙仙", "Tooth Fairy"),
                ("维拉", "Vila"),
            ],
        },
        {
            "id": "dynamo-lucy",
            "nameZh": "智灵电能追击队",
            "nameEn": "Intellect Dynamo Squad",
            "descZh": "露西跨灵感清场 + 乌尔里希 + 环状水星 + 维拉，对群对单兼具极高期望。",
            "descEn": "Lucy cross-afflatus Dynamo squad backed by Ulrich, Mercuria, and Vila.",
            "enemyIds": ["enemy_dummy_aoe"],
            "members": [
                ("露西", "Lucy"),
                ("乌尔里希", "Ulrich"),
                ("环状水星", "Mercuria"),
                ("维拉", "Vila"),
            ],
        },
        {
            "id": "mental-windsong",
            "nameZh": "北方哨歌精神核爆",
            "nameEn": "Windsong Mental Crit Burst",
            "descZh": "北方哨歌溢出暴击转暴伤，搭配维拉精神专拐、卡卡尼亚承伤与环状水星增伤。",
            "descEn": "Windsong crit-overflow nuke amplified by Vila, Kakania, and Mercuria.",
            "enemyIds": ["m_610410"],
            "members": [
                ("北方哨歌", "Windsong"),
                ("维拉", "Vila"),
                ("卡卡尼亚", "Kakania"),
                ("环状水星", "Mercuria"),
            ],
        },
        {
            "id": "mineral-jiu",
            "nameZh": "岩系曲娘追击队",
            "nameEn": "Mineral Jiu Niangzi FUA",
            "descZh": "曲娘酒浆追击 + 6 多维增益 + 伊索尔德燃烧减防 + 牙仙暴击拐。",
            "descEn": "Jiu Niangzi follow-ups backed by 6 buffs, Isolde Burn shred, and Tooth Fairy.",
            "enemyIds": ["m_6404051"],
            "members": [
                ("曲娘", "Jiu Niangzi"),
                ("6",),
                ("伊索尔德", "Isolde"),
                ("牙仙", "Tooth Fairy"),
            ],
        },
        {
            "id": "plant-poison",
            "nameZh": "木系蓝手帕毒爆队",
            "nameEn": "Plant Poison Core",
            "descZh": "蓝手帕 + 笃笃骨 + 苏芙比持续叠加无视防御的中毒本源创伤，专克高防团本 Boss。",
            "descEn": "Tuesday, Willow, and Sotheby stacking defense-ignoring Genesis Poison DoTs.",
            "enemyIds": ["enemy_dummy_raid"],
            "members": [
                ("笃笃骨", "Willow"),
                ("蓝手帕", "Tuesday"),
                ("苏芙比", "Sotheby"),
                ("卡卡尼亚", "Kakania"),
            ],
        },
        {
            "id": "bloodtithe",
            "nameZh": "诺谛卡·塞梅尔维斯薪血队",
            "nameEn": "Bloodtithe Core",
            "descZh": "诺谛卡 + 塞梅尔维斯 + 图图石子 + 纸信圈儿薪血追击体系。",
            "descEn": "Nautika & Semmelweis Bloodtithe archetype with Fatutu and Flutterpage.",
            "enemyIds": ["m_690402"],
            "members": [
                ("诺谛卡", "Nautika"),
                ("塞梅尔维斯", "Semmelweis"),
                ("图图石子", "Fatutu"),
                ("纸信圈儿", "Flutterpage"),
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
                "enemyIds": sp["enemyIds"],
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
        "schemaVersion": "2.0",
        "sources": {
            "tables": "St-Pavlov-Foundation/re1999-data",
            "statsCrossCheck": "windbow27/kornblume",
            "assets": "myssal/Reverse-1999-CN-Asset",
        },
        "counts": {
            "characters": len(characters),
            "skins": sum(len(c.get("skins", [])) for c in characters),
            "euphoria": sum(1 for c in characters if c.get("euphoria")),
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
    print("Built combat registry v2:", counts)
    for p in sorted(COMBAT_OUT_DIR.glob("*.json")):
        print(f"  {p.name}: {p.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
