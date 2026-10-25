# Render Markdown views of the Phase 1 data (frameworks, bridge appendix, inventory, progression tables).
import csv
import json
from collections import Counter, defaultdict

import paths

D = paths.data_dir()
O = paths.out_dir()
W = paths.work_dir()
J = json.load(open(f'{D}/competencies.json', encoding='utf-8'))
Q = json.load(open(f'{D}/QA_EVIDENCE_PHASE1.json', encoding='utf-8'))
meta = json.load(open(f'{W}/build_meta.json'))
recs = J['records']
by = {r['id']: r for r in recs}
DOM = ['LNG', 'MTH', 'PHY', 'ART', 'TSP', 'VIV', 'EVR']
cov = list(csv.DictReader(open(f'{D}/COVERAGE_MATRIX_2026_2027.csv', encoding='utf-8')))
BANNER = ('> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** '
          'Generated from `competencies.json` '
          '(schema 1.0.0, 2026-10-25). All `TK-*` identifiers are project-specific Teka Edu identifiers, **not** official '
          'French ministry codes. Objective texts are faithful French paraphrases of the source rows; "official examples" '
          'are paraphrased right-column examples (not objectives); activity types are Teka proposals (not lessons).')


def esc(t):
    return str(t).replace('|', '\\|').replace('\n', ' ')


def pre_txt(r):
    out = []
    for p in r['prerequisites']:
        if p.startswith('ENTRY:'):
            out.append('Entry criterion - ' + p[6:].strip())
        else:
            out.append(f'`{p}` ({by[p]["short_label_en"]})')
    return '<br>'.join(esc(x) for x in out)


def shared_rules_md():
    lines = ['| Code | Shared rule (referenced from records) |', '|---|---|']
    for k, v in J['shared_rules'].items():
        lines.append(f'| `{k}` | {esc(v)} |')
    return '\n'.join(lines)


def record_md(r):
    s = r.get('schedule')
    rows = [
        ('Source anchor', r['objective_row_anchor']),
        ('Level / age band', f"{r['level']} · {r['age_band_label']}" + (f" · {r['terminal_band_note']}" if r.get('terminal_band_note') else '')),
        ('Domain / subdomain', f"{r['domain_ref']} {r['domain_label_en']} / {r['subdomain']}"),
    ]
    if r.get('evar_objective_fr'):
        rows.append(('EVAR axis objective (FR)', r['evar_objective_fr']))
    rows += [
        ('Objective (FR paraphrase)', r['objective_fr']),
        ('Official examples (paraphrased; not objectives)', r['official_examples_note']),
        ('Prerequisites', None),
        ('Expected progression', r['progression']),
        ('Suggested activity types (Teka proposals)', '; '.join(r['suggested_activity_types'])),
        ('Observable success indicators [SR-IND] [SR-OBS]', '<br>'.join('- ' + x for x in r['observable_success_indicators'])),
        ('French-language support [SR-FR]', r['french_language_support']),
        ('Home adaptation', r['home_adaptation']),
        ('Limits', r['limits']),
    ]
    if r.get('context_limited'):
        rows.append(('Attainment rule (context-limited objective)', r['attainment_rule']))
    if r['record_type'] == 'target':
        rows.append(('Introduction stage', {1: '1 (Sep-Oct)', 2: '2 (Nov-Dec)', 3: '3 (Jan-Feb)', 4: '4 (Mar-mid Apr)'}[r['introduction_stage']]))
        rows.append(('Scheduled (coverage matrix)', f"first focus {s['first_focus']} · focus {', '.join(s['focus_dates'])} · revisit {', '.join(s['review_dates'])} · observe {', '.join(s['observe_dates'])}"))
    else:
        rows.append(('Used by (GS targets)', ', '.join(f'`{u}`' for u in r['used_by'])))
        rows.append(('Readiness-check dates (GS rows)', ', '.join(r['readiness_check_dates'])))
    out = [f"#### `{r['id']}` - {esc(r['short_label_en'])}", '', '| Field | Value |', '|---|---|']
    for k, v in rows:
        out.append(f'| {k} | {pre_txt(r) if v is None else esc(v)} |')
    out.append('')
    return '\n'.join(out)


