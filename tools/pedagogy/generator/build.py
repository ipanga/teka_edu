# Build Teka Edu Phase 1 pedagogical data: competencies.json, calendar CSV, coverage CSV.
# Documentation generator (Claude-authored; originally a temporary Phase 1 helper, now versioned in tools/pedagogy).
import csv
import datetime as dt
import json
import os
import re
import sys
from collections import defaultdict, Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths
import cal
import common as C
import data_ps
import data_gs
import data_gsb
import enrich
import enrich_stage
import pages_fix

OUT = paths.out_dir()
# Direct official EVAR PDF URL, copied verbatim from the Codex Phase 1 receipt (now fixtures/official_sources.json)
# (Codex followed the official Eduscol link and downloaded these bytes; not re-fetched by the documentation agent).
EVAR_PDF_URL = ('https://www.education.gouv.fr/sites/default/files/document/Programme%20d%E2%80%99%C3%A9ducation%20%C3%A0'
                '%20la%20vie%20affective%20et%20relationnelle%20%C3%A0%20l%E2%80%99%C3%A9cole%20maternelle-405258.pdf')
EVAR_PDF_URL_STATUS = ('VERIFIED by Codex (independent supervisor) on 2026-10-25: Codex followed the official Eduscol cycle-1 '
                       'EVAR link, opened this Ministry PDF and downloaded it; the downloaded bytes match local_file_sha256. '
                       'Recorded from CODEX_VERIFIED_RECEIPT.json; not re-fetched by the documentation agent. url_context is '
                       'the official Eduscol page linking to the programme.')

# Objective-row inventory established from PDF text coordinates (left "Objectifs d'apprentissage" column).
ROWCOUNT = {
    'VOC': (2, 2, 2), 'SYN': (3, 3, 3), 'PRN': (1, 2, 2), 'DIS': (4, 4, 4), 'PHE': (2, 2, 2), 'PHM': (2, 3, 3),
    'LNM': (1, 2, 3), 'LSN': (0, 1, 2), 'DIV': (1, 2, 0), 'SUP': (2, 3, 2), 'CMP': (2, 2, 4), 'GES': (3, 5, 3),
    'ORE': (2, 5, 3), 'PRE': (2, 1, 6),
    'QTY': (9, 11, 12), 'RNG': (0, 3, 4), 'PRB': (1, 4, 6), 'FRM': (3, 2, 5), 'GRD': (2, 4, 5), 'MOT': (2, 4, 3),
    'DEP': (4, 4, 5), 'EQU': (2, 2, 3), 'EXP': (3, 3, 4), 'COO': (3, 3, 3),
    'DES': (2, 2, 4), 'GRA': (3, 3, 3), 'VOL': (4, 3, 2), 'IMG': (2, 3, 2), 'VOX': (3, 3, 3), 'INS': (3, 3, 3),
    'ECO': (2, 3, 3), 'PRA': (3, 3, 3), 'SPE': (2, 3, 3),
    'TRP': (4, 5, 6), 'CHR': (5, 2, 4), 'DUR': (3, 2, 3), 'EXS': (7, 6, 7), 'REP': (2, 4, 6), 'ENV': (1, 2, 3),
    'ANI': (3, 4, 4), 'COR': (3, 4, 3), 'OBJ': (4, 4, 6), 'MAT': (4, 3, 5),
    'CRP': (4, 3, 3), 'REL': (2, 7, 3), 'SOC': (1, 3, 3),
}
BANDIDX = {'A4-': 0, 'A4+': 1, 'A5+': 2}
DOMORDER = ['LNG', 'MTH', 'PHY', 'ART', 'TSP', 'VIV', 'EVR']


def dom(sub):
    return C.SECTIONS[sub][0]


def expand(ref, ctx):
    """ctx: 'PS' (PS targets), 'GS' (GS targets), 'GSB' (bridges -> PS basis)."""
    if ref.startswith('ENTRY:'):
        return ref
    lvl = {'PS': 'PS', 'GS': 'GS', 'GSB': 'PS'}[ctx]
    if ref.startswith('B:'):
        lvl, ref = 'GSB', ref[2:]
    elif ref.startswith('PS:'):
        lvl, ref = 'PS', ref[3:]
    parts = ref.split('-')
    if len(parts) == 2:
        parts = [dom(parts[0])] + parts
    return f'TK-{lvl}-{parts[0]}-{parts[1]}-{parts[2]}'


def rule_refs(*texts):
    return sorted(set(re.findall(r'SR-[A-Z]+', ' '.join(texts))))


