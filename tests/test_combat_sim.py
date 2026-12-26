"""Unit & integration tests for 9Pets official icons, battle frames, real portrays, 523 monsters, and optimizer."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
COMBAT_DIR = DOCS / "registry" / "v1" / "combat"


def test_official_afflatus_dmg_and_fight_ui_assets_exist():
    icons_dir = DOCS / "assets" / "icons"
    for name in [
        "afflatus-mineral.webp",
        "afflatus-star.webp",
        "afflatus-plant.webp",
        "afflatus-beast.webp",
        "afflatus-spirit.webp",
        "afflatus-intellect.webp",
        "dmg-reality.webp",
        "dmg-mental.webp",
    ]:
        p = icons_dir / name
        assert p.exists() and p.stat().st_size > 200, f"Missing icon {p}"

    fight_dir = DOCS / "assets" / "fight"
    for name in [
        "card-r1.webp",
        "card-r2.webp",
        "card-r3.webp",
        "card-ult.webp",
        "card-ult-alt.webp",
        "card-ult-tarot.webp",
        "card-empty.webp",
        "star-gold.webp",
        "star-arcane.webp",
        "type-attack.webp",
        "type-buff.webp",
        "type-debuff.webp",
        "type-heal.webp",
        "intent-boss.webp",
        "ring-ally.webp",
        "ring-enemy.webp",
        "icon-genesis.webp",
        "scene-nightwoods.webp",
        "scene-riverside.webp",
        "scene-suitcase.webp",
        "scene-storm.webp",
        "insight-1.webp",
        "insight-2.webp",
        "insight-3.webp",
        "ribbon-mineral.webp",
        "ribbon-star.webp",
        "ribbon-plant.webp",
        "ribbon-beast.webp",
        "ribbon-spirit.webp",
        "ribbon-intellect.webp",
        "clock-bg.webp",
        "clock-hand.webp",
        "card-rar-6.webp",
        "card-rar-5.webp",
        "card-rar-4.webp",
        "card-rar-3.webp",
        "card-rar-2.webp",
        "card-corner-6.webp",
        "card-corner-5.webp",
        "card-corner-4.webp",
        "card-corner-3.webp",
        "card-corner-2.webp",
        "ult-script.webp",
    ]:
        p = fight_dir / name
        assert p.exists() and p.stat().st_size > 200, f"Missing battle sprite {p}"

    skill_webps = list((DOCS / "assets" / "skills").glob("*.webp"))
    psy_webps = list((DOCS / "assets" / "psychubes").glob("*.webp"))
    card_webps = list((DOCS / "assets" / "cards").glob("char-*.webp"))
    assert len(skill_webps) >= 400, f"Expected >= 400 local skill WebPs, got {len(skill_webps)}"
    assert len(psy_webps) >= 115, f"Expected >= 115 local psychube WebPs, got {len(psy_webps)}"
    assert len(card_webps) >= 140, f"Expected >= 140 official headicon_middle card WebPs, got {len(card_webps)}"
    for folder, skel in [
        ("420401_anliekantuo", "420401_anliekantuo_fight.skel"),
        ("410101_shoukabangkelu", "410101_shoukabangkelu_fight.skel"),
    ]:
        ep = DOCS / "assets" / "enemies" / folder / skel
        assert ep.exists() and ep.stat().st_size > 1000, f"Missing bundled enemy spine {ep}"


def test_combat_registry_v2_integrity():
    chars = json.loads((COMBAT_DIR / "characters.json").read_text(encoding="utf-8"))["characters"]
    psychs = json.loads((COMBAT_DIR / "psychubes.json").read_text(encoding="utf-8"))["psychubes"]
    enemies = json.loads((COMBAT_DIR / "enemies.json").read_text(encoding="utf-8"))["enemies"]
    presets = json.loads((COMBAT_DIR / "presets.json").read_text(encoding="utf-8"))["presets"]

    assert len(chars) >= 140
    assert len(psychs) >= 100
    assert len(enemies) >= 500, f"Expected all ~520+ monsters, got {len(enemies)}"
    assert len(presets) >= 5

    total_skins = sum(len(c.get("skins", [])) for c in chars)
    assert total_skins >= 400, f"Expected >= 400 playable skins, got {total_skins}"

    char_ids = {c["id"] for c in chars}
    for c in chars:
        assert c["dmgType"] in ("reality", "mental")
        assert 200 < c["stats"]["atk"] < 5000, f"Outlier ATK on {c['id']}: {c['stats']['atk']}"
        assert c["fightSpine"] and c["fightSpine"]["skel"] and c["fightSpine"]["atlas"]
        assert len(c["skills"]) >= 3, f"Character {c['id']} missing skills"
        assert len(c.get("portrays", [])) == 5, f"Character {c['id']} missing P1-P5 portrays"
        assert c.get("insightStats"), f"Character {c['id']} missing insightStats"

    # Spot-check 37 real portrays, skins, official skill flavor quotes, and I3L60 stats
    c37 = next(c for c in chars if c["id"] == "3066")
    assert c37["stats"]["atk"] == 1199
    assert len(c37["skins"]) >= 5
    assert c37["skills"][0].get("descArt"), "Missing official descArt quote on 37 skill"
    assert c37["portrays"][0]["passiveMods"]["critRate"] == 0.4
    assert c37["portrays"][1]["passiveTraits"]["eurekaFollowUp"]["mult"] == 1.8
    assert c37["portrays"][3]["passiveTraits"]["eurekaFollowUp"]["mult"] == 2.4

    # Spot-check Lilya Euphoria
    c_lilya = next(c for c in chars if c["id"] == "3004")
    assert c_lilya.get("euphoria") and len(c_lilya["euphoria"]["levels"]) >= 1

    # Check all enemies have Spine + skills
    for e in enemies:
        assert e["spine"]["dir"] and e["spine"]["skel"].endswith("_fight.skel")
        assert len(e.get("skills", [])) >= 1

    for pr in presets:
        assert len(pr["memberIds"]) >= 3
        for mid in pr["memberIds"]:
            assert mid in char_ids


def test_sim_engine_portrays_interactive_battle_and_optimizer():
    """Execute docs/js/sim-engine.js in Node.js to verify real P0-P5, InteractiveBattleSession, and Optimizer."""
    js_test = r"""