def framework(level, rtype, title, intro):
    sel = [r for r in recs if r['level'] == level and r['record_type'] == rtype]
    lines = [f'# {title}', '', BANNER, '', intro, '']
    c = Counter(r['domain'] for r in sel)
    lines += ['## Record counts', '', '| Domain | Records | Subdomains (records) |', '|---|---|---|']
    for d in DOM:
        subs = Counter(r['subdomain'] for r in sel if r['domain'] == d)
        lines.append(f"| {J['domains'][d]['ref']} {J['domains'][d]['en']} | {c[d]} | " + '; '.join(f'{k} ({v})' for k, v in subs.items()) + ' |')
    lines.append(f'| **Total** | **{len(sel)}** | |')
    lines += ['', '## How to read a record', '',
              'Every record exposes all required fields: project id, level, domain, subdomain, source id, age band, PDF and printed '
              'page (curriculum; a page span when the objective text continues on the next page) or PDF page only (EVAR), section path, objective-row anchor, French objective paraphrase, '
              'prerequisites (valid ids or explicit observable entry criteria), progression, suggested activity types, observable '
              'success indicators, French-language support, home adaptation and limits. Codes in square brackets refer to the '
              'shared rules below; they complement, never replace, the record-specific text.', '',
              '## Shared rules', '', shared_rules_md(), '']
    for d in DOM:
        ds = [r for r in sel if r['domain'] == d]
        if not ds:
            continue
        lines += [f"## {J['domains'][d]['ref']} - {J['domains'][d]['en']}", '', f"*{J['domains'][d]['fr']}*", '']
        cur = None
        for r in ds:
            if r['subdomain'] != cur:
                cur = r['subdomain']
                lines += [f'### {cur}', '', f"Source section: {esc(r['section'])}", '']
            lines.append(record_md(r))
    return '\n'.join(lines) + '\n'


PS_INTRO = ('Scope: **every** "À aborder avant 4 ans" objective row of the consolidated 2026 cycle-1 programme (six domains) and '
            'every before-4 EVAR notion. No from-4 or from-5 row is a PS target; harder variants stay inside the before-4 '
            'objective (for example "voire quatre"). The PS child is approximately three years old; PS records prioritise '
            'oral French, concrete play, movement and manipulation; no letter-sound, reading or written-numeral writing '
            'objective exists for PS in the source and none is added.')
GS_INTRO = ('Scope: **every** "À partir de 5 ans ou dès que les apprentissages précédents ont pu être observés" objective row '
            '(six domains) and every from-5 EVAR notion, plus the two from-4 rows of "S\'éveiller à la diversité linguistique", '
            'a sub-section that has no from-5 table (terminal band). All other from-4 rows are inherited readiness bridges '
            'documented in `GS_READINESS_BRIDGE.md` and referenced from the prerequisites below; they are not an MS '
            'programme. The GS child is approximately five years old and previously attended English-medium preschool; '
            'records separate conceptual knowledge from French comprehension.')
BR_INTRO = ('This appendix lists **every** from-4 objective row ("À partir de 4 ans ou dès que les apprentissages précédents '
            'ont pu être observés") except the two terminal linguistic-diversity rows, as GS readiness bridges. Each bridge '
            'cites its before-4 basis (PS target ids), an observable entry check and the GS targets that depend on it. In the '
            'coverage matrix bridges appear only in `review_ids` as readiness checks before the first dependent focus; they '
            'are never `focus_ids`. A bridge that is "not yet seen" does not block the GS target: the parent uses easier '
            'variants inside the GS activities. Teka does not deliver a Moyenne Section programme.')

open(f'{O}/PS_COMPETENCY_FRAMEWORK.md', 'w', encoding='utf-8').write(
    framework('PS', 'target', 'PS Competency Framework - Petite Section (before age 4) - 2026-2027', PS_INTRO))
open(f'{O}/GS_COMPETENCY_FRAMEWORK.md', 'w', encoding='utf-8').write(
    framework('GS', 'target', 'GS Competency Framework - Grande Section (from age 5) - 2026-2027', GS_INTRO))
open(f'{O}/GS_READINESS_BRIDGE.md', 'w', encoding='utf-8').write(
    framework('GS', 'bridge', 'GS Readiness Bridge Appendix - inherited from-4 objectives (not an MS programme)', BR_INTRO))