def make(rec, level, rtype, ctx):
    sub = rec['sub']
    band = rec.get('band', 'A4-' if level == 'PS' else 'A5+')
    d, sub_en, section, pages = C.SECTIONS[sub]
    pdf = pages[band]
    is_evar = d == 'EVR'
    n = ROWCOUNT[sub][BANDIDX[band]]
    prefix = 'TK-GSB' if rtype == 'bridge' else f'TK-{level}'
    rid = f'{prefix}-{d}-{sub}-{rec["row"]:02d}'
    pre = [expand(p, ctx) for p in rec['pre']]
    if not pre:
        pre = [f'ENTRY: the source has no before-4 row for this objective; readiness is observed directly ({rec["ind"][0]})']
    pdf, pdf_end = pages_fix.PAGES.get(rid, (pdf, pdf))
    if is_evar:
        anchor = (f'{C.EVAR} PDF p.{pdf} (EVAR: PDF page numbering) · {section} · {C.BANDS[band].split(" (")[0]} · '
                  f'objectif « {C.EVAR_OBJECTIVES[(sub, band)]} » · notion/compétence {rec["row"]} of {n} (left column)')
        printed = printed_end = None
    else:
        pg = f'PDF p.{pdf} / printed p.{pdf - 1}' if pdf_end == pdf else \
            f'PDF pp.{pdf}-{pdf_end} / printed pp.{pdf - 1}-{pdf_end - 1} (objective text continues on the next page)'
        anchor = (f'{C.CUR} {pg} · {section} · {C.BANDS[band].split(" (")[0]} · '
                  f'objective row {rec["row"]} of {n} (left column "Objectifs d\'apprentissage")')
        printed, printed_end = pdf - 1, pdf_end - 1
    out = {
        'id': rid,
        'record_type': rtype,
        'level': level,
        'domain': d,
        'domain_label_en': C.DOMAINS[d][1],
        'domain_label_fr': C.DOMAINS[d][2],
        'domain_ref': C.DOMAINS[d][0],
        'subdomain_code': sub,
        'subdomain': sub_en,
        'source_id': C.EVAR if is_evar else C.CUR,
        'age_band': band,
        'age_band_label': C.BANDS[band],
        'source_pdf_page': pdf,
        'source_printed_page': printed,
        'source_pdf_page_end': pdf_end,
        'source_printed_page_end': printed_end,
        'section': section,
        'objective_row_anchor': anchor,
        'row_index': rec['row'],
        'rows_in_band_table': n,
        'column_attribution': 'Left-column objective verified from PDF text x-coordinates (objectives x~39 pt; examples x~174-301 pt).',
        'evar_objective_fr': C.EVAR_OBJECTIVES.get((sub, band)) if is_evar else None,
        'objective_fr': rec['obj'],
        'official_examples_note': rec['ex'],
        'prerequisites': pre,
        'progression': rec['prog'],
        'suggested_activity_types': rec['acts'],
        'suggested_activity_types_note': C.ACTIVITY_NOTE,
        'observable_success_indicators': rec['ind'],
        'french_language_support': rec['fr'],
        'home_adaptation': rec['home'],
        'limits': rec['lim'],
        'shared_rule_refs': rule_refs(rec['home'], rec['lim'], 'SR-IND SR-OBS SR-FR'),
        'short_label_en': rec['label'],
        'official_identifier_notice': 'Project-specific Teka identifier; not an official French ministry code.',
    }
    if 'MAJOR LIMITATION' in rec['lim']:
        out['context_limited'] = True
        out['attainment_rule'] = ('Source coverage only at home: home observations are home-preparatory evidence and never '
                                  'mark the official objective demonstrated; attainment requires authentic-setting evidence.')
    if rtype == 'target':
        out['introduction_stage'] = rec['stage']
        if band == 'A4+':
            out['terminal_band_note'] = ('This sub-section has no from-5 table in the source; the from-4 row is the '
                                         'highest stated objective and is treated as a GS target.')
    else:
        out['bridge_note'] = ('Inherited from-4 readiness for GS. Checked (observed) before dependent GS targets are '
                              'introduced; if not yet seen, practised through easier variants of the dependent GS '
                              'activities. Not an MS programme and not a scheduled teaching target.')
    return out


def build_records():
    recs = []
    for r in data_ps.RECS:
        recs.append(make(r, 'PS', 'target', 'PS'))
    for r in data_gs.RECS:
        recs.append(make(r, 'GS', 'target', 'GS'))
    for r in data_gsb.RECS:
        recs.append(make(r, 'GS', 'bridge', 'GSB'))
    apply_enrichment(recs)
    return recs


def apply_enrichment(recs):
    by = {r['id']: r for r in recs}
    for rid, extra in enrich.EXTRA_PRE.items():
        for p in extra:
            e = expand(p, 'GS')
            if e not in by[rid]['prerequisites']:
                by[rid]['prerequisites'].append(e)
    for rid, st in enrich_stage.STAGE_PS.items():
        by[rid]['introduction_stage'] = st
    for rid, st in enrich_stage.STAGE_GS.items():
        by[rid]['introduction_stage'] = st
    for rid, txt in enrich.IND2.items():
        by[rid]['observable_success_indicators'].append(txt)
    for rid, txt in enrich.HOME.items():
        by[rid]['home_adaptation'] = txt
    for rid, txt in enrich.LIM.items():
        by[rid]['limits'] = txt
    users = defaultdict(list)
    for r in recs:
        if r['record_type'] == 'target':
            for p in r['prerequisites']:
                if p.startswith('TK-GSB'):
                    users[p].append(r)
    for r in recs:
        if r['record_type'] != 'bridge':
            continue
        deps = users.get(r['id'], [])
        dep_txt = '; '.join(d['id'] + ' (' + d['short_label_en'] + ')' for d in deps) or 'no GS dependent'
        codes = re.findall(r'SR-[A-Z]+', r['home_adaptation'] + ' ' + r['limits'])
        rules = ' '.join('[' + x + ']' for x in dict.fromkeys(codes))
        terse = re.sub(r'\[SR-[A-Z]+\]', '', r['home_adaptation']).strip().rstrip('.')
        head = 'Home entry check in a warm-up: ' + r['suggested_activity_types'][0]
        if terse:
            head += ' (' + terse + ')'
        r['home_adaptation'] = (head + '. Checked before ' + dep_txt + '. ' + rules).strip()
        old_lim = '' if r['limits'].startswith('None specific') else r['limits']
        r['limits'] = ('Entry evidence only: if "' + r['observable_success_indicators'][0] + '" is not yet seen, the '
                       'child still takes part; the parent switches the dependent GS activity to its easier bridge-level '
                       'variant (a supported step inside the GS session) or defers the advanced objective, and does not '
                       'record the dependent target as demonstrated that day - no separate MS lesson. '
                       + old_lim).strip()
    for r in recs:
        r['shared_rule_refs'] = rule_refs(r['home_adaptation'], r['limits'], 'SR-IND SR-OBS SR-FR')


