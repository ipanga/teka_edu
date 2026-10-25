#!/usr/bin/env python3
"""Derive the Phase 2 prototype data from the accepted Phase 1 baseline.

Reads (never writes) docs/pedagogy/calendar_2026_2027.csv,
COVERAGE_MATRIX_2026_2027.csv and competencies.json, then writes compact
JavaScript data files into prototypes/phase2/shared/data/. The output is a
derived, read-only projection for the design prototype: no curriculum or
schedule value is altered, and the counts are asserted against the accepted
baseline (305 dates, 213 eligible per level, 426 slots).

Usage: python3 tools/design/build_prototype_data.py [--check]
  --check  regenerate in memory and fail if the committed files differ.
"""
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PED = ROOT / "docs" / "pedagogy"
OUT = ROOT / "prototypes" / "phase2" / "shared" / "data"
SOURCES = {
    "calendar": PED / "calendar_2026_2027.csv",
    "matrix": PED / "COVERAGE_MATRIX_2026_2027.csv",
    "competencies": PED / "competencies.json",
}
EXPECTED_MONTHLY = [22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2]

# French parent-facing wording for calendar facts. Holiday names are not part
# of the verified sources, so only the legal status and the rule are shown.
BREAKS_FR = {
    "RDC school break (first term short break)": "Petit congé scolaire du premier trimestre",
    "RDC school break (Christmas / New Year)": "Vacances scolaires de Noël et du Nouvel An",
    "RDC school break (second term short break)": "Petit congé scolaire du deuxième trimestre",
    "RDC school break (Easter)": "Vacances scolaires de Pâques",
}
PERIODS_FR = {"P1": "Fondations", "P2": "Construction", "P3": "Élargissement",
              "P4": "Consolidation", "P5": "Intégration et révision de l’année"}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def reason_fr(raw, rule):
    parts = []
    if "weekend" in raw:
        parts.append("weekend")
    if "legal public holiday" in raw:
        parts.append("holiday")
    if "observance" in raw:
        parts.append("observance")
    known = {"weekend", "holiday", "observance"}
    if raw and not parts:
        raise SystemExit(f"Unknown exclusion reason: {raw!r}")
    return [p for p in parts if p in known]