# ---------------- source inventory
inv = J['source_row_inventory']
lines = ['# Source Objective Inventory - every objective row enumerated', '', BANNER, '',
         'Purpose: expose omissions by counting **every** left-column "Objectifs d\'apprentissage" row (curriculum) and every '
         '"Notions et compétences" item under each EVAR age-band objective, and mapping each one to exactly one record.', '',
         '## Method', '',
         '1. The full extracted texts (`curriculum.txt`, `evar.txt`) were read end to end.',
         '2. Because plain-text extraction interleaves the two table columns, column membership was verified from the PDF '
         'content streams: text runs were decoded (ToUnicode maps) and their x-coordinates read. Objectives start at x ~ 39 pt; '
         'examples start at x ~ 174 pt (vocabulary/syntax tables) or x ~ 300 pt (other tables). Helper scripts lived only in '
         '`/private/tmp/teka-phase1-audit/tools` and are not application code.',
         '3. Each row became one record: before-4 -> PS target; from-5 -> GS target; from-4 -> GS readiness bridge (except the '
         'two linguistic-diversity rows, terminal band -> GS target).',
         '4. The Claude-authored self-validator `validate.py` re-checks that each (sub-section, band) has rows 1..N exactly once '
         'and that every record\'s starting page matches the Codex reviewer page mapping (Codex\'s own independent review is recorded in `CODEX_INDEPENDENT_REVIEW.json`).',
         '5. Source pages are per record: a table that continues across pages is cited as a page range below, and an '
         'objective whose own text crosses a page break carries an explicit span (`source_pdf_page` .. `source_pdf_page_end`).', '',
         '## Column-attribution findings that change a naive reading', '',
         '- PS articulation: "Commencer à percevoir les distinctions entre des mots proches phonologiquement" is in the **examples** column (1 objective row, not 2).',
         '- Vocabulary tables (all bands): "Comprendre et utiliser les réseaux lexicaux / les mots..." lines are **examples**; objectives are the corpus row and the categorisation row.',
         '- Syntax tables: pronoun and tense lists (il/elle then je; tu, on; nous, vous; tense systems) are **examples**; they are preserved in each record\'s examples note because they carry the age progression.',
         '- From-4 written-production tables hold 5 "passer de l\'oral à l\'écrit" objectives and 1 "produire des écrits" objective; from-5 "produire des écrits" holds 6 objectives.',
         '- From-5 letter names include "Distinguer des lettres visuellement proches (b/d, c/e/o, p/q)" as an objective (3 rows).',
         '- "Connaitre le son des lettres" has no before-4 table; "Exprimer un rang ou une position" has no before-4 table; mass is introduced only from four; "S\'éveiller à la diversité linguistique" has no from-5 table.', '',
         '## Counts by domain and band', '', '| Domain | Before 4 (PS targets) | From 4 (GS bridges / terminal targets) | From 5 (GS targets) | Total rows |', '|---|---|---|---|---|']
dsub = defaultdict(lambda: [0, 0, 0])
for r in recs:
    dsub[r['domain']][{'A4-': 0, 'A4+': 1, 'A5+': 2}[r['age_band']]] += 1
tot = [0, 0, 0]
for d in DOM:
    a = dsub[d]
    tot = [x + y for x, y in zip(tot, a)]
    lines.append(f"| {J['domains'][d]['ref']} {J['domains'][d]['en']} | {a[0]} | {a[1]} | {a[2]} | {sum(a)} |")
lines.append(f'| **Total** | **{tot[0]}** | **{tot[1]}** | **{tot[2]}** | **{sum(tot)}** |')
lines += ['', 'From-4 column: 150 GS readiness bridges + 2 GS terminal targets (linguistic diversity) = 152 rows. From-5 column: 171 rows; GS targets = 171 + 2 = 173.', '',
          '## Row-level inventory', '', '| Domain | Sub-section (code) | Band | Source page (PDF / printed) | Rows | Record ids |', '|---|---|---|---|---|---|']
for d in DOM:
    for sub, bands in inv.items():
        rs = [r for r in recs if r['subdomain_code'] == sub and r['domain'] == d]
        if not rs:
            continue
        for band in ('A4-', 'A4+', 'A5+'):
            br = sorted([r for r in rs if r['age_band'] == band], key=lambda r: r['row_index'])
            if not bands[band]:
                lines.append(f"| {d} | {esc(rs[0]['subdomain'])} ({sub}) | {band} | - | 0 (no table in source) | - |")
                continue
            lo = min(r['source_pdf_page'] for r in br)
            hi = max(r['source_pdf_page_end'] for r in br)
            if d == 'EVR':
                pp = f'{lo} (EVAR PDF)' if lo == hi else f'{lo}-{hi} (EVAR PDF)'
            else:
                pp = f'{lo} / {lo - 1}' if lo == hi else f'{lo}-{hi} / {lo - 1}-{hi - 1}'
            lines.append(f"| {d} | {esc(rs[0]['subdomain'])} ({sub}) | {band} | {pp} | {bands[band]} | " + ', '.join(f"`{r['id']}`" for r in br) + ' |')
