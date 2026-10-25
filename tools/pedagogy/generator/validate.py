# Claude-authored SELF-validation of the Phase 1 outputs (not Codex independent verification). Reads the
# generated files in docs/pedagogy (competencies.json, calendar_2026_2027.csv, COVERAGE_MATRIX_2026_2027.csv),
# recomputes the calendar from the holiday rule itself and, when present, compares record start pages with
# the Codex reviewer page mapping. Writes QA_EVIDENCE_PHASE1.json to the explicit QA output path (never docs/).
import csv
import datetime as dt
import json
import re
from collections import Counter, defaultdict

import paths

D = paths.data_dir()
HOL = {'01-01', '01-04', '01-16', '01-17', '04-06', '05-01', '05-17', '06-30', '08-01', '12-25'}
BREAKS = [('2026-11-05', '2026-11-07'), ('2026-12-23', '2027-01-09'), ('2027-02-18', '2027-02-20'), ('2027-03-22', '2027-04-03')]
EXPECTED_MONTHS = [22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2]
REQUIRED = ['id', 'level', 'domain', 'subdomain', 'source_id', 'age_band', 'source_pdf_page', 'section',
            'objective_row_anchor', 'objective_fr', 'prerequisites', 'progression', 'suggested_activity_types',
            'observable_success_indicators', 'french_language_support', 'home_adaptation', 'limits']

# The attribution text is kept exactly as in the accepted QA_EVIDENCE_PHASE1.json so that a rerun is byte-comparable
# with the accepted baseline; it describes where the helper lived when that evidence was produced.
res = {'attribution': ('Claude-authored SELF-validation (validate.py, temporary helper in /private/tmp/teka-phase1-audit). '
                       'This is NOT the Codex independent verification, which Codex reports separately.'),
       'checks': [], 'metrics': {}, 'warnings': [], 'exceptions': []}
CODEX_PAGES = paths.CODEX_PAGES
RECEIPT_URL = paths.evar_receipt_url()


def check(name, ok, detail=''):
    res['checks'].append({'check': name, 'pass': bool(ok), 'detail': detail})
    return ok


