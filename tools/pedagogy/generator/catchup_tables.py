# Generated catch-up tables for LATE_START_CATCH_UP.md (worked example only; recomputed from the final matrix).
import csv
import json
from collections import defaultdict

import paths
D = paths.data_dir()
ENTRY = '2026-10-26'  # worked-example entry date; the actual entry date is owner-chosen and unknown
MAX_CHECKS_PER_DAY = 2
ENTRY_DAYS = 10
J = json.load(open(f'{D}/competencies.json', encoding='utf-8'))
recs = J['records']
by = {r['id']: r for r in recs}
cal = [r for r in csv.DictReader(open(f'{D}/calendar_2026_2027.csv', encoding='utf-8')) if r['eligible_teaching_date'] == 'yes']
elapsed = [r['date'] for r in cal if r['date'] < ENTRY]
cov = list(csv.DictReader(open(f'{D}/COVERAGE_MATRIX_2026_2027.csv', encoding='utf-8')))
dep = defaultdict(list)
for r in recs:
    if r['record_type'] == 'target':
        for p in r['prerequisites']:
            if p in by:
                dep[p].append(r)


def touch(r):
    s = r['schedule']
    return sorted(s['focus_dates'] + s['review_dates'] + s['observe_dates'])


el_t = {lvl: [r for r in recs if r['level'] == lvl and r['record_type'] == 'target' and r['schedule']['first_focus'] < ENTRY]
        for lvl in ('PS', 'GS')}
chk_events = [i for row in cov if row['level'] == 'GS' and row['date'] < ENTRY
              for i in (row['review_ids'].split('|') if row['review_ids'] else []) + (row['observe_ids'].split('|') if row['observe_ids'] else [])
              if i.startswith('TK-GSB')]
br = [r for r in recs if r['record_type'] == 'bridge' and r['readiness_check_dates'] and r['readiness_check_dates'][0] < ENTRY]
months = defaultdict(int)
for d in elapsed:
    months[d[:7]] += 1
out = ['#### Worked-example summary (generated from the final matrix)', '',
       '| Fact (entry on ' + ENTRY + ', illustrative) | Value |', '|---|---|',
       f'| Eligible dates per level before the entry | {len(elapsed)} (' + ', '.join(f'{m}: {n}' for m, n in sorted(months.items())) + f'; {elapsed[0]} to {elapsed[-1]}) |',
       f'| PS targets with first focus before the entry | {len(el_t["PS"])} of {sum(1 for r in recs if r["level"] == "PS" and r["record_type"] == "target")} |',
       f'| GS targets with first focus before the entry | {len(el_t["GS"])} of {sum(1 for r in recs if r["level"] == "GS" and r["record_type"] == "target")} |',
       f'| GS readiness-check tags scheduled before the entry | {len(chk_events)} tags on {len({row["date"] for row in cov if row["level"] == "GS" and row["date"] < ENTRY and "TK-GSB" in row["review_ids"] + row["observe_ids"]})} dates |',
       f'| Distinct GS readiness bridges first checked before the entry | {len(br)} |',
       f'| Entry-check capacity in about {ENTRY_DAYS} entry days at most {MAX_CHECKS_PER_DAY} checks/day | about {ENTRY_DAYS * MAX_CHECKS_PER_DAY} checks (so the bridge list below is a priority bank, not a two-week requirement) |',
       '']
for lvl in ('PS', 'GS'):
    rows = []
    for r in el_t[lvl]:
        ds = [d for d in dep[r['id']] if d['level'] == lvl]
        fut = [d['schedule']['first_focus'] for d in ds if d['schedule']['first_focus'] >= ENTRY]
        nxt = min(fut or ['9999'])
        rows.append((nxt, -len(ds), r))
    rows.sort(key=lambda x: (x[0], x[1], x[2]['domain'] != 'LNG'))
    out += [f'### {lvl}: targets first scheduled before {ENTRY} ({len(rows)}), ordered by catch-up priority', '',
            f'| Priority | Id | Label | Domain | Scheduled first focus | Dependents (same level) | Earliest dependent focus on/after {ENTRY} | Next scheduled touchpoint on/after {ENTRY} |',
            '|---|---|---|---|---|---|---|---|']
    for k, (nxt, nd, r) in enumerate(rows, 1):
        after = [d for d in touch(r) if d >= ENTRY]
        out.append(f"| {k} | `{r['id']}` | {r['short_label_en']} | {r['domain']} | {r['schedule']['first_focus']} | {-nd} | {nxt if nxt != '9999' else '-'} | {after[0] if after else '-'} |")
    out.append('')
bank = []
for r in br:
    nxt = min([d for u in r['used_by'] for d in touch(by[u]) if d >= ENTRY] or ['9999'])
    bank.append((nxt, r))
bank.sort(key=lambda x: (x[0], x[1]['id']))
out += [f'### GS: readiness-bridge priority bank - bridges first checked before {ENTRY} ({len(bank)})', '',
        f'A **priority bank**, not a completion list: pick at most {MAX_CHECKS_PER_DAY} relevant checks per day from the top, '
        'and defer the rest until just before the dependent target\'s next touchpoint. A "not yet seen" result leads to the '
        'easier bridge-level variant or deferral of the dependent objective, never to exclusion from the session.', '',
        f'| Rank | Bridge id | Label | Dependent GS targets | Earliest dependent touchpoint on/after {ENTRY} |', '|---|---|---|---|---|']
for k, (nxt, r) in enumerate(bank, 1):
    out.append(f"| {k} | `{r['id']}` | {r['short_label_en']} | {len(r['used_by'])} | {nxt if nxt != '9999' else '-'} |")
out.append('')
open(f'{paths.work_dir()}/catchup_tables.md', 'w', encoding='utf-8').write('\n'.join(out))
print('catchup', len(elapsed), {k: len(v) for k, v in el_t.items()}, 'check tags', len(chk_events), 'bridges', len(br))
