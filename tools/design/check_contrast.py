#!/usr/bin/env python3
"""WCAG 2.2 contrast check for the Phase 2 prototype colour tokens.

Reads `--token: #rrggbb;` declarations from the token stylesheets and checks
the foreground/background pairs that the prototypes actually use. Thresholds
(WCAG 2.2 SC 1.4.3 and 1.4.11): body text 4.5:1, large text 3:1, UI component
boundaries and states 3:1. Standard library only.

Usage: python3 tools/design/check_contrast.py [--json OUT]
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHEETS = {
    "A": ROOT / "prototypes/phase2/a/tokens.css",
    "B": ROOT / "prototypes/phase2/b/tokens.css",
}

# (direction, foreground token, background token, kind)
# kind: text (4.5), large (3.0), ui (3.0)
PAIRS = [
    ("A", "text", "canvas", "text"), ("A", "text", "surface", "text"),
    ("A", "text", "sage-tint", "text"), ("A", "text", "ochre-tint", "text"),
    ("A", "muted", "canvas", "text"), ("A", "muted", "surface", "text"),
    ("A", "muted", "sage-tint", "text"), ("A", "muted", "ochre-tint", "text"),
    ("A", "primary", "canvas", "text"), ("A", "primary", "surface", "text"),
    ("A", "primary", "sage-tint", "text"),
    ("A", "on-primary", "primary", "text"), ("A", "on-primary", "primary-hover", "text"),
    ("A", "clay-text", "canvas", "text"), ("A", "clay-text", "surface", "text"),
    ("A", "clay-text", "ochre-tint", "text"),
    ("A", "ochre-text", "ochre-tint", "text"), ("A", "ochre-text", "surface", "text"),
    ("A", "danger", "surface", "text"), ("A", "danger", "danger-tint", "text"),
    ("A", "success", "surface", "text"),
    ("A", "control-border", "surface", "ui"), ("A", "control-border", "canvas", "ui"),
    # The focus outline is offset 2px outside the control, so it sits on the page
    # background; filled buttons also get a 2px inner white ring (on-primary).
    ("A", "focus", "canvas", "ui"), ("A", "focus", "surface", "ui"),
    ("A", "focus", "sage-tint", "ui"), ("A", "focus", "ochre-tint", "ui"),
    ("A", "on-primary", "primary", "ui"),
    ("A", "primary", "canvas", "ui"), ("A", "clay", "canvas", "ui"),
    ("A", "level-ps", "surface", "ui"), ("A", "level-gs", "surface", "ui"),
    ("B", "ink", "paper", "text"), ("B", "ink", "surface", "text"),
    ("B", "ink", "azure-tint", "text"), ("B", "ink", "warm-tint", "text"),
    ("B", "muted", "paper", "text"), ("B", "muted", "surface", "text"),
    ("B", "muted", "azure-tint", "text"),
    ("B", "blue", "surface", "text"), ("B", "blue", "paper", "text"),
    ("B", "on-blue", "blue", "text"), ("B", "warm-text", "warm-tint", "text"),
    ("B", "warm-text", "surface", "text"),
    ("B", "control-border", "surface", "ui"), ("B", "focus", "surface", "ui"),
    ("B", "focus", "paper", "ui"), ("B", "on-blue", "blue", "ui"), ("B", "warm", "surface", "ui"),
]
THRESHOLD = {"text": 4.5, "large": 3.0, "ui": 3.0}


def tokens(path):
    found = {}
    for name, value in re.findall(r"--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b", path.read_text()):
        found.setdefault(name, value.upper())
    return found


def luminance(hex_colour):
    rgb = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def main():
    sheets = {k: tokens(p) for k, p in SHEETS.items() if p.exists()}
    results, failures = [], 0
    for direction, fg, bg, kind in PAIRS:
        t = sheets.get(direction)
        if t is None:
            continue
        if fg not in t or bg not in t:
            results.append({"direction": direction, "fg": fg, "bg": bg, "kind": kind, "result": "MISSING_TOKEN"})
            failures += 1
            continue
        r = ratio(t[fg], t[bg])
        ok = r >= THRESHOLD[kind]
        failures += 0 if ok else 1
        results.append({"direction": direction, "fg": f"{fg} {t[fg]}", "bg": f"{bg} {t[bg]}",
                        "kind": kind, "ratio": round(r, 2), "required": THRESHOLD[kind],
                        "result": "pass" if ok else "FAIL"})
    for row in results:
        print(f"{row['direction']} {row['result']:>6} {row.get('ratio', '-'):>6} >= {row.get('required', '-')}"
              f"  {row['fg']} on {row['bg']} ({row['kind']})")
    summary = {"checked": len(results), "failed": failures,
               "note": "Token-pair arithmetic only; rendered-page checks are in qa.mjs."}
    print(json.dumps(summary))
    if "--json" in sys.argv:
        out = Path(sys.argv[sys.argv.index("--json") + 1])
        out.write_text(json.dumps({"summary": summary, "pairs": results}, indent=1, ensure_ascii=False) + "\n")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
