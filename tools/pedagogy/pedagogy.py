#!/usr/bin/env python3
"""Teka Edu pedagogy tools: check the accepted Phase 1 baseline, regenerate it into an isolated folder, manage the
official source-PDF cache. Python standard library only.

  python3 tools/pedagogy/pedagogy.py check [--require-sources] [--keep DIR]
  python3 tools/pedagogy/pedagogy.py regenerate --out DIR [--require-sources]
  python3 tools/pedagogy/pedagogy.py sources status
  python3 tools/pedagogy/pedagogy.py sources seed --from DIR [--from DIR ...]
  python3 tools/pedagogy/pedagogy.py sources fetch

Nothing here writes to docs/: the accepted outputs are only read and compared.
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

TOOLS = pathlib.Path(__file__).resolve().parent
ROOT = TOOLS.parent.parent
DOCS = ROOT / 'docs'
BASELINE = DOCS / 'pedagogy'
GEN = TOOLS / 'generator'
REVIEW = TOOLS / 'independent_review' / 'independent_review.py'
FIXTURES = TOOLS / 'fixtures'
CACHE = TOOLS / 'source-cache'
REPORT = ROOT / 'TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md'

# Files produced by the generator pipeline (build -> validate -> gen_md -> catchup_tables -> insert_generated).
GENERATED = ['competencies.json', 'calendar_2026_2027.csv', 'COVERAGE_MATRIX_2026_2027.csv', 'QA_EVIDENCE_PHASE1.json',
             'PS_COMPETENCY_FRAMEWORK.md', 'GS_COMPETENCY_FRAMEWORK.md', 'GS_READINESS_BRIDGE.md',
             'SOURCE_OBJECTIVE_INVENTORY.md', 'ANNUAL_PROGRESSION_2026_2027.md', 'LATE_START_CATCH_UP.md']
# Hand-authored inputs carried unchanged into a regeneration folder (validate.py and the review read some of them).
CARRIED = ['README.md', 'SOURCES.md', 'LANGUAGE_TRANSITION.md', 'DAILY_LESSON_SPECIFICATION.md',
           'MONTHLY_APPROVAL_PROTOCOL.md', 'CODEX_INDEPENDENT_REVIEW.json', 'CODEX_INDEPENDENT_REVIEW_PROVENANCE.md']
# Independent-review checks whose result legitimately differs from the accepted Phase 1 run (see independent_review/ADAPTATIONS.md).
ADAPTED_CHECKS = {'scope.no_app_git_or_dependencies': 'scope.pedagogy_baseline_documentation_only'}


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def outside_docs(p):
    p = pathlib.Path(p).resolve()
    if p == DOCS.resolve() or DOCS.resolve() in p.parents:
        sys.exit(f'refusing to use {p}: nothing may be written inside docs/')
    return p


def run(script, env):
    full = dict(os.environ, **{k: str(v) for k, v in env.items()})
    r = subprocess.run([sys.executable, str(script)], cwd=str(script.parent), env=full, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def verify_baseline():
    """Accepted files byte-identical to the recorded pre-task hashes and to the Phase 1 report manifest."""
    fx = json.loads((FIXTURES / 'accepted_phase1_baseline.json').read_text(encoding='utf-8'))['files']
    bad = [f for f, v in fx.items() if not (ROOT / f).is_file() or sha(ROOT / f) != v['sha256']
           or (ROOT / f).stat().st_size != v['bytes']]
    extra = sorted(p.name for p in BASELINE.iterdir() if p.is_file() and f'docs/pedagogy/{p.name}' not in fx)
    man = re.findall(r'^\| `([^`]+)` \| [^|]+ \| (\d+) \| `([0-9a-f]{64})` \|', REPORT.read_text(encoding='utf-8'), re.M)
    # PROJECT_CONTEXT.md is a living document, updated after the owner accepted Phase 1.
    man_bad = [f for f, n, h in man if f != 'PROJECT_CONTEXT.md' and (sha(ROOT / f) != h or (ROOT / f).stat().st_size != int(n))]
    ok = not bad and not extra and not man_bad
    print(f'[baseline] {len(fx) - len(bad)}/{len(fx)} accepted files byte-identical; '
          f'Phase 1 report manifest {len(man) - 1 - len(man_bad)}/{len(man) - 1} entries match (PROJECT_CONTEXT.md excluded)'
          + ('' if ok else f'; MISMATCH {bad} {man_bad}; UNLISTED {extra}'))
    return ok


def source_status(verbose=True):
    src = json.loads((FIXTURES / 'official_sources.json').read_text(encoding='utf-8'))['sources']
    state = {}
    for sid, s in src.items():
        p = CACHE / s['cache_file']
        state[sid] = 'missing' if not p.is_file() else ('ok' if sha(p) == s['sha256'] else 'HASH MISMATCH')
        if verbose:
            print(f'[sources] {sid}: {state[sid]} ({s["cache_file"]})')
    return state


def compare_review(new_path):
    acc = json.loads((BASELINE / 'CODEX_INDEPENDENT_REVIEW.json').read_text(encoding='utf-8'))
    new = json.loads(pathlib.Path(new_path).read_text(encoding='utf-8'))
    a = {c['check']: c for c in acc['checks']}
    n = {c['check']: c for c in new['checks']}
    notes, unexpected = [], []
    for name, c in a.items():
        nn = ADAPTED_CHECKS.get(name, name)
        d = n.get(nn)
        if d is None:
            unexpected.append(f'{name}: absent from the new run')
        elif name in ADAPTED_CHECKS:
            notes.append(f'{name} -> {nn}: adapted scope check, pass={d["pass"]}')
        elif d.get('skipped'):
            notes.append(f'{name}: SKIPPED ({d["detail"]["missing"]} not in source cache)')
        elif (d['pass'], d['detail']) != (c['pass'], c['detail']):
            unexpected.append(f'{name}: DIFFERS accepted={c["pass"]} now={d["pass"]} detail={d["detail"]}')
    same_hashes = new['audited_data_hashes'] == acc['audited_data_hashes']
    s = new['summary']
    print(f'[review] Codex independent checker: {s["checks_passed"]}/{s["checks_total"]} passed, '
          f'failed={s["checks_failed"]}, skipped={s["checks_skipped"]}; audited data hashes equal accepted: {same_hashes}; '
          f'other {len(a) - len(notes) - len(unexpected)} checks identical to the accepted run (pass and detail)')
    for x in notes + unexpected:
        print('[review]   vs accepted:', x)
    return s, same_hashes, unexpected


def cmd_check(args):
    ok = verify_baseline()
    state = source_status()
    tmp = pathlib.Path(tempfile.mkdtemp(prefix='teka-pedagogy-check-'))
    try:
        qa = tmp / 'QA_EVIDENCE_PHASE1.json'
        rc, out = run(GEN / 'validate.py', {'TEKA_PEDAGOGY_DATA': BASELINE, 'TEKA_PEDAGOGY_QA_OUT': qa})
        q = json.loads(qa.read_text(encoding='utf-8')) if qa.is_file() else None
        qa_same = q is not None and qa.read_bytes() == (BASELINE / 'QA_EVIDENCE_PHASE1.json').read_bytes()
        if q is None:
            print(out)
            ok = False
        else:
            s = q['summary']
            print(f'[self-validation] Claude validate.py: {s["checks_passed"]}/{s["checks_total"]} passed, failed={s["checks_failed"]}; '
                  f'output byte-identical to accepted QA_EVIDENCE_PHASE1.json: {qa_same}')
            ok = ok and not s['checks_failed'] and qa_same
        rv = tmp / 'CODEX_INDEPENDENT_REVIEW.json'
        rc, out = run(REVIEW, {'TEKA_PEDAGOGY_DATA': BASELINE, 'TEKA_REVIEW_OUT': rv, 'TEKA_SOURCE_CACHE': CACHE})
        if not rv.is_file():
            print(out)
            ok = False
        else:
            s, same_hashes, unexpected = compare_review(rv)
            ok = ok and not s['checks_failed'] and same_hashes and not unexpected
            if s['checks_skipped'] and args.require_sources:
                ok = False
        if args.keep:
            dst = outside_docs(args.keep)
            shutil.copytree(tmp, dst)
            print(f'[check] outputs kept in {dst}')
    finally:
        shutil.rmtree(tmp)
    if any(v == 'HASH MISMATCH' for v in state.values()):
        ok = False
    print('[check] RESULT:', 'PASS' if ok else 'FAIL',
          '' if all(v == 'ok' for v in state.values()) else '(source PDF hash verification SKIPPED: cache incomplete)')
    return 0 if ok else 1


def cmd_regenerate(args):
    out = outside_docs(args.out)
    if out.exists() and any(out.iterdir()):
        sys.exit(f'{out} is not empty; choose a new or empty output folder')
    ped, work = out / 'pedagogy', out / 'work'
    ped.mkdir(parents=True)
    work.mkdir()
    for f in CARRIED:
        shutil.copyfile(BASELINE / f, ped / f)
    env = {'TEKA_PEDAGOGY_DATA': ped, 'TEKA_PEDAGOGY_OUT': ped, 'TEKA_PEDAGOGY_WORK': work,
           'TEKA_PEDAGOGY_QA_OUT': ped / 'QA_EVIDENCE_PHASE1.json'}
    log = []
    for step in ('build.py', 'validate.py', 'gen_md.py', 'catchup_tables.py', 'insert_generated.py'):
        rc, o = run(GEN / step, env)
        log.append(f'$ {step} (exit {rc})\n{o}')
        print(f'[regenerate] {step}: exit {rc}')
        if rc:
            print(o)
            (work / 'pipeline.log').write_text('\n'.join(log), encoding='utf-8')
            return 1
    (work / 'pipeline.log').write_text('\n'.join(log), encoding='utf-8')
    rows = []
    for f in GENERATED:
        a, b = BASELINE / f, ped / f
        rows.append({'file': f, 'identical': a.read_bytes() == b.read_bytes(), 'accepted_sha256': sha(a), 'regenerated_sha256': sha(b)})
    same = sum(r['identical'] for r in rows)
    print(f'[regenerate] {same}/{len(rows)} generated files byte-identical to the accepted baseline')
    for r in rows:
        print(f'[regenerate]   {"same" if r["identical"] else "DIFFERS"}  {r["file"]}')
    rv = work / 'CODEX_INDEPENDENT_REVIEW.regenerated.json'
    rc, o = run(REVIEW, {'TEKA_PEDAGOGY_DATA': ped, 'TEKA_REVIEW_OUT': rv, 'TEKA_SOURCE_CACHE': CACHE})
    s, same_hashes, unexpected = compare_review(rv) if rv.is_file() else ({'checks_failed': ['not run'], 'checks_skipped': []}, False, [o])
    (out / 'comparison.json').write_text(json.dumps({'generated_files': rows, 'carried_unchanged': CARRIED,
                                                    'independent_review_summary': s}, indent=1) + '\n', encoding='utf-8')
    ok = same == len(rows) and not s['checks_failed'] and same_hashes and not unexpected
    if s['checks_skipped'] and args.require_sources:
        ok = False
    print('[regenerate] RESULT:', 'PASS' if ok else 'FAIL', f'(outputs in {out})')
    return 0 if ok else 1


def cmd_sources(args):
    src = json.loads((FIXTURES / 'official_sources.json').read_text(encoding='utf-8'))['sources']
    if args.action == 'status':
        st = source_status()
        return 0 if all(v == 'ok' for v in st.values()) else 1
    CACHE.mkdir(exist_ok=True)
    for sid, s in src.items():
        dst = CACHE / s['cache_file']
        if dst.is_file() and sha(dst) == s['sha256']:
            continue
        if args.action == 'seed':
            for d in args.src or []:
                cands = [pathlib.Path(d) / s['cache_file']] + sorted(pathlib.Path(d).glob('*.pdf'))
                hit = next((c for c in cands if c.is_file() and sha(c) == s['sha256']), None)
                if hit:
                    shutil.copyfile(hit, dst)
                    print(f'[sources] {sid}: seeded from {hit} (hash verified)')
                    break
        elif args.action == 'fetch':
            if not s['direct_download']:
                print(f'[sources] {sid}: no direct URL; download manually from {s["url"]} into {dst}')
                continue
            tmp = dst.with_suffix('.part')
            with urllib.request.urlopen(s['url'], timeout=60) as r:
                tmp.write_bytes(r.read())
            if sha(tmp) == s['sha256']:
                tmp.replace(dst)
                print(f'[sources] {sid}: fetched and hash verified')
            else:
                tmp.unlink()
                print(f'[sources] {sid}: fetched bytes do NOT match the pinned SHA-256; discarded')
    st = source_status()
    return 0 if all(v == 'ok' for v in st.values()) else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('check', help='read-only check of the accepted baseline (both validators)')
    c.add_argument('--require-sources', action='store_true', help='fail instead of skipping when source PDFs are not cached')
    c.add_argument('--keep', help='copy the scratch validator outputs to this new folder')
    g = sub.add_parser('regenerate', help='regenerate into an isolated folder and compare with the accepted baseline')
    g.add_argument('--out', required=True)
    g.add_argument('--require-sources', action='store_true')
    s = sub.add_parser('sources', help='official source-PDF cache')
    s.add_argument('action', choices=['status', 'seed', 'fetch'])
    s.add_argument('--from', dest='src', action='append', help='local folder holding already-downloaded PDFs (seed)')
    args = ap.parse_args()
    return {'check': cmd_check, 'regenerate': cmd_regenerate, 'sources': cmd_sources}[args.cmd](args)


if __name__ == '__main__':
    sys.exit(main())