import fs from "node:fs";
import {
  getAfflatusRelation,
  buildMemberCombatant,
  computeSkillDamage,
  InteractiveBattleSession,
  runSingleBattle,
  runMonteCarloAsync,
  optimizeBestSquadAsync,
  mulberry32,
} from "./docs/js/sim-engine.js";

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
assert(getAfflatusRelation("Mineral", "Beast").mult === 1.3, "Mineral > Beast");
assert(getAfflatusRelation("Spirit", "Intellect").mult === 1.3, "Spirit > Intellect");

const chars = JSON.parse(fs.readFileSync("docs/registry/v1/combat/characters.json", "utf8")).characters;
const psychs = JSON.parse(fs.readFileSync("docs/registry/v1/combat/psychubes.json", "utf8")).psychubes;
const enemies = JSON.parse(fs.readFileSync("docs/registry/v1/combat/enemies.json", "utf8")).enemies;
const presets = JSON.parse(fs.readFileSync("docs/registry/v1/combat/presets.json", "utf8")).presets;

const byId = new Map(chars.map((c) => [c.id, c]));
const c37 = byId.get("3066");

// 1. Verify REAL official Portray upgrades on 37 (P0 vs P1 vs P4)
const m37_p0 = buildMemberCombatant({ portray: 0, resonance: 10 }, c37, psychs[0]);
const m37_p1 = buildMemberCombatant({ portray: 1, resonance: 10 }, c37, psychs[0]);
const m37_p4 = buildMemberCombatant({ portray: 4, resonance: 10 }, c37, psychs[0]);
assert(m37_p1.staticCritRate > m37_p0.staticCritRate + 0.15, "37 P1 must boost Crit Rate from 20% to 40%");
assert(m37_p4.traits.eurekaFollowUp.mult === 2.4, "37 P4 must raise 补充算式 mult to 240%");

// 2. Verify InteractiveBattleSession manual queue, move, and enemy counterattack
const p0 = presets[0];
const members = p0.memberIds.map((id) =>
  buildMemberCombatant({ resonance: 10, portray: 0, psychubeAmp: 1 }, byId.get(id), psychs[0])
);
const wave = [enemies[0], enemies[5]];
const sess = new InteractiveBattleSession({ members, enemies: wave, turns: 6, enemyAttacks: true }, 1999);
assert(sess.hand.length >= 6 && sess.apLeft === 4, "Initial turn hand & 4 AP");
assert(sess.queueCard(0), "Queue first card");
assert(sess.apLeft === 3, "AP decremented to 3");
sess.autoFillQueue("smart");
assert(sess.apLeft === 0 && sess.queue.length === 4, "Queue filled to 4 AP");
const evs = sess.executeTurn(true);
assert(evs.some((e) => e.side === "ally"), "Ally actions recorded");
assert(evs.some((e) => e.side === "enemy"), "Enemy counterattacks recorded");
assert(sess.totalDamage > 0, "Damage dealt in turn 1");

// 3. Seeded determinism & Monte Carlo
const r1 = runSingleBattle({ members, enemies: wave, turns: 8, policy: "smart" }, 2026, true);
const r2 = runSingleBattle({ members, enemies: wave, turns: 8, policy: "smart" }, 2026, true);
assert(r1.totalDamage === r2.totalDamage && r1.totalDamage > 20000, "Deterministic single battle");

const mc = await runMonteCarloAsync({ members, enemies: wave, turns: 10, policy: "smart" }, { iterations: 120, seed: 1999 });
assert(mc.min <= mc.p10 && mc.p10 <= mc.median && mc.median <= mc.p90 && mc.p90 <= mc.max, "Percentile ordering");
assert(mc.survivalRate >= 0 && mc.survivalRate <= 1, "Valid survivalRate");

// 4. Best-Squad Optimizer across all 142 characters with locked 37
const opt = await optimizeBestSquadAsync({
  allCharacters: chars,
  allPsychubes: psychs,
  enemies: [enemies[0]],
  lockedCharIds: ["3066"],
  squadSize: 4,
  turns: 10,
  requireSustain: true,
  goal: "balanced",
  seed: 1999,
});
assert(opt.topSquads.length >= 3, "Optimizer returned top squads");
assert(opt.topSquads[0].memberIds.includes("3066"), "Locked 37 preserved in top squad");
assert(opt.topSquads[0].mean > 50000 && opt.topSquads[0].mean < 10000000, "Realistic optimized squad mean damage");
console.log("JS_V2_OK", Math.round(opt.topSquads[0].mean), opt.topSquads[0].members.map((m) => m.nameZh).join("+"));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_test],
        cwd=str(ROOT),
        capture_output=True,
        encoding="utf-8",  # Node writes UTF-8 Chinese squad names even on GBK Windows.
        check=True,
    )
    assert "JS_V2_OK" in proc.stdout
