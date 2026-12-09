"""CLI: python -m teka_audio.lingref expect --text … --grade PS|MS|GS [--markup …] [--rules-only]
        python -m teka_audio.lingref batch --in texts.jsonl --out expectations.jsonl [--rules-only]
            (input lines: {"id": …, "text": …, "grade": …, "markup": optional})
        python -m teka_audio.lingref inventory          (IPA phone inventory as JSON)
        python -m teka_audio.lingref rules              (rule registry summary)"""
import argparse
import json
import sys

from . import REG, expect, inventory_table


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m teka_audio.lingref")
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("expect")
    e.add_argument("--text", required=True)
    e.add_argument("--grade", required=True, choices=["PS", "MS", "GS"])
    e.add_argument("--markup")
    e.add_argument("--rules-only", action="store_true")
    b = sub.add_parser("batch")
    b.add_argument("--in", dest="inp", required=True)
    b.add_argument("--out", required=True)
    b.add_argument("--rules-only", action="store_true")
    sub.add_parser("inventory")
    sub.add_parser("rules")
    a = ap.parse_args(argv)
    if a.cmd == "expect":
        ctx = {"markup": a.markup}
        if a.rules_only:
            ctx["planner"] = None
        json.dump(expect(a.text, a.grade, ctx), sys.stdout, ensure_ascii=False, indent=1)
        print()
    elif a.cmd == "batch":
        n = 0
        with open(a.inp, encoding="utf-8") as f, open(a.out, "w", encoding="utf-8") as o:
            for line in f:
                if not line.strip():
                    continue
                r = json.loads(line)
                ctx = {"markup": r.get("markup")}
                if a.rules_only:
                    ctx["planner"] = None
                ex = expect(r["text"], r["grade"], ctx)
                o.write(json.dumps({"id": r.get("id"), "text": r["text"], "grade": r["grade"], "expectation": ex,
                                    "fingerprint": ex["fingerprint"]}, ensure_ascii=False) + "\n")
                n += 1
        print("wrote %d expectations to %s" % (n, a.out), file=sys.stderr)
    elif a.cmd == "inventory":
        json.dump(inventory_table(), sys.stdout, ensure_ascii=False, indent=1)
        print()
    else:
        json.dump({"version": REG["version"], "rules": {k: {"category": v["category"], "title": v["title"],
                   "sources": v["sources"]} for k, v in REG["rules"].items()}}, sys.stdout, ensure_ascii=False, indent=1)
        print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