def build():
    cal_rows = list(csv.DictReader(SOURCES["calendar"].open(encoding="utf-8")))
    matrix_rows = list(csv.DictReader(SOURCES["matrix"].open(encoding="utf-8")))
    comp = json.loads(SOURCES["competencies"].read_text(encoding="utf-8"))

    days, months = [], {}
    for r in cal_rows:
        eligible = r["eligible_teaching_date"] == "yes"
        brk = r["school_break"] or ""
        if brk and brk not in BREAKS_FR:
            raise SystemExit(f"Unknown school break label: {brk!r}")
        day = {"d": r["date"], "w": r["weekday"][:3].lower(), "e": 1 if eligible else 0, "p": r["period"]}
        if eligible:
            day["i"] = int(r["eligible_index"])
        else:
            day["x"] = reason_fr(r["exclusion_reason"], r["legal_holiday_rule"])
            if r["legal_holiday_rule"]:
                day["h"] = r["legal_holiday_rule"]
        if brk:
            day["b"] = BREAKS_FR[brk]
        days.append(day)
        m = months.setdefault(r["month"], {"month": r["month"], "eligible": 0, "dates": 0})
        m["dates"] += 1
        m["eligible"] += 1 if eligible else 0

    plan = {"PS": {}, "GS": {}}
    for r in matrix_rows:
        theme = re.search(r"«([^»]+)»", r["planning_note"])
        entry = {
            "f": [x for x in r["focus_ids"].split("|") if x],
            "r": [x for x in r["review_ids"].split("|") if x],
            "o": [x for x in r["observe_ids"].split("|") if x],
            "t": theme.group(1).strip() if theme else None,
        }
        if not entry["f"]:
            entry["c"] = 1  # consolidation day: no new focus
        plan[r["level"]][r["date"]] = entry

    records = []
    for rec in comp["records"]:
        section = [s.strip() for s in rec["section"].split(">")]
        sched = rec.get("schedule") or {}
        entry = {
            "id": rec["id"], "lv": rec["level"], "k": "b" if rec["record_type"] == "bridge" else "t",
            "dm": rec["domain"], "sd": rec.get("subdomain") or "",
            # The primary label is always the approved notion/objective; the
            # broader EVAR objective is kept only as a separate grouping field.
            "fr": rec["objective_fr"],
            "sec": section[-1], "path": " › ".join(section[1:-1]),
            "src": rec["source_id"], "pg": rec["source_pdf_page"], "pge": rec.get("source_pdf_page_end"),
            "pp": rec.get("source_printed_page"),
            "cl": 1 if rec.get("context_limited") else 0,
            "coll": 1 if "SR-COLL" in rec.get("shared_rule_refs", []) else 0,
            "ff": sched.get("first_focus"),
            "fd": sched.get("focus_dates", []), "rd": sched.get("review_dates", []),
            "od": sched.get("observe_dates", []),
        }
        if rec.get("evar_objective_fr"):
            entry["grp"] = rec["evar_objective_fr"]
        records.append(entry)

    # Assertions against the accepted baseline.
    assert len(days) == 305, len(days)
    eligible = [d for d in days if d["e"]]
    assert len(eligible) == 213, len(eligible)
    assert [months[m]["eligible"] for m in sorted(months)] == EXPECTED_MONTHLY
    assert len(plan["PS"]) == 213 and len(plan["GS"]) == 213
    eligible_dates = {d["d"] for d in eligible}
    assert set(plan["PS"]) == eligible_dates == set(plan["GS"])
    assert len(records) == 446
    # Regression: every record's label is its approved objective_fr, and the
    # EVAR notions stay distinct (PS 7, GS 9 targets; 29 EVAR records in all).
    src_by_id = {r["id"]: r for r in comp["records"]}
    assert all(r["fr"] == src_by_id[r["id"]]["objective_fr"] for r in records)
    evar = [r for r in records if "grp" in r]
    assert len(evar) == 29 and all(r["dm"] == "EVR" for r in evar), len(evar)
    for lv, kind, n in (("PS", "t", 7), ("GS", "t", 9), ("GS", "b", 13)):
        labels = [r["fr"] for r in evar if r["lv"] == lv and r["k"] == kind]
        assert len(labels) == n == len(set(labels)), (lv, kind, labels)
    counts_evar = {"evar_records": len(evar), "evar_distinct_labels": len({r["fr"] for r in evar})}
    by = {"2027-01-18": None, "2026-12-23": None}
    for d in days:
        if d["d"] in by:
            by[d["d"]] = d
    assert by["2027-01-18"]["e"] == 1, "2027-01-18 must remain eligible"
    assert by["2026-12-23"]["e"] == 1 and "b" in by["2026-12-23"], "2026-12-23 is an eligible school-break date"

    domains = {k: {"ref": v["ref"], "fr": v["fr"]} for k, v in comp["domains"].items()}
    provenance = {
        "generated_by": "tools/design/build_prototype_data.py",
        "derived_from": {k: {"path": str(p.relative_to(ROOT)), "sha256": sha256(p)} for k, p in SOURCES.items()},
        "notice": "Read-only projection of the accepted Phase 1 baseline for the design prototype. Not lesson content.",
    }
    counts = {"dates": len(days), "eligible_per_level": len(eligible), "slots": len(plan["PS"]) + len(plan["GS"]),
              "monthly_eligible": EXPECTED_MONTHLY, "records": len(records),
              "weekday_holidays": sum(1 for d in days if not d["e"] and "holiday" in d.get("x", []) and "weekend" not in d["x"]),
              "eligible_in_school_breaks": sum(1 for d in eligible if "b" in d), **counts_evar}
    assert counts["weekday_holidays"] == 6 and counts["eligible_in_school_breaks"] == 24, counts

    calendar_js = {"provenance": provenance, "counts": counts, "periods": PERIODS_FR,
                   "months": [months[m] for m in sorted(months)], "days": days, "plan": plan}
    programme_js = {"provenance": provenance, "domains": domains, "records": records}
    return {
        "calendar.js": "window.TEKA_DATA = window.TEKA_DATA || {};\nwindow.TEKA_DATA.calendar = "
                       + json.dumps(calendar_js, ensure_ascii=False, separators=(",", ":")) + ";\n",
        "programme.js": "window.TEKA_DATA = window.TEKA_DATA || {};\nwindow.TEKA_DATA.programme = "
                        + json.dumps(programme_js, ensure_ascii=False, separators=(",", ":")) + ";\n",
    }, counts


def main():
    files, counts = build()
    if "--check" in sys.argv:
        stale = [n for n, c in files.items() if not (OUT / n).exists() or (OUT / n).read_text(encoding="utf-8") != c]
        print(json.dumps({"counts": counts, "stale": stale}))
        return 1 if stale else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, content in files.items():
        (OUT / name).write_text(content, encoding="utf-8")
        print(f"wrote {(OUT / name).relative_to(ROOT)} ({len(content.encode())} bytes)")
    print(json.dumps(counts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