# ------------------------------------------------------------------ scheduling
WEEKDAY_FOCUS = {  # Monday=0
    0: {'LNG', 'MTH', 'ART'},
    1: {'LNG', 'PHY', 'TSP', 'EVR'},
    2: {'LNG', 'MTH', 'VIV'},
    3: {'LNG', 'ART', 'PHY', 'EVR'},
    4: {'LNG', 'MTH', 'TSP', 'VIV'},
}
CAP = {'focus': 3, 'review': 3, 'observe': 2}
DAYCAP = {'PS': 5, 'GS': 7}
ROUTINE_EXTRA = {'PS': 1, 'GS': 0}
STAGE_LOG = []
STAGE_WIN = {1: (0, 43), 2: (44, 86), 3: (87, 125), 4: (126, 150)}


class Plan:
    def __init__(self, level, dates):
        self.level = level
        self.dates = dates
        self.n = len(dates)
        self.day = [{'focus': [], 'review': [], 'observe': []} for _ in dates]
        self.events = defaultdict(list)  # id -> [(idx, kind, tag)]

    def total(self, i):
        return sum(len(v) for v in self.day[i].values())

    def gap_ok(self, rid, i, min_days=7):
        for j, _, _ in self.events[rid]:
            if abs((self.dates[i] - self.dates[j]).days) < min_days:
                return False
        return True

    def can(self, rid, i, kind, domain=None, min_days=7, strict_template=True, extra=0):
        if not (0 <= i < self.n):
            return False
        if len(self.day[i][kind]) >= CAP[kind]:
            return False
        if self.total(i) >= DAYCAP[self.level] + extra:
            return False
        if not self.gap_ok(rid, i, min_days):
            return False
        if kind == 'focus' and strict_template and domain not in WEEKDAY_FOCUS[self.dates[i].weekday()]:
            return False
        if kind == 'focus' and domain is not None:
            # keep the day coherent: at most two non-language domains in focus
            doms = {x[1] for x in self.day[i]['focus']}
            if domain != 'LNG' and len((doms | {domain}) - {'LNG'}) > 2:
                return False
        return True

    def has(self, j, d):
        return any(x[1] == d for k in self.day[j] for x in self.day[j][k])

    def week_idx(self, j):
        wk = self.dates[j].isocalendar()[:2]
        return [k for k in range(max(0, j - 6), min(self.n, j + 7)) if self.dates[k].isocalendar()[:2] == wk]

    def week_mdays(self, j):
        return sum(1 for k in self.week_idx(j) if self.has(k, 'MTH'))

    def week_need(self, j):
        n = len(self.week_idx(j))
        return 3 if n >= 4 else min(2, n)

    def put(self, rid, i, kind, domain, tag):
        self.day[i][kind].append((rid, domain, tag))
        self.events[rid].append((i, kind, tag))

    def search(self, rid, kind, domain, ideal, lo, hi, min_days=7, forward_first=True):
        """Load-aware placement: prefer dates near the ideal that are lightly loaded and match the
        weekday domain rotation; later dates are preferred to earlier ones."""
        ideal = max(lo, min(hi, ideal))
        for strict, radius in ((True, 8), (False, 8), (True, 10 ** 6), (False, 10 ** 6)):
            best = None
            for j in range(max(lo, ideal - radius), min(hi, ideal + radius) + 1):
                if not self.can(rid, j, kind, domain, min_days, strict_template=strict):
                    continue
                dist = j - ideal
                cost = (dist if dist >= 0 else -1.6 * dist) + 0.9 * self.total(j)
                if kind == 'focus':
                    cost += 1.5 * len(self.day[j]['focus'])
                if domain == 'LNG' and not self.has(j, 'LNG'):
                    cost -= 3
                if domain == 'MTH' and not self.has(j, 'MTH') and self.week_mdays(j) < self.week_need(j):
                    cost -= 3
                if best is None or cost < best[0]:
                    best = (cost, j)
            if best:
                return best[1]
        return None


def topo_order(targets, prereq_ids):
    ids = [t['id'] for t in targets]
    idset = set(ids)
    depth = {}

    def dep(x, seen=()):
        if x in depth:
            return depth[x]
        if x in seen:
            raise ValueError('cycle at ' + x)
        ps = [p for p in prereq_ids[x] if p in idset]
        depth[x] = 0 if not ps else 1 + max(dep(p, seen + (x,)) for p in ps)
        return depth[x]
    for x in ids:
        dep(x)
    return depth