lines += ['', '## Numerical and age requirements preserved (sources: principles and "points de vigilance")', '',
          '| Requirement (paraphrased) | Source location | Where Teka records it |', '|---|---|---|',
          '| Vocabulary is a priority; use of at least 2,500 words by the end of GS (school-wide horizon) | CUR PDF p.7 / printed p.6 | TK-GS-LNG-VOC-01 (horizon, not a promise) |',
          '| Two word corpora per period in PS/MS, three in GS; monthly/per-period check of memorisation | CUR PDF p.8 / printed p.7 | TK-PS-LNG-VOC-01, TK-GS-LNG-VOC-01; ANNUAL_PROGRESSION corpus plan |',
          '| MS and GS memorise one text per week | CUR PDF p.12 / printed p.11 | TK-GS-ART-VOX-03, TK-GSB-LNG-DIS-03 |',
          '| At least five rhymes before 4; at least eight from 4; at least ten from 5 | CUR PDF p.32 / printed p.31 | TK-PS-ART-VOX-03, TK-GSB-ART-VOX-03, TK-GS-ART-VOX-03 |',
          '| At least two heritage musical works from 4; at least three from 5 | CUR PDF p.33-34 / printed p.32-33 | TK-GSB-ART-ECO-03, TK-GS-ART-ECO-03 |',
          '| Daily read-aloud and daily reading-for-pleasure time at school | CUR PDF p.16 / printed p.15 | DAILY_LESSON_SPECIFICATION story slot |',
          '| Before five the adult recasts pronunciation; after five trains by reformulation; 36 phonemes by end of maternelle | CUR PDF p.11 / printed p.10 | PRN records |',
          '| Counting rhyme 1-6 (before 4), 1-12 (from 4), to 30 (from 5) with back from 10 and by twos to 20 | CUR PDF p.39, 40, 42 | QTY rhyme records |',
          '| Quantities: to 3 (voire 4) before 4; to 6 from 4; to 10 (voire au-delà) from 5; numbers below five acquired in order over months | CUR PDF p.37-42 | QTY records |',
          '| Written numerals not before quantity sense; zero not introduced prematurely | CUR PDF p.37-38 | TK-PS-MTH-QTY-08 limits; TK-PS-MTH-QTY-01 limits |',
          '| Rank only from 4 (to 6) and from 5 (to 10) | CUR PDF p.43-44 | RNG records (no PS row) |',
          '| Assemblies: max 4 elements before 4; 5 from 4; solids 5 and plane shapes 8 from 5; no perspective drawings | CUR PDF p.47-48 | FRM records |',
          '| Length ordering max 5 from 5; mass only from 4; three masses from 5 | CUR PDF p.48-49 | GRD records |',
          '| Growing (evolving) patterns only from 5; formal notation not expected | CUR PDF p.50 | MOT records |',
          '| Letter sounds from 4 (some letters) and from 5 (letter-sound values of all letters; the plosives are exempted from this isolated correspondence benchmark only - articulation of p/b, t/d, k/g is a separate from-4 row and transparent words may contain plosives); official writing examples use the simplest links (simple vowels, fricatives s, f, v, z, r, liquid l) | CUR PDF p.14-15, 21 | LSN, PRN, PRE records |',
          '| Cursive introduced in MS or when the child is ready; capitals trained; transparent words only | CUR PDF p.18 | GES, PRE records |',
          '| Dictation to the adult every week from PS | CUR PDF p.19 | ORE records; daily specification |',
          '| Daily physical education of 30-45 minutes at school; 6-8 sessions minimum per activity | CUR PDF p.22 / printed p.21 | Not reproduced at home; LATE_START_CATCH_UP and DAILY_LESSON_SPECIFICATION limits |',
          '| Aquatic discovery targeted before 7 where possible | CUR PDF p.24 / printed p.23 | TK-GS-PHY-EQU-02 (major limitation) |',
          '| Time routines: day before 4, week from 4, year from 5 | CUR PDF p.53 / printed p.52 | TRP records |',
          '| EVAR: at least three specific sessions per year covering all objectives of the band | EVAR PDF p.5, 10, 12, 14 | Three EVAR specific sessions per level in the coverage matrix whose tags together cover every notion of the band (PS 7/7, GS 9/9; crosswalk in `ANNUAL_PROGRESSION_2026_2027.md`) |']
