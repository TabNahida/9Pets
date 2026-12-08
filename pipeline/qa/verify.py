"""Automated QA grading for sanitized canonical models and export archives."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class SkinQAResult:
    skin_id: str
    char_id: str
    char_name_en: str
    char_name_zh: str
    skin_name_en: str
    grade: str  # "A" | "B" | "C" | "FAIL"
    has_standing_model: bool
    has_chibi_model: bool
    standing_type: str  # "live2d" | "spine" | "none"
    spine_versions: list[str] = field(default_factory=list)
    fixes_applied: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def grade_skin(
    *,
    skin_id: str,
    char_id: str,
    char_name_en: str,
    char_name_zh: str,
    skin_name_en: str,
    live2d_report: Any | None,
    standing_spine_report: Any | None,
    chibi_spine_report: Any | None,
) -> SkinQAResult:
    fixes: list[str] = []
    warnings: list[str] = []
    errors: list[str] = []
    spine_versions: set[str] = set()

    has_l2d = bool(live2d_report and not live2d_report.errors)
    has_standing_sp = bool(standing_spine_report and not standing_spine_report.errors)
    has_chibi_sp = bool(chibi_spine_report and not chibi_spine_report.errors)

    if live2d_report:
        if live2d_report.textures_bloom_replaced:
            fixes.append(f"live2d:bloom_slots_replaced={live2d_report.textures_bloom_replaced}")
        if live2d_report.textures_missing_replaced:
            fixes.append(f"live2d:missing_tex_replaced={live2d_report.textures_missing_replaced}")
        if live2d_report.motions_repaired:
            fixes.append(f"live2d:motions_repaired={live2d_report.motions_repaired}")
        if live2d_report.expressions_registered:
            fixes.append(f"live2d:expressions_registered={live2d_report.expressions_total}")
        warnings.extend(live2d_report.warnings)
        errors.extend(live2d_report.errors)

    if standing_spine_report:
        spine_versions.update(standing_spine_report.spine_versions)
        warnings.extend(standing_spine_report.warnings)
        errors.extend(standing_spine_report.errors)

    if chibi_spine_report:
        spine_versions.update(chibi_spine_report.spine_versions)
        warnings.extend(chibi_spine_report.warnings)
        errors.extend(chibi_spine_report.errors)

    has_standing = has_l2d or has_standing_sp
    standing_type = "live2d" if has_l2d else ("spine" if has_standing_sp else "none")

    if errors and not (has_standing or has_chibi_sp):
        grade = "FAIL"
    elif errors:
        grade = "C"
    elif has_standing and has_chibi_sp and not warnings:
        grade = "A"
    elif has_standing and has_chibi_sp:
        grade = "B"
    elif has_standing or has_chibi_sp:
        grade = "B"
    else:
        grade = "FAIL"

    return SkinQAResult(
        skin_id=skin_id,
        char_id=char_id,
        char_name_en=char_name_en,
        char_name_zh=char_name_zh,
        skin_name_en=skin_name_en,
        grade=grade,
        has_standing_model=has_standing,
        has_chibi_model=has_chibi_sp,
        standing_type=standing_type,
        spine_versions=sorted(spine_versions),
        fixes_applied=fixes,
        warnings=warnings,
        errors=errors,
    )


def write_qa_reports(results: list[SkinQAResult], qa_dir: Path) -> dict[str, Any]:
    qa_dir.mkdir(parents=True, exist_ok=True)
    grade_counts: dict[str, int] = {"A": 0, "B": 0, "C": 0, "FAIL": 0}
    standing_types: dict[str, int] = {"live2d": 0, "spine": 0, "none": 0}

    for r in results:
        grade_counts[r.grade] = grade_counts.get(r.grade, 0) + 1
        standing_types[r.standing_type] = standing_types.get(r.standing_type, 0) + 1

    summary = {
        "totalSkins": len(results),
        "grades": grade_counts,
        "standingTypes": standing_types,
        "chibiCount": sum(1 for r in results if r.has_chibi_model),
        "warningSkins": sum(1 for r in results if r.warnings),
        "errorSkins": sum(1 for r in results if r.errors),
    }

    (qa_dir / "qa-report.json").write_text(
        json.dumps(
            {
                "summary": summary,
                "items": [asdict(r) for r in results],
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    md_lines = [
        "# 9Pets v2 Automated QA Summary",
        "",
        f"- Total Skins Audited: **{summary['totalSkins']}**",
        f"- Grades: **A={grade_counts['A']}**, **B={grade_counts['B']}**, **C={grade_counts['C']}**, **FAIL={grade_counts['FAIL']}**",
        f"- Standing Models: **Live2D={standing_types['live2d']}**, **Standing Spine={standing_types['spine']}**, **None={standing_types['none']}**",
        f"- Chibi Spine Models: **{summary['chibiCount']}**",
        "",
    ]
    problem_items = [r for r in results if r.grade in ("C", "FAIL") or r.errors]
    if problem_items:
        md_lines.append("## Skins Requiring Attention")
        md_lines.append("")
        md_lines.append("| Skin ID | Character | Skin | Grade | Issues |")
        md_lines.append("| --- | --- | --- | --- | --- |")
        for r in problem_items[:100]:
            issues = "; ".join(r.errors or r.warnings)[:140]
            md_lines.append(f"| `{r.skin_id}` | {r.char_name_en} ({r.char_name_zh}) | {r.skin_name_en} | {r.grade} | {issues} |")
    else:
        md_lines.append("All audited skins passed with zero blocking errors.")

    (qa_dir / "qa-summary.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    return summary