def schedule(level, targets, bridges, dates):
    P = Plan(level, dates)
    byid = {t['id']: t for t in targets}
    prereq = {t['id']: [p for p in t['prerequisites'] if p.startswith('TK-')] for t in targets}
    depth = topo_order(targets, prereq)
    # effective stage: never earlier than any same-level prerequisite
    eff = {}

    def es(x):
        if x not in eff:
            ps = [p for p in prereq[x] if p in byid]
            eff[x] = max([byid[x]['introduction_stage']] + [es(p) for p in ps])
        return eff[x]
    for t in targets:
        if es(t['id']) != t['introduction_stage']:
            STAGE_LOG.append((t['id'], t['introduction_stage'], eff[t['id']]))
            t['introduction_stage'] = eff[t['id']]
    first_f = {}
    bridge_done = {}
    gs = level == 'GS'
    # order: by stage, then depth, then domain interleave
    order = []
    for st in (1, 2, 3, 4):
        group = [t for t in targets if t['introduction_stage'] == st]
        # interleave domains within each depth layer
        layers = defaultdict(list)
        for t in group:
            layers[depth[t['id']]].append(t)
        seq = []
        for dpt in sorted(layers):
            buckets = defaultdict(list)
            for t in layers[dpt]:
                buckets[t['domain']].append(t)
            rr = [buckets[dm] for dm in DOMORDER if buckets[dm]]
            k = 0
            while any(rr):
                for b in rr:
                    if b:
                        seq.append(b.pop(0))
        order.append((st, seq))
    for st, seq in order:
        lo, hi = STAGE_WIN[st]
        if gs and st == 1:
            lo = 2
        span = hi - lo + 1
        early = {'LNG': 0, 'MTH': 0}
        for i, t in enumerate(seq):
            rid, dm = t['id'], t['domain']
            ideal = lo + int((i + 0.5) * span / max(1, len(seq)))
            if st == 1 and dm in early:
                k = early[dm]
                early[dm] += 1
                if dm == 'LNG' and k < 10:
                    ideal = lo + k
                if dm == 'MTH' and k < 6:
                    ideal = lo + [1, 2, 3, 5, 6, 8][k]
            earliest = lo
            for p in prereq[rid]:
                if p in first_f:
                    # strictly later calendar date than the prerequisite's introduction (>= 2 eligible days)
                    earliest = max(earliest, first_f[p] + 2)
                elif p.startswith('TK-GSB'):
                    pass
                elif p in byid:
                    raise RuntimeError(f'{rid}: prerequisite {p} not yet introduced (ordering)')
            ideal = max(ideal, earliest)
            placed = None
            j = ideal
            tries = 0
            while placed is None and tries < 400:
                tries += 1
                f1 = None
                if st == 1 and dm == 'LNG' and tries == 1 and ideal - lo < 10 and P.can(rid, ideal, 'focus', dm, strict_template=False):
                    f1 = ideal  # first school week: one oral-language introduction per day
                if st == 1 and dm == 'MTH' and tries == 1 and early['MTH'] <= 6 and ideal - lo <= 8 and P.can(rid, ideal, 'focus', dm, strict_template=False):
                    f1 = ideal  # first school week: maths on several days
                if f1 is None:
                    f1 = P.search(rid, 'focus', dm, j, earliest, P.n - 30)
                if f1 is None:
                    break
                ok = True
                pending = [b for b in prereq[rid] if b.startswith('TK-GSB') and (b not in bridge_done or bridge_done[b] >= f1)]
                tmp = []
                for b in pending:
                    bi = None
                    for k in range(1, 15):
                        jj = f1 - k
                        if jj < 0:
                            break
                        if P.can(b, jj, 'review'):
                            bi = (jj, 'review')
                            break
                    if bi is None:
                        ok = False
                        break
                    P.put(b, bi[0], bi[1], 'BRIDGE', 'bridge-check')
                    tmp.append((b, bi))
                if ok:
                    for b, bi in tmp:
                        bridge_done[b] = min(bi[0], bridge_done.get(b, bi[0]))
                    placed = f1
                else:
                    for b, bi in tmp:  # roll back
                        P.day[bi[0]][bi[1]] = [x for x in P.day[bi[0]][bi[1]] if x[0] != b]
                        P.events[b] = [e for e in P.events[b] if e[0] != bi[0]]
                    j = f1 + 1
                    earliest = f1 + 1
            if placed is None:
                occ = [(k, P.total(k), len(P.day[k]['review']), len(P.day[k]['observe'])) for k in range(max(0, ideal-15), min(P.n, ideal+15))]
                raise RuntimeError(f'cannot place F1 for {rid} ideal={ideal} earliest={earliest} tries={tries} prereq={prereq[rid]} occ={occ}')
            P.put(rid, placed, 'focus', dm, 'F1')
            first_f[rid] = placed
            plan_rest(P, t, placed, gs)
    for t in sorted(targets, key=lambda t: -first_f[t['id']]):
        plan_rest_b(P, t, first_f[t['id']], gs)
    for b in bridges:
        if b['id'] not in bridge_done:
            bridge_done[b['id']] = None
    post_language_and_maths(P, targets, first_f, bridges)
    spiral_pass(P, targets)
    evar_sessions = mark_evar_sessions(P, targets, first_f)
    apply_evar_all_notions(P, targets, first_f, evar_sessions)
    return P, first_f, bridge_done, evar_sessions


def _place_seq(P, t, f1, seq):
    rid, dm = t['id'], t['domain']
    end = P.n - 1
    prev = max(e[0] for e in P.events[rid])
    for kind, off in seq:
        ideal = max(f1 + off, prev + 5)
        lo = prev + 1
        j = P.search(rid, kind, dm, ideal, lo, end)
        if j is None and kind == 'observe':
            for jj in range(lo, end + 1):
                if P.can(rid, jj, 'observe', dm, extra=1):
                    j = jj
                    break
        if j is None:
            alt = 'review' if kind == 'observe' else ('observe' if kind == 'review' else 'review')
            j = P.search(rid, alt, dm, ideal, lo, end)
            if j is None:
                continue
            kind = alt
        tag = {'focus': 'F2', 'review': 'R', 'observe': 'O'}[kind]
        P.put(rid, j, kind, dm, tag)
        prev = j


