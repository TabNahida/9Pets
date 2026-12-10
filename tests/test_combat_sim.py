"""Unit & integration tests for 9Pets official Afflatus icons and Monte Carlo combat simulator."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
COMBAT_DIR = DOCS / "registry" / "v1" / "combat"


def test_official_afflatus_and_dmg_icons_exist():
    icons_dir = DOCS / "assets" / "icons"
    expected = [
        "afflatus-mineral.webp",
        "afflatus-star.webp",
        "afflatus-plant.webp",
        "afflatus-beast.webp",
        "afflatus-spirit.webp",
        "afflatus-intellect.webp",
        "dmg-reality.webp",
        "dmg-mental.webp",
    ]
    for name in expected:
        p = icons_dir / name
        assert p.exists(), f"Missing official icon {p}"
        assert p.stat().st_size > 200, f"Icon {p} is unexpectedly empty"


def test_combat_registry_integrity():
    chars = json.loads((COMBAT_DIR / "characters.json").read_text(encoding="utf-8"))["characters"]
    psychs = json.loads((COMBAT_DIR / "psychubes.json").read_text(encoding="utf-8"))["psychubes"]
    enemies = json.loads((COMBAT_DIR / "enemies.json").read_text(encoding="utf-8"))["enemies"]
    presets = json.loads((COMBAT_DIR / "presets.json").read_text(encoding="utf-8"))["presets"]

    assert len(chars) >= 140
    assert len(psychs) >= 100
    assert len(enemies) >= 20
    assert len(presets) >= 5

    char_ids = {c["id"] for c in chars}
    for c in chars:
        assert c["dmgType"] in ("reality", "mental")
        assert c["stats"]["atk"] > 200
        assert c["fightSpine"] and c["fightSpine"]["skel"] and c["fightSpine"]["atlas"]
        assert len(c["skills"]) >= 3, f"Character {c['id']} missing skills"

    # Spot-check 37 exact official I3L60 stats
    c37 = next(c for c in chars if c["id"] == "3066")
    assert c37["dmgType"] == "mental"
    assert c37["afflatus"] == "Star"
    assert c37["stats"]["atk"] == 1199
    assert c37["skills"][0]["ranks"][0]["mult"] == 1.4
    assert c37["skills"][0]["ranks"][0]["genesisAtk"] == 0.4

    # Check all curated enemies cover all 6 Afflatuses + Neutral and have Spine paths
    affs = {e["afflatus"] for e in enemies}
    for req in ("Mineral", "Star", "Plant", "Beast", "Spirit", "Intellect", "Neutral"):
        assert req in affs, f"Missing enemy afflatus {req}"
    for e in enemies:
        assert e["spine"]["dir"] and e["spine"]["skel"].endswith("_fight.skel")

    # Check presets resolve to valid character IDs
    for pr in presets:
        assert len(pr["memberIds"]) >= 3
        for mid in pr["memberIds"]:
            assert mid in char_ids


def test_sim_engine_math_and_determinism():
    """Execute docs/js/sim-engine.js directly in Node.js to verify formulas & Monte Carlo stats."""
    js_test = r"""
import fs from "node:fs";
import path from "node:path";
import {
  getAfflatusRelation,
  buildMemberCombatant,
  computeSkillDamage,
  runSingleBattle,
  runMonteCarloAsync,
  mulberry32,
} from "./docs/js/sim-engine.js";

// 1. Afflatus cycle checks
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
assert(getAfflatusRelation("Mineral", "Beast").mult === 1.3, "Mineral > Beast");
assert(getAfflatusRelation("Beast", "Mineral").mult === 0.7, "Beast < Mineral");
assert(getAfflatusRelation("Spirit", "Intellect").mult === 1.3, "Spirit > Intellect");
assert(getAfflatusRelation("Intellect", "Spirit").mult === 1.3, "Intellect > Spirit");
assert(getAfflatusRelation("Star", "Neutral").mult === 1.0, "Neutral 1.0");

// 2. Load real combat registry
const chars = JSON.parse(fs.readFileSync("docs/registry/v1/combat/characters.json", "utf8")).characters;
const psychs = JSON.parse(fs.readFileSync("docs/registry/v1/combat/psychubes.json", "utf8")).psychubes;
const enemies = JSON.parse(fs.readFileSync("docs/registry/v1/combat/enemies.json", "utf8")).enemies;
const presets = JSON.parse(fs.readFileSync("docs/registry/v1/combat/presets.json", "utf8")).presets;

const byId = new Map(chars.map((c) => [c.id, c]));
const p0 = presets[0];
const members = p0.memberIds.map((id) =>
  buildMemberCombatant({ resonance: 10, portray: 0, psychubeAmp: 1 }, byId.get(id), psychs[0])
);
const enemy = enemies[0];

// 3. Minimum 10% ATK floor against absurd defense
const floorRes = computeSkillDamage({
  actor: members[0],
  actorBuffs: [],
  teamAura: {},
  enemy: { afflatus: "Neutral", stats: { def: 99999, mdef: 99999, critDef: 1, critDmgDef: 1, dmgRed: 0 } },
  enemyBuffs: [],
  enemyCount: 1,
  rankInfo: { mult: 1.0, target: "single" },
  isUlt: false,
  isExtra: false,
  rng: mulberry32(42),
});
assert(floorRes.direct > 0, "Minimum damage floor must keep direct damage > 0");

// 4. Seed determinism
const r1 = runSingleBattle({ members, enemy, turns: 10, policy: "smart" }, 2026, true);
const r2 = runSingleBattle({ members, enemy, turns: 10, policy: "smart" }, 2026, true);
assert(r1.totalDamage === r2.totalDamage && r1.totalDamage > 50000, "Deterministic single battle");
assert(r1.events.length === r2.events.length && r1.events.length >= 25, "Recorded battle events");

// 5. Monte Carlo statistical invariants
const mc = await runMonteCarloAsync({ members, enemy, turns: 12, policy: "smart" }, { iterations: 300, seed: 1999 });
assert(mc.min <= mc.p10 && mc.p10 <= mc.median && mc.median <= mc.p90 && mc.p90 <= mc.max, "Percentile ordering");
assert(mc.mean > 100000 && mc.stdDev > 0, "Realistic mean and variance");
const shareSum = mc.perMember.reduce((s, m) => s + m.share, 0);
assert(Math.abs(shareSum - 1.0) < 0.02, `Share sum expected ~1.0, got ${shareSum}`);
console.log("JS_SIM_OK", Math.round(mc.mean), Math.round(mc.p10), Math.round(mc.p90));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_test],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    assert "JS_SIM_OK" in proc.stdout