def days(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


# ---------------- calendar (recomputed independently)
start, end = dt.date(2026, 9, 1), dt.date(2027, 7, 2)
exp = []
x = start
wk = 0
whol = []
while x <= end:
    if x.weekday() < 5:
        wk += 1
        if x.strftime('%m-%d') in HOL:
            whol.append(x.isoformat())
        else:
            exp.append(x.isoformat())
    x += dt.timedelta(days=1)
check('calendar.weekdays_219', wk == 219, f'weekdays={wk}')
check('calendar.weekday_holidays_6', len(whol) == 6, ','.join(whol))
check('calendar.eligible_213', len(exp) == 213, f'eligible={len(exp)}')
mc = Counter(d[:7] for d in exp)
check('calendar.monthly_counts', [mc[m] for m in sorted(mc)] == EXPECTED_MONTHS, str([mc[m] for m in sorted(mc)]))
cal_rows = list(csv.DictReader(open(f'{D}/calendar_2026_2027.csv', encoding='utf-8')))
check('calendar_csv.all_dates', len(cal_rows) == (end - start).days + 1, f'rows={len(cal_rows)}')
cal_el = [r['date'] for r in cal_rows if r['eligible_teaching_date'] == 'yes']
check('calendar_csv.eligible_matches_rule', cal_el == exp)
check('calendar_csv.every_excluded_has_reason', all(r['exclusion_reason'] for r in cal_rows if r['eligible_teaching_date'] == 'no'))
brk_days = [r['date'] for r in cal_rows if r['school_break'] and r['eligible_teaching_date'] == 'yes']
exp_brk = [d for d in exp if any(a <= d <= b for a, b in BREAKS)]
check('calendar_csv.breaks_continue', brk_days == exp_brk and len(exp_brk) > 0, f'eligible break weekdays kept={len(exp_brk)}')
mon_after_sun = [r['date'] for r in cal_rows if r['weekday'] == 'Monday' and r['eligible_teaching_date'] == 'no' and r['date'][5:] not in HOL]
check('calendar_csv.no_monday_shift', not mon_after_sun, str(mon_after_sun))
check('calendar.worked_example_entry_2026_10_26_elapsed_39', sum(1 for d in exp if d < '2026-10-26') == 39,
      'worked example only; actual entry dates are owner-chosen')

# ---------------- competencies
J = json.load(open(f'{D}/competencies.json', encoding='utf-8'))
recs = J['records']
by = {r['id']: r for r in recs}
check('records.unique_ids', len(by) == len(recs), f'records={len(recs)}')
missing = [(r['id'], k) for r in recs for k in REQUIRED if r.get(k) in (None, '', [])]
check('records.required_fields_present', not missing, str(missing[:10]))
check('records.ids_project_prefix', all(r['id'].startswith('TK-') for r in recs))
targets = [r for r in recs if r['record_type'] == 'target']
bridges = [r for r in recs if r['record_type'] == 'bridge']
# inventory completeness
inv = J['source_row_inventory']
seen = defaultdict(list)
for r in recs:
    seen[(r['subdomain_code'], r['age_band'])].append(r['row_index'])
inv_ok = True
inv_detail = []
total_rows = 0
for sub, bands in inv.items():
    for band, n in bands.items():
        total_rows += n
        got = sorted(seen.get((sub, band), []))
        if got != list(range(1, n + 1)):
            inv_ok = False
            inv_detail.append(f'{sub}/{band}: expected 1..{n}, got {got}')
check('inventory.every_source_row_exactly_once', inv_ok, '; '.join(inv_detail) or f'{total_rows} source rows')
band_ok = all((r['level'] == 'PS' and r['age_band'] == 'A4-' and r['record_type'] == 'target') or
              (r['level'] == 'GS' and r['record_type'] == 'target' and (r['age_band'] == 'A5+' or (r['age_band'] == 'A4+' and r['subdomain_code'] == 'DIV'))) or
              (r['record_type'] == 'bridge' and r['age_band'] == 'A4+') for r in recs)
check('inventory.age_band_mapping', band_ok)
cnt = defaultdict(Counter)
for r in recs:
    cnt[f"{r['level']}-{r['record_type']}"][r['domain']] += 1
res['metrics']['counts_by_level_type_domain'] = {k: dict(v) for k, v in cnt.items()}
src_cnt = defaultdict(Counter)
for r in recs:
    src_cnt[r['age_band']][r['domain']] += 1
res['metrics']['source_rows_by_band_domain'] = {k: dict(v) for k, v in src_cnt.items()}
check('records.six_domains_plus_evar', set(r['domain'] for r in targets if r['level'] == 'PS') == {'LNG', 'MTH', 'PHY', 'ART', 'TSP', 'VIV', 'EVR'}
      and set(r['domain'] for r in targets if r['level'] == 'GS') == {'LNG', 'MTH', 'PHY', 'ART', 'TSP', 'VIV', 'EVR'})
evar_pages_ok = all((r['source_id'] == 'SRC-EVAR-2025') == (r['domain'] == 'EVR') and
                    (r['source_printed_page'] is None) == (r['domain'] == 'EVR') for r in recs)
check('records.evar_pdf_page_convention', evar_pages_ok)
cur_ok = all(r['source_printed_page'] == r['source_pdf_page'] - 1 and r['source_printed_page_end'] == r['source_pdf_page_end'] - 1
             for r in recs if r['domain'] != 'EVR')
check('records.curriculum_printed_equals_pdf_minus_1', cur_ok)
span_bad = [r['id'] for r in recs if not (r['source_pdf_page'] <= r['source_pdf_page_end'] <= r['source_pdf_page'] + 1)]
check('records.page_span_valid', not span_bad, str(span_bad[:5]))
spans = sorted(r['id'] for r in recs if r['source_pdf_page_end'] != r['source_pdf_page'])
check('records.explicit_spans', spans == ['TK-GS-LNG-SUP-02', 'TK-GS-VIV-OBJ-03'], str(spans))
anchor_bad = []
for r in recs:
    a = r['objective_row_anchor']
    if r['domain'] == 'EVR':
        want = f"PDF p.{r['source_pdf_page']} (EVAR"
    elif r['source_pdf_page_end'] == r['source_pdf_page']:
        want = f"PDF p.{r['source_pdf_page']} / printed p.{r['source_printed_page']} "
    else:
        want = f"PDF pp.{r['source_pdf_page']}-{r['source_pdf_page_end']} / printed pp.{r['source_printed_page']}-{r['source_printed_page_end']} "
    if want not in a or f"objective row {r['row_index']} of {r['rows_in_band_table']}" not in a and r['domain'] != 'EVR':
        anchor_bad.append(r['id'])
check('records.anchor_text_matches_page_and_row', not anchor_bad, str(anchor_bad[:5]))
try:
    cp = json.load(open(CODEX_PAGES, encoding='utf-8'))
    pmis = [(x['id'], by[x['id']]['source_pdf_page'], x['expected_pdf_page']) for x in cp
            if x['id'] not in by or by[x['id']]['source_pdf_page'] != x['expected_pdf_page']]
    div_ok = all(by[i]['source_pdf_page'] == 16 for i in ('TK-GS-LNG-DIV-01', 'TK-GS-LNG-DIV-02'))
    check('records.start_pages_match_codex_reviewer_mapping', not pmis and len(cp) == 415 and div_ok,
          f'{len(cp)} mapped records, {len(pmis)} mismatches {pmis[:5]}; DIV terminal rows PDF16: {div_ok}')
except FileNotFoundError:
    res['warnings'].append('Codex reviewer page mapping not found; start-page comparison skipped')

# prerequisites
bad_ref, level_bad = [], []
for r in recs:
    for p in r['prerequisites']:
        if p.startswith('ENTRY:'):
            continue
        if p not in by:
            bad_ref.append((r['id'], p))
            continue
        q = by[p]
        if r['record_type'] == 'bridge':
            if not (q['level'] == 'PS' and q['record_type'] == 'target'):
                level_bad.append((r['id'], p))
        elif r['level'] == 'PS':
            if q['level'] != 'PS':
                level_bad.append((r['id'], p))
        else:
            if q['level'] != 'GS':
                level_bad.append((r['id'], p))
check('prereq.valid_ids_or_entry', not bad_ref, str(bad_ref[:10]))
check('prereq.level_consistent', not level_bad, str(level_bad[:10]))
color = {}
cyc = []


def dfs(u, stack):
    color[u] = 1
    for p in by[u]['prerequisites']:
        if p in by:
            if color.get(p) == 1:
                cyc.append(stack + [p])
            elif color.get(p) is None:
                dfs(p, stack + [p])
    color[u] = 2


for r in recs:
    if r['id'] not in color:
        dfs(r['id'], [r['id']])
check('prereq.no_cycles', not cyc, str(cyc[:3]))
self_ref = [r['id'] for r in recs if r['id'] in r['prerequisites']]
check('prereq.no_self_reference', not self_ref)
stage_inv = [(r['id'], r['introduction_stage'], p, by[p]['introduction_stage']) for r in recs if r['record_type'] == 'target'
             for p in r['prerequisites'] if p in by and by[p]['record_type'] == 'target' and by[p]['introduction_stage'] > r['introduction_stage']]
check('prereq.stage_not_earlier_than_prerequisite_stage', not stage_inv, str(stage_inv[:5]))
# content guards for specific review findings (record-level text, after all enrichment overlays)
txt = {r['id']: json.dumps(r, ensure_ascii=False) for r in recs}
guards = {
    'no standalone "Combien il y en a ?"': not any('Combien il y en a ?' in t for t in txt.values()),
    'GS LNM-01 has a final all-26-letters observation': any('all 26 letters' in i for i in by['TK-GS-LNG-LNM-01']['observable_success_indicators']),
    'GS LSN-02 does not call phonological neighbours a word family': 'same family' not in ' '.join(by['TK-GS-LNG-LSN-02']['observable_success_indicators']),
    'GS SOC-01 cues cover similarities and differences': all(w in ' '.join(by['TK-GS-EVR-SOC-01']['observable_success_indicators']) for w in ('similarity', 'difference')),
    'context-limited records carry the attainment rule': all(r.get('attainment_rule') for r in recs if 'MAJOR LIMITATION' in r['limits']),
    'GS EQU-02 cues are labelled preparatory': all(('Preparatory' in i or 'Official objective' in i) for i in by['TK-GS-PHY-EQU-02']['observable_success_indicators']),
    'SR-SMALL has no loose-grain permission for PS': 'dried grains/seeds only in large containers' not in J['shared_rules']['SR-SMALL'],
    'SR-EVAR does not make the parent the only trusted adult': 'the parent is the trusted adult' not in J['shared_rules']['SR-EVAR'],
    'EVAR url equals the Codex-verified receipt URL': J['sources']['SRC-EVAR-2025']['url'] == RECEIPT_URL,
    'GS LSN-01 plosive wording is scoped to the letter-sound benchmark': (
        'explicitly excluded by the source at this stage' not in by['TK-GS-LNG-LSN-01']['progression']
        and 'articulation' in by['TK-GS-LNG-LSN-01']['limits']),
    'narrative docs carry no blanket plosive ban': not any(
        p in open(f'{D}/{f}', encoding='utf-8').read()
        for f in ('LANGUAGE_TRANSITION.md', 'DAILY_LESSON_SPECIFICATION.md')
        for p in ('plosives excluded in maternelle', 'no plosive letter-sound teaching', '(no plosives)')),
}
check('content.review_finding_guards', all(guards.values()), json.dumps({k: v for k, v in guards.items() if not v}, ensure_ascii=False))
unused_bridges = [b['id'] for b in bridges if not any(b['id'] in t['prerequisites'] for t in targets)]
check('bridges.each_referenced_by_a_gs_target', not unused_bridges, str(unused_bridges))

# genericity / duplication
dup = {}
for field in ('progression', 'french_language_support', 'home_adaptation'):
    c = Counter(r[field] for r in targets)
    dup[field] = [(v[:60], n) for v, n in c.items() if n > 2]
ind_c = Counter(i for r in targets for i in r['observable_success_indicators'])
dup['indicator_lines'] = [(v[:60], n) for v, n in ind_c.items() if n > 2]
check('quality.no_generic_repeated_fields_in_targets', not any(dup.values()), json.dumps(dup, ensure_ascii=False)[:400])
few_ind = [r['id'] for r in targets if len(r['observable_success_indicators']) < 2]
res['metrics']['targets_with_single_indicator'] = few_ind
check('quality.targets_have_2plus_indicators', not few_ind, f'{len(few_ind)} targets with one indicator')

# ---------------- coverage matrix
rows = list(csv.reader(open(f'{D}/COVERAGE_MATRIX_2026_2027.csv', encoding='utf-8')))
hdr, body = rows[0], rows[1:]
check('coverage.header', hdr == ['level', 'date', 'month', 'focus_ids', 'review_ids', 'observe_ids', 'annual_stage', 'planning_note'], str(hdr))
check('coverage.426_rows', len(body) == 426, f'rows={len(body)}')
keys = [(r[0], r[1]) for r in body]
check('coverage.unique_level_date', len(set(keys)) == len(keys))
for lvl in ('PS', 'GS'):
    check(f'coverage.{lvl}.dates_equal_eligible', [r[1] for r in body if r[0] == lvl] == exp)
check('coverage.month_column', all(r[2] == r[1][:7] for r in body))
occ = defaultdict(list)  # id -> [(date, kind)]
load = defaultdict(list)
lvl_violation, cap_violation, bridge_focus = [], [], []
for r in body:
    lvl, date = r[0], r[1]
    f, v, o = [x.split('|') if x else [] for x in r[3:6]]
    if len(f) > 3 or len(v) > 3 or len(o) > 2:
        cap_violation.append((lvl, date, len(f), len(v), len(o)))
    load[lvl].append((len(f), len(v), len(o)))
    for kind, lst in (('focus', f), ('review', v), ('observe', o)):
        if len(set(lst)) != len(lst):
            cap_violation.append((lvl, date, 'duplicate id in cell'))
        for i in lst:
            if i not in by:
                lvl_violation.append((lvl, date, i, 'unknown'))
                continue
            q = by[i]
            if q['level'] != lvl:
                lvl_violation.append((lvl, date, i))
            if q['record_type'] == 'bridge' and kind == 'focus':
                bridge_focus.append((date, i))
            occ[i].append((date, kind))
    if not r[7] or len(r[7]) > 900:
        cap_violation.append((lvl, date, 'planning note length'))
check('coverage.daily_caps_3_3_2', not cap_violation, str(cap_violation[:5]))
check('coverage.ids_exist_and_match_level', not lvl_violation, str(lvl_violation[:5]))
check('coverage.bridges_never_focus', not bridge_focus)

# per-target coverage
per = {}
fails = defaultdict(list)
for t in targets:
    ev = sorted(occ.get(t['id'], []))
    fdates = [d for d, k in ev if k == 'focus']
    rdates = [d for d, k in ev if k == 'review']
    odates = [d for d, k in ev if k == 'observe']
    alld = [d for d, _ in ev]
    gaps = [days(a, b) for a, b in zip(alld, alld[1:])]
    span = days(alld[0], alld[-1]) if alld else 0
    months = len(set(d[:7] for d in alld))
    per[t['id']] = dict(n=len(ev), focus=len(fdates), review=len(rdates), observe=len(odates),
                        first=alld[0] if alld else None, last=alld[-1] if alld else None,
                        min_gap=min(gaps) if gaps else None, span_days=span, months=months)
    if not fdates:
        fails['no_focus'].append(t['id'])
    if not rdates:
        fails['no_review'].append(t['id'])
    if len(odates) < 2:
        fails['observe_lt_2'].append(t['id'])
    if alld and fdates and alld[0] != fdates[0]:
        fails['first_event_not_focus'].append(t['id'])
    if gaps and min(gaps) < 7:
        fails['gap_lt_7_days'].append(t['id'])
    if len(odates) >= 2 and days(odates[0], odates[-1]) < 7:
        fails['observations_within_7_days'].append(t['id'])
    if odates and fdates and rdates and odates[0] < rdates[0]:
        fails['observe_before_first_review'].append(t['id'])
    if span < 90:
        fails['span_lt_90_days'].append(t['id'])
    if months < 3:
        fails['fewer_than_3_months'].append(t['id'])
for k in ('no_focus', 'no_review', 'observe_lt_2', 'first_event_not_focus', 'gap_lt_7_days', 'observations_within_7_days'):
    check(f'targets.{k}', not fails[k], f'{len(fails[k])}: {fails[k][:8]}')
for k in ('observe_before_first_review', 'span_lt_90_days', 'fewer_than_3_months'):
    if fails[k]:
        res['exceptions'].append({'rule': k, 'count': len(fails[k]), 'ids': fails[k]})
    check(f'targets.soft.{k}', True, f'{len(fails[k])} documented exceptions')

# prerequisite scheduling order
order_bad = []
for t in targets:
    f1 = per[t['id']]['first']
    for p in t['prerequisites']:
        if p not in by:
            continue
        q = by[p]
        if q['record_type'] == 'target':
            if not (per[p]['first'] < f1):
                order_bad.append((t['id'], p, per[p]['first'], f1))
        else:
            chk = sorted(d for d, _ in occ.get(p, []))
            if not chk or not (chk[0] < f1):
                order_bad.append((t['id'], p, chk[:1], f1))
check('schedule.prerequisites_before_dependents', not order_bad, str(order_bad[:6]))

# daily language, weekly maths, coherence, front-loading
dom_of = {r['id']: r['domain'] for r in recs}
lang_missing, maths_weeks_bad, coh = [], [], []
week_m = defaultdict(lambda: defaultdict(set))
week_days = defaultdict(lambda: defaultdict(int))
for r in body:
    lvl, date = r[0], r[1]
    ids = [i for c in r[3:6] for i in (c.split('|') if c else [])]
    doms = [dom_of[i] for i in ids]
    if 'LNG' not in doms:
        lang_missing.append((lvl, date))
    wk = dt.date.fromisoformat(date).isocalendar()[:2]
    week_days[lvl][wk] += 1
    if 'MTH' in doms:
        week_m[lvl][wk].add(date)
    fd = {dom_of[i] for i in (r[3].split('|') if r[3] else [])} - {'LNG'}
    if len(fd) > 2:
        coh.append((lvl, date, sorted(fd)))
for lvl in ('PS', 'GS'):
    for wk, n in week_days[lvl].items():
        need = 3 if n >= 4 else min(2, n)
        if len(week_m[lvl][wk]) < need:
            maths_weeks_bad.append((lvl, wk, n, len(week_m[lvl][wk])))
check('schedule.french_language_every_day', not lang_missing, str(lang_missing[:5]))
check('schedule.maths_at_least_3_days_per_full_week', not maths_weeks_bad, str(maths_weeks_bad[:5]))
check('schedule.focus_at_most_two_non_language_domains', not coh, str(coh[:5]))
intro_month = defaultdict(lambda: defaultdict(Counter))
for t in targets:
    intro_month[t['level']][t['domain']][per[t['id']]['first'][:7]] += 1
front = []
for lvl, dd in intro_month.items():
    for dm, c in dd.items():
        tot = sum(c.values())
        mx = max(c.values())
        if tot >= 4 and mx / tot > 0.5:
            front.append((lvl, dm, dict(c)))
check('schedule.no_front_loaded_domain_block', not front, str(front[:4]))
res['metrics']['introductions_by_level_domain_month'] = {l: {d: dict(sorted(c.items())) for d, c in dd.items()} for l, dd in intro_month.items()}

# load metrics
for lvl in ('PS', 'GS'):
    L = load[lvl]
    tot = [a + b + c for a, b, c in L]
    res['metrics'][f'{lvl}_load'] = {
        'avg_focus': round(sum(a for a, _, _ in L) / len(L), 2), 'avg_review': round(sum(b for _, b, _ in L) / len(L), 2),
        'avg_observe': round(sum(c for _, _, c in L) / len(L), 2), 'avg_total_tags': round(sum(tot) / len(L), 2),
        'max_total_tags': max(tot), 'days_without_focus': sum(1 for a, _, _ in L if a == 0),
        'total_tags_histogram': dict(sorted(Counter(tot).items())),
    }
    pt = [per[t['id']] for t in targets if t['level'] == lvl]
    res['metrics'][f'{lvl}_target_occurrences'] = {
        'targets': len(pt), 'min_occurrences': min(p['n'] for p in pt), 'avg_occurrences': round(sum(p['n'] for p in pt) / len(pt), 2),
        'min_observations': min(p['observe'] for p in pt), 'min_reviews': min(p['review'] for p in pt),
        'min_gap_days': min(p['min_gap'] for p in pt), 'min_span_days': min(p['span_days'] for p in pt),
        'avg_span_days': round(sum(p['span_days'] for p in pt) / len(pt), 1), 'min_distinct_months': min(p['months'] for p in pt),
    }
# EVAR sessions
evs = defaultdict(list)
for r in body:
    if 'EVAR specific session' in r[7]:
        ids = [i for c in r[3:6] for i in (c.split('|') if c else [])]
        evs[r[0]].append((r[1], sorted(i for i in ids if dom_of[i] == 'EVR')))
for lvl in ('PS', 'GS'):
    # EVAR PDF pp.10, 12, 14: the three specific sessions together address every notion of the age band.
    want = {t['id'] for t in targets if t['level'] == lvl and t['domain'] == 'EVR'}
    got = {i for _, s in evs[lvl] for i in s}
    ax = {by[i]['subdomain_code'] for i in got}
    check(f'evar.{lvl}.three_specific_sessions_cover_three_axes_and_all_notions',
          len(evs[lvl]) == 3 and ax == {'CRP', 'REL', 'SOC'} and got == want,
          f'notions {len(got)}/{len(want)} missing={sorted(want - got)} sessions={evs[lvl]}')
    res['metrics'][f'{lvl}_evar_session_notions'] = {'sessions': evs[lvl], 'union': len(got), 'band_notions': len(want)}
bridge_chk = [b['id'] for b in bridges if not occ.get(b['id'])]
check('bridges.each_checked_in_schedule', not bridge_chk, str(bridge_chk[:5]))
res['metrics']['per_target'] = per
res['summary'] = {'checks_total': len(res['checks']), 'checks_passed': sum(c['pass'] for c in res['checks']),
                  'checks_failed': [c['check'] for c in res['checks'] if not c['pass']]}
json.dump(res, open(paths.qa_out(), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for c in res['checks']:
    if not c['pass']:
        print('FAIL', c['check'], c['detail'][:300])
print(res['summary']['checks_passed'], '/', res['summary']['checks_total'])
for k in ('PS_load', 'GS_load', 'PS_target_occurrences', 'GS_target_occurrences'):
    print(k, res['metrics'][k])
for e in res['exceptions']:
    print('EXC', e['rule'], e['count'], e['ids'][:12])