def seq_for(P, t, f1, gs, phase):
    end = P.n - 1
    room = end - 2 - f1
    priority = t['domain'] == 'LNG'
    if phase == 'A':
        seq = [('review', 7), ('observe', 20)] if gs else [('review', 8), ('observe', 22)]
    else:
        if gs:
            seq = [('focus', 42)] + ([('review', 54)] if priority else []) + [('observe', 64)]
        else:
            seq = [('focus', 45), ('review', 58), ('observe', 70)]
    last = 64 if gs else 70
    scale = min(1.0, room / last)
    return [(k, max(5, int(o * scale))) for k, o in seq]


def plan_rest(P, t, f1, gs):
    _place_seq(P, t, f1, seq_for(P, t, f1, gs, 'A'))


def plan_rest_b(P, t, f1, gs):
    _place_seq(P, t, f1, seq_for(P, t, f1, gs, 'B'))


def spiral_pass(P, targets):
    """Late-year spiral revisits only where the day still has spare capacity."""
    limit = 5 if P.level == 'PS' else 6
    end = P.n - 1
    for t in sorted(targets, key=lambda t: max(e[0] for e in P.events[t['id']])):
        rid = t['id']
        lastidx = max(e[0] for e in P.events[rid])
        if lastidx >= 175:
            continue
        lo = max(lastidx + 5, 176)
        for j in list(range(lo, end + 1)):
            if P.total(j) < limit and P.can(rid, j, 'review'):
                P.put(rid, j, 'review', t['domain'], 'R-spiral')
                break


def has_dom(P, i, d):
    return any(x[1] == d for k in P.day[i] for x in P.day[i][k])


def add_light(P, i, cands, first_f, extra=0, allow_focus=False):
    best = None
    for t in cands:
        rid = t['id']
        if first_f[rid] >= i:
            continue
        if not P.gap_ok(rid, i):
            continue
        last = max([e[0] for e in P.events[rid] if e[0] < i] or [-99])
        score = i - last
        if best is None or score > best[0]:
            best = (score, t)
    if best is None:
        return False
    t = best[1]
    has_prior_review = any(e[1] == 'review' and e[0] < i for e in P.events[t['id']])
    for kind in ('review', 'observe') + (('focus',) if allow_focus else ()):
        if kind == 'observe' and not has_prior_review:
            continue  # observe only after at least one revisit
        if len(P.day[i][kind]) < CAP[kind] and P.total(i) < DAYCAP[P.level] + extra:
            tag = {'review': 'R-routine', 'observe': 'O-routine', 'focus': 'F-routine'}[kind]
            P.put(t['id'], i, kind, t['domain'], tag)
            return True
    return False


def try_shift(P, i, cands, protect):
    """Move an existing light revisit of a candidate target into day i (keeps counts constant)."""
    for t in cands:
        rid = t['id']
        for (j, kind, tag) in sorted(P.events[rid], key=lambda e: abs(e[0] - i)):
            if kind != 'review' or tag in ('F1', 'F2') or j == i:
                continue
            first_rev = min([e[0] for e in P.events[rid] if e[1] == 'review'] or [10 ** 6])
            first_obs = min([e[0] for e in P.events[rid] if e[1] == 'observe'] or [10 ** 6])
            if j == first_rev and i > first_obs:
                continue  # a shift must not push the first revisit after the first observation
            if abs((P.dates[i] - P.dates[j]).days) > 21 or not protect(j, t):
                continue
            others = [e for e in P.events[rid] if e[0] != j]
            if any(abs((P.dates[i] - P.dates[e[0]]).days) < 7 for e in others):
                continue
            if e_before_intro(P, rid, i):
                continue
            if len(P.day[i]['review']) >= CAP['review'] or P.total(i) >= DAYCAP[P.level] + ROUTINE_EXTRA[P.level]:
                continue
            P.day[j]['review'] = [x for x in P.day[j]['review'] if x[0] != rid]
            P.events[rid] = others
            P.put(rid, i, 'review', t['domain'], tag)
            return True
    return False


def make_room(P, i, keep_domain):
    """Move one light revisit of another domain from day i to a nearby compatible day."""
    for kind in ('review', 'observe'):
        for (rid, dm, tag) in list(P.day[i][kind]):
            if dm in (keep_domain, 'BRIDGE') or tag in ('F1', 'F2'):
                continue
            if dm in ('LNG', 'MTH') and dom_count(P, i, dm) <= 1:
                continue  # never remove the day's only French or maths moment
            if tag == 'R' and not [e for e in P.events[rid] if e[1] == 'review' and e[0] < i]:
                continue  # keep each target's first revisit in place
            others = [e for e in P.events[rid] if e[0] != i]
            fidx = [e[0] for e in P.events[rid] if e[2] == 'F1']
            for d in sorted(range(-10, 11), key=abs):
                j = i + d
                if d == 0 or not (0 <= j < P.n) or (fidx and j <= fidx[0]):
                    continue
                if len(P.day[j][kind]) >= CAP[kind] or P.total(j) >= DAYCAP[P.level]:
                    continue
                if any(abs((P.dates[j] - P.dates[e[0]]).days) < 7 for e in others):
                    continue
                if kind == 'observe':
                    revs = [e[0] for e in others if e[1] == 'review']
                    if revs and j < min(revs):
                        continue  # an observation never moves before the first revisit
                    obs = sorted([e[0] for e in others if e[1] == 'observe'] + [j])
                    if len(obs) >= 2 and (P.dates[obs[-1]] - P.dates[obs[0]]).days < 7:
                        continue
                P.day[i][kind] = [x for x in P.day[i][kind] if x[0] != rid]
                P.events[rid] = others
                P.put(rid, j, kind, dm, tag)
                return True
    return False


def e_before_intro(P, rid, i):
    f = [e[0] for e in P.events[rid] if e[2] == 'F1']
    return bool(f) and i <= f[0]