open(f'{O}/SOURCE_OBJECTIVE_INVENTORY.md', 'w', encoding='utf-8').write('\n'.join(lines) + '\n')

# ---------------- progression tables (included in ANNUAL_PROGRESSION)
months = sorted({r['month'] for r in cov})
pt = ['### Load and quality metrics (generated from QA_EVIDENCE_PHASE1.json - Claude-authored self-validation)', '',
      '| Metric | PS | GS |', '|---|---|---|']
M = Q['metrics']


def lm(lv, k):
    return M[f'{lv}_load'][k]


def om(lv, k):
    return M[f'{lv}_target_occurrences'][k]


hist = {lv: M[f'{lv}_load']['total_tags_histogram'] for lv in ('PS', 'GS')}
pt += [f"| Target objectives scheduled | {om('PS', 'targets')} | {om('GS', 'targets')} |",
       f"| Average tags per date: total (focus / revisit incl. GS readiness checks / observe) | {lm('PS', 'avg_total_tags')} ({lm('PS', 'avg_focus')} / {lm('PS', 'avg_review')} / {lm('PS', 'avg_observe')}) | {lm('GS', 'avg_total_tags')} ({lm('GS', 'avg_focus')} / {lm('GS', 'avg_review')} / {lm('GS', 'avg_observe')}) |",
       f"| Maximum integrated tags on a date (number of dates at that maximum) | {lm('PS', 'max_total_tags')} ({hist['PS'][str(lm('PS', 'max_total_tags'))]}) | {lm('GS', 'max_total_tags')} ({hist['GS'][str(lm('GS', 'max_total_tags'))]}) |",
       f"| Dates with no focus at all (consolidation days) | {lm('PS', 'days_without_focus')} | {lm('GS', 'days_without_focus')} |",
       f"| Touchpoints per target (min / average) | {om('PS', 'min_occurrences')} / {om('PS', 'avg_occurrences')} | {om('GS', 'min_occurrences')} / {om('GS', 'avg_occurrences')} |",
       f"| Minimum observations / revisits per target | {om('PS', 'min_observations')} / {om('PS', 'min_reviews')} | {om('GS', 'min_observations')} / {om('GS', 'min_reviews')} |",
       f"| Minimum spacing between planned formal checkpoints | {om('PS', 'min_gap_days')} days | {om('GS', 'min_gap_days')} days |",
       f"| Span from first to last touchpoint (min / average) | {om('PS', 'min_span_days')} / {om('PS', 'avg_span_days')} days | {om('GS', 'min_span_days')} / {om('GS', 'avg_span_days')} days |",
       f"| Minimum distinct months per target | {om('PS', 'min_distinct_months')} | {om('GS', 'min_distinct_months')} |",
       '', 'Tags are integrated competency tags, not separate activities (3-4 main activities per session; see `DAILY_LESSON_SPECIFICATION.md` section 1).', '']
pt += ['Documented exceptions to soft targets (hard rules still met):', '']
pt += [f"- `{e['rule']}`: {e['count']} - " + ', '.join(f'`{i}`' for i in e['ids']) for e in Q['exceptions']] or ['- none']
pt += ['', '### EVAR specific sessions (generated)', '', '| Level | Session 1 | Session 2 | Session 3 |', '|---|---|---|---|']
for lv in ('PS', 'GS'):
    pt.append(f"| {lv} | " + ' | '.join(meta[lv]['evar_sessions']) + ' |')