def dom_count(P, j, d):
    return sum(1 for k in P.day[j] for x in P.day[j][k] if x[1] == d)


def post_language_and_maths(P, targets, first_f, bridges=()):
    lng = [t for t in targets if t['domain'] == 'LNG']
    mth = [t for t in targets if t['domain'] == 'MTH']
    for i in range(P.n):
        if has_dom(P, i, 'LNG'):
            continue
        if add_light(P, i, lng, first_f, ROUTINE_EXTRA[P.level]):
            continue
        if try_shift(P, i, lng, lambda j, t: dom_count(P, j, 'LNG') >= 2):
            continue
        # first GS days: a French-language readiness check counts as the day's language moment
        lb = [b for b in bridges if b['domain'] == 'LNG' and P.gap_ok(b['id'], i)]
        for b in lb:
            if len(P.day[i]['review']) < CAP['review']:
                P.put(b['id'], i, 'review', 'BRIDGE', 'bridge-check')
                break
        else:
            if not add_light(P, i, lng, first_f, 1):
                if make_room(P, i, 'LNG'):
                    add_light(P, i, lng, first_f, 1)
    weeks = defaultdict(list)
    for i, d in enumerate(P.dates):
        weeks[d.isocalendar()[:2]].append(i)
    wk_of = {i: d.isocalendar()[:2] for i, d in enumerate(P.dates)}

    def mdays(wk):
        return [i for i in weeks[wk] if has_dom(P, i, 'MTH')]

    def need(wk):
        n = len(weeks[wk])
        return 3 if n >= 4 else min(2, n)
    for wk, idxs in weeks.items():
        for i in sorted(idxs, key=lambda k: (0 if has_dom(P, k, 'LNG') else 1, P.total(k))):
            if len(mdays(wk)) >= need(wk):
                break
            if has_dom(P, i, 'MTH'):
                continue
            if add_light(P, i, mth, first_f, ROUTINE_EXTRA[P.level]):
                continue
            if try_shift(P, i, mth, lambda j, t: dom_count(P, j, 'MTH') >= 2 or len(mdays(wk_of[j])) > need(wk_of[j])):
                continue
            mb = [b for b in bridges if b['domain'] == 'MTH' and P.gap_ok(b['id'], i)]
            if mb and len(P.day[i]['review']) < CAP['review'] and not any(e_before_intro(P, x['id'], i) is False for x in mth if first_f[x['id']] < i):
                P.put(mb[0]['id'], i, 'review', 'BRIDGE', 'bridge-check')
                continue
            if not (make_room(P, i, 'MTH') and add_light(P, i, mth, first_f, ROUTINE_EXTRA[P.level])):
                add_light(P, i, mth, first_f, 1, allow_focus=True)
    for i in range(P.n):
        if not has_dom(P, i, 'LNG'):
            if not add_light(P, i, lng, first_f, ROUTINE_EXTRA[P.level]):
                if not try_shift(P, i, lng, lambda j, t: dom_count(P, j, 'LNG') >= 2):
                    if not (make_room(P, i, 'LNG') and add_light(P, i, lng, first_f, 1)):
                        add_light(P, i, lng, first_f, 1, allow_focus=True)


def mark_evar_sessions(P, targets, first_f):
    ev = [t for t in targets if t['domain'] == 'EVR']
    axes = {'CRP', 'REL', 'SOC'}
    # session 1 not before 2026-10-28 (eligible index 41): after the first weeks of adaptation and the late start
    windows = [(41, 70), (100, 130), (165, 200)]

    def axes_on(i):
        return {x[0].split('-')[3] for k in P.day[i] for x in P.day[i][k] if x[1] == 'EVR'}
    chosen = []
    for lo, hi in windows:
        best = None
        for i in range(lo, hi + 1):
            ax = axes_on(i)
            if not ax:
                continue
            nf = sum(1 for x in P.day[i]['focus'] if x[1] == 'EVR')
            key = (len(ax), nf, -P.total(i))
            if best is None or key > best[0]:
                best = (key, i)
        if best:
            chosen.append(best[1])
    for extra in (0, 1):
        covered = set().union(*[axes_on(i) for i in chosen]) if chosen else set()
        for ax in sorted(axes - covered):
            cands = [t for t in ev if t['subdomain_code'] == ax]
            for i in chosen[::-1]:
                if add_light(P, i, cands, first_f, extra):
                    break
    return chosen


# EVAR PDF pp.10, 12, 14: the three specific sessions must together address ALL notions/competencies of the age
# band. Codex-directed exact additions (delegation 04) on existing session dates: deepening or revisit only,
# never a new introduction; first focus dates, prerequisites and all other rows stay unchanged.
EVAR_ALL_NOTIONS = {
    'PS': [('2026-11-12', 'review', 'TK-PS-EVR-CRP-01'),
           ('2027-05-05', 'focus', 'TK-PS-EVR-REL-02')],
    'GS': [('2027-02-18', 'review', 'TK-GS-EVR-CRP-03'),
           ('2027-05-14', 'focus', 'TK-GS-EVR-REL-01'),
           ('2027-05-14', 'focus', 'TK-GS-EVR-SOC-01'),
           ('2027-05-14', 'focus', 'TK-GS-EVR-SOC-03')],
}
EVAR_TAG = {'focus': 'F-evar', 'review': 'R-evar'}


def apply_evar_all_notions(P, targets, first_f, chosen):
    byid = {t['id']: t for t in targets}
    pos = {d.isoformat(): i for i, d in enumerate(P.dates)}
    for d, kind, rid in EVAR_ALL_NOTIONS[P.level]:
        i = pos[d]
        assert i in chosen, (rid, d, 'not an EVAR specific session date')
        assert first_f[rid] < i, (rid, d, 'would precede the first introduction')
        assert len(P.day[i][kind]) < CAP[kind], (rid, d, 'cell cap')
        assert P.gap_ok(rid, i), (rid, d, '7-day spacing')
        P.put(rid, i, kind, byid[rid]['domain'], EVAR_TAG[kind])
    ev = {t['id'] for t in targets if t['domain'] == 'EVR'}
    hit = {x[0] for i in chosen for k in P.day[i] for x in P.day[i][k] if x[0] in ev}
    assert hit == ev, (P.level, sorted(ev - hit))


# ------------------------------------------------------------------ outputs
PS_THEMES = [
    ('P1', ['Bonjour ! La maison et la famille', 'Mon corps et mes vêtements']),
    ('P2', ['Les repas et la cuisine', 'Les jouets et les jeux qui bougent']),
    ('P3', ['Les animaux de la maison et de la ferme', 'Le temps qu\'il fait et les saisons d\'ici']),
    ('P4', ['Dehors : le jardin, les plantes, la cour', 'Les transports et la rue']),
    ('P5', ['Les émotions et les copains', 'Les histoires et leurs personnages']),
]
GS_THEMES = [
    ('P1', ['La rentrée : l\'école et le matériel', 'La maison, la famille et le quartier', 'Le corps, les vêtements et la santé']),
    ('P2', ['Les émotions et les sentiments des personnages', 'La cuisine, les aliments et les recettes', 'Les jeux et les sports']),
    ('P3', ['Les animaux et leurs milieux', 'Le temps, les saisons et le calendrier', 'Les contes : loups, ogres, sorcières et fées']),
    ('P4', ['Les plantes et le jardin', 'La ville, le quartier et les métiers', 'Les mots qui se ressemblent (proximité phonique)']),
    ('P5', ['Les transports, les voyages et la carte du monde', 'Les matières et les objets', 'Vers le CP : les mots de l\'école élémentaire']),
]