pt += ['', '### EVAR specific session coverage crosswalk (generated)', '',
       'EVAR PDF pp.10, 12 and 14 require the three specific sessions of each age band to address, together, **all** the '
       'objectives and associated notions/competencies of that band. This planning crosswalk lists every EVAR notion id '
       'tagged on each session date. It is not a dated lesson: activities, materials and dialogues are written only in the '
       'owner-approved monthly packages, where the tags of a session are integrated into 3-4 activities within the '
       'existing time budget. The specific sessions cumulatively revisit every notion; everyday integrated EVAR moments '
       'on other dates continue unchanged. `*` = touchpoint added by the Codex-directed all-notions correction '
       '(deepening or revisit of an already introduced notion, never a new introduction).', '',
       '| Level | Session | Date | EVAR notion ids tagged (role) |', '|---|---|---|---|']
ROLE = {'focus_ids': 'focus', 'review_ids': 'revisit', 'observe_ids': 'observe'}
for lv in ('PS', 'GS'):
    added = {(d, i) for d, _, i in meta[lv]['evar_all_notions_additions']}
    band = sorted(r['id'] for r in recs if r['level'] == lv and r['record_type'] == 'target' and r['domain'] == 'EVR')
    seen = []
    for n, d in enumerate(meta[lv]['evar_sessions'], 1):
        row = [x for x in cov if x['level'] == lv and x['date'] == d][0]
        tags = []
        for k, role in ROLE.items():
            for i in (row[k].split('|') if row[k] else []):
                if by[i]['domain'] == 'EVR':
                    first = by[i]['schedule']['first_focus'] == d
                    tags.append(f"`{i}`{'*' if (d, i) in added else ''} ({'introduction' if first else ('deepening' if role == 'focus' else role)})")
                    seen.append(i)
        pt.append(f'| {lv} | {n}/3 | {d} | ' + '; '.join(tags) + ' |')
    miss = sorted(set(band) - set(seen))
    dup = len(seen) - len(set(seen))
    pt.append(f"| {lv} | **union** | | **{len(set(seen) & set(band))}/{len(band)} band notions**; missing: {', '.join(miss) or 'none'}; "
              f"notions tagged on more than one session: {dup} (no repetition substitutes for a missing notion) |")
sa = meta.get('stage_adjustments', [])
pt += ['', '### Scheduler stage guard (generated)', '',
       ('Automatic stage lifts applied by the scheduler: none - every record stage is already chronologically consistent with its same-level prerequisites.'
        if not sa else 'Automatic stage lifts applied by the scheduler: ' + '; '.join(f'`{a}` {b}->{c}' for a, b, c in sa)), '']
for lvl in ('PS', 'GS'):
    tg = [r for r in recs if r['level'] == lvl and r['record_type'] == 'target']
    pt += [f'### {lvl}: introductions (first focus) per month and domain', '',
           '| Month | ' + ' | '.join(DOM) + ' | Total |', '|---|' + '---|' * (len(DOM) + 1)]
    for m in months:
        c = Counter(r['domain'] for r in tg if r['schedule']['first_focus'][:7] == m)
        pt.append(f'| {m} | ' + ' | '.join(str(c[d]) for d in DOM) + f' | {sum(c.values())} |')
    pt.append('')
    pt += [f'### {lvl}: monthly tag counts (all scheduled touchpoints)', '',
           '| Month | Dates | Focus | Revisit | Observe | Readiness checks | Avg tags/date |', '|---|---|---|---|---|---|---|']
    for m in months:
        rows = [r for r in cov if r['level'] == lvl and r['month'] == m]
        f = sum(len(r['focus_ids'].split('|')) if r['focus_ids'] else 0 for r in rows)
        rv = [i for r in rows for i in (r['review_ids'].split('|') if r['review_ids'] else [])]
        o = sum(len(r['observe_ids'].split('|')) if r['observe_ids'] else 0 for r in rows)
        b = sum(1 for i in rv if i.startswith('TK-GSB'))
        pt.append(f'| {m} | {len(rows)} | {f} | {len(rv) - b} | {o} | {b} | {round((f + len(rv) + o) / len(rows), 2)} |')
    pt.append('')
    pt += [f'### {lvl}: introductions by month (ids)', '']
    for m in months:
        ids = sorted([r for r in tg if r['schedule']['first_focus'][:7] == m], key=lambda r: r['schedule']['first_focus'])
        if ids:
            pt.append(f'- **{m}** ({len(ids)}): ' + '; '.join(f"`{r['id']}` {esc(r['short_label_en'])}" for r in ids))
    pt.append('')
open(f'{W}/progression_tables.md', 'w', encoding='utf-8').write('\n'.join(pt) + '\n')
print('markdown written')