def theme_for(level, dates):
    themes = PS_THEMES if level == 'PS' else GS_THEMES
    out = {}
    byp = defaultdict(list)
    for i, d in enumerate(dates):
        byp[cal.period_of(d)[0]].append(i)
    for p, names in themes:
        idxs = byp[p]
        k = len(names)
        for n, i in enumerate(idxs):
            out[i] = (names[min(k - 1, n * k // len(idxs))], f'{p} corpus {min(k - 1, n * k // len(idxs)) + 1} of {k}')
    return out


def planning_note(P, i, labels, theme, evar_flag):
    parts = [f'Theme (Teka corpus proposal): «{theme[0]}» [{theme[1]}].']
    intro = [labels[x[0]] for x in P.day[i]['focus'] if x[2] == 'F1']
    deep = [labels[x[0]] for x in P.day[i]['focus'] if x[2] != 'F1']
    rev = [labels[x[0]] for x in P.day[i]['review'] if not x[0].startswith('TK-GSB')]
    rdy = [labels[x[0]] for k in ('review', 'observe') for x in P.day[i][k] if x[0].startswith('TK-GSB')]
    obs = [labels[x[0]] for x in P.day[i]['observe'] if not x[0].startswith('TK-GSB')]
    if intro:
        parts.append('Introduce: ' + '; '.join(intro) + '.')
    if deep:
        parts.append('Deepen: ' + '; '.join(deep) + '.')
    if not intro and not deep:
        parts.append('No new focus today: consolidation session (revisits, observations or readiness checks only).')
    if rev:
        parts.append('Quick revisit: ' + '; '.join(rev) + '.')
    if rdy:
        parts.append('Readiness check (inherited from-4 objective, observed in a warm-up, not taught as MS content): ' + '; '.join(rdy) + '.')
    if obs:
        parts.append('Observe: ' + '; '.join(obs) + '.')
    add_f = [x[0] for x in P.day[i]['focus'] if x[2] == EVAR_TAG['focus']]
    add_r = [x[0] for x in P.day[i]['review'] if x[2] == EVAR_TAG['review']]
    if add_f or add_r:
        what = ([', '.join(add_f) + ' added as deepening (not a new introduction)'] if add_f else []) + \
               ([', '.join(add_r) + ' added as a revisit'] if add_r else [])
        parts.append('EVAR all-notions touchpoint (EVAR PDF pp.10/12/14: the three sessions together address every '
                     'notion of the band): ' + '; '.join(what) + '; integrated in one coherent activity.')
    if evar_flag:
        parts.append(f'EVAR specific session {evar_flag}/3 (parent-led; see SR-EVAR).')
    parts.append('Daily French oral routine (greeting, comptine, story).')
    return ' '.join(parts)


def main():
    recs = build_records()
    ids = [r['id'] for r in recs]
    assert len(ids) == len(set(ids)), 'duplicate ids'
    dates = cal.eligible_dates()
    plans = {}
    for level in ('PS', 'GS'):
        targets = [r for r in recs if r['level'] == level and r['record_type'] == 'target']
        bridges = [r for r in recs if r['record_type'] == 'bridge'] if level == 'GS' else []
        plans[level] = schedule(level, targets, bridges, dates)
    labels = {r['id']: r['short_label_en'] for r in recs}
    # attach schedule summaries and bridge usage
    used_by = defaultdict(list)
    for r in recs:
        if r['record_type'] == 'target':
            for p in r['prerequisites']:
                if p.startswith('TK-GSB'):
                    used_by[p].append(r['id'])
    for r in recs:
        if r['record_type'] == 'bridge':
            r['used_by'] = sorted(used_by[r['id']])
            P = plans['GS'][0]
            ev = sorted(P.events.get(r['id'], []))
            r['readiness_check_dates'] = [dates[e[0]].isoformat() for e in ev]
        else:
            P = plans[r['level']][0]
            ev = sorted(P.events[r['id']])
            r['schedule'] = {
                'first_focus': dates[min(e[0] for e in ev if e[2] == 'F1')].isoformat(),
                'focus_dates': [dates[e[0]].isoformat() for e in ev if e[1] == 'focus'],
                'review_dates': [dates[e[0]].isoformat() for e in ev if e[1] == 'review'],
                'observe_dates': [dates[e[0]].isoformat() for e in ev if e[1] == 'observe'],
            }
    # competencies.json
    counts = defaultdict(lambda: defaultdict(int))
    for r in recs:
        key = f"{r['level']}-{r['record_type']}"
        counts[key][r['domain']] += 1
    doc = {
        'schema_version': '1.0.0',
        'generated_on': '2026-10-25',
        'status': ('CODEX-REVIEWED PHASE 1 BLUEPRINT - owner Phase 1 acceptance pending (NOT approved by the owner). '
                   'Final editorial corrections implemented by Claude; final textual spot-check by Codex pending.'),
        'qa_attribution': ('QA_EVIDENCE_PHASE1.json is Claude-authored SELF-validation; the Codex independent review '
                           '(35/35 named check categories) is recorded separately in CODEX_INDEPENDENT_REVIEW.json.'),
        'evidence_scope_rule': ('Observations of context-limited objectives (aquatic, meeting artists, SR-COLL elements) made '
                                'at home are home-preparatory evidence and never mark the official objective demonstrated.'),
        'identifier_notice': 'All TK-* identifiers are project-specific Teka Edu identifiers, not official French ministry codes.',
        'scope': 'PS targets = every before-4 objective row; GS targets = every from-5 objective row plus the two terminal from-4 linguistic-diversity rows; GS bridges = every other from-4 row as inherited readiness (no MS programme).',
        'sources': {
            C.CUR: {'title': "Programme d'enseignement de l'école maternelle (consolidated: BO n°41 of 31 Oct 2024 and BO n°19 of 7 May 2026)",
                    'url': 'https://eduscol.education.gouv.fr/sites/default/files/document/programme-cycle-1-consolide-127565.pdf',
                    'local_file_sha256': '15f244ef5937eaead0a4eb85cb11fceb34cb8a0ac0453ec0a6df5b12006bee8a',
                    'page_convention': 'source_pdf_page is the 1-based PDF page; source_printed_page = PDF page - 1 (printed folio).'},
            C.EVAR: {'title': "Programme d'éducation à la vie affective et relationnelle à l'école maternelle (février 2025)",
                     'url': EVAR_PDF_URL,
                     'url_status': EVAR_PDF_URL_STATUS,
                     'url_context': 'https://eduscol.education.gouv.fr/4341/enseigner-au-cycle-1',
                     'local_file_sha256': '7090b6e2cba1009b063a8bac2ab390f63cfc55aa38256b21e3024e897dba9a97',
                     'page_convention': 'EVAR citations use PDF page numbers only; source_printed_page is null.'},
        },
        'age_bands': C.BANDS,
        'domains': {k: {'ref': v[0], 'en': v[1], 'fr': v[2]} for k, v in C.DOMAINS.items()},
        'shared_rules': C.SHARED_RULES,
        'source_row_inventory': {s: {'A4-': v[0], 'A4+': v[1], 'A5+': v[2]} for s, v in ROWCOUNT.items()},
        'counts': {k: dict(v) for k, v in counts.items()},
        'records': recs,
    }
    with open(f'{OUT}/competencies.json', 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    # calendar CSV
    rows = cal.build()
    with open(f'{OUT}/calendar_2026_2027.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=['date', 'weekday', 'month', 'iso_week', 'eligible_teaching_date', 'eligible_index',
                                          'exclusion_reason', 'legal_holiday_rule', 'school_break', 'teka_continues_during_break',
                                          'period', 'timezone'])
        w.writeheader()
        for r in rows:
            w.writerow(r)
    # coverage CSV
    with open(f'{OUT}/COVERAGE_MATRIX_2026_2027.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['level', 'date', 'month', 'focus_ids', 'review_ids', 'observe_ids', 'annual_stage', 'planning_note'])
        for level in ('PS', 'GS'):
            P, first_f, bdone, evs = plans[level]
            th = theme_for(level, dates)
            for i, d in enumerate(dates):
                evar_flag = (evs.index(i) + 1) if i in evs else 0
                w.writerow([level, d.isoformat(), d.strftime('%Y-%m'),
                            '|'.join(x[0] for x in P.day[i]['focus']),
                            '|'.join(x[0] for x in P.day[i]['review']),
                            '|'.join(x[0] for x in P.day[i]['observe']),
                            cal.period_of(d)[1],
                            planning_note(P, i, labels, th[i], evar_flag)])
    # scheduling notes for docs
    meta = {lvl: {'evar_sessions': [dates[i].isoformat() for i in plans[lvl][3]],
                  'evar_all_notions_additions': EVAR_ALL_NOTIONS[lvl]} for lvl in plans}
    meta['stage_adjustments'] = STAGE_LOG
    with open(f'{paths.work_dir()}/build_meta.json', 'w') as f:
        json.dump(meta, f, indent=1)
    print('records', len(recs), {k: sum(v.values()) for k, v in counts.items()})
    print('evar sessions', meta)
    print('stage adjustments', STAGE_LOG)


if __name__ == '__main__':
    main()
