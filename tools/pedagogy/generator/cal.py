# Teka Edu 2026-2027 supplemental calendar (local dates, Africa/Kinshasa, UTC+1, no DST).
import datetime as dt

START = dt.date(2026, 9, 1)
END = dt.date(2027, 7, 2)
HOLIDAY_MD = ['01-01', '01-04', '01-16', '01-17', '04-06', '05-01', '05-17', '06-30', '08-01', '12-25']
SCHOOL_BREAKS = [
    ('2026-11-05', '2026-11-07', 'RDC school break (first term short break)'),
    ('2026-12-23', '2027-01-09', 'RDC school break (Christmas / New Year)'),
    ('2027-02-18', '2027-02-20', 'RDC school break (second term short break)'),
    ('2027-03-22', '2027-04-03', 'RDC school break (Easter)'),
]
# Teka planning periods (used for vocabulary-corpus pacing); boundaries follow RDC breaks.
PERIODS = [
    ('P1', '2026-09-01', '2026-11-04', 'P1 Foundations'),
    ('P2', '2026-11-05', '2026-12-22', 'P2 Building'),
    ('P3', '2026-12-23', '2027-02-17', 'P3 Expanding'),
    ('P4', '2027-02-18', '2027-04-03', 'P4 Consolidating'),
    ('P5', '2027-04-04', '2027-07-02', 'P5 Integrating and year review'),
]
WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


def d(s):
    return dt.date.fromisoformat(s)


def period_of(day):
    for code, a, b, label in PERIODS:
        if d(a) <= day <= d(b):
            return code, label
    raise ValueError(day)


def build():
    rows = []
    day = START
    # Sunday holidays are observed on the previous day (a Saturday), per Ordinance 23-042 art. 2.
    observed_sat = {}
    y = START.year
    while day <= END:
        md = day.strftime('%m-%d')
        wd = day.weekday()
        reasons = []
        holiday = md in HOLIDAY_MD
        if holiday:
            reasons.append(f'RDC legal public holiday {md}')
        nxt = day + dt.timedelta(days=1)
        if wd == 5 and nxt.strftime('%m-%d') in HOLIDAY_MD and nxt.weekday() == 6:
            reasons.append(f'observance of Sunday holiday {nxt.strftime("%m-%d")} (previous-day rule)')
        if wd >= 5:
            reasons.insert(0, 'weekend')
        brk = ''
        for a, b, label in SCHOOL_BREAKS:
            if d(a) <= day <= d(b):
                brk = label
        eligible = wd < 5 and not holiday
        pcode, plabel = period_of(day)
        rows.append({
            'date': day.isoformat(),
            'weekday': WEEKDAYS[wd],
            'month': day.strftime('%Y-%m'),
            'iso_week': f'{day.isocalendar()[0]}-W{day.isocalendar()[1]:02d}',
            'eligible_teaching_date': 'yes' if eligible else 'no',
            'exclusion_reason': '; '.join(reasons) if not eligible else ('' if not reasons else '; '.join(reasons)),
            'legal_holiday_rule': md if holiday else '',
            'school_break': brk,
            'teka_continues_during_break': ('yes' if (brk and eligible) else ('' if not brk else 'n/a (not eligible)')),
            'period': pcode,
            'timezone': 'Africa/Kinshasa',
        })
        day = nxt
    # number eligible dates
    n = 0
    for r in rows:
        if r['eligible_teaching_date'] == 'yes':
            n += 1
            r['eligible_index'] = str(n)
        else:
            r['eligible_index'] = ''
    return rows


def eligible_dates():
    return [d(r['date']) for r in build() if r['eligible_teaching_date'] == 'yes']


if __name__ == '__main__':
    rows = build()
    el = [r for r in rows if r['eligible_teaching_date'] == 'yes']
    from collections import Counter
    c = Counter(r['month'] for r in el)
    wk = sum(1 for r in rows if r['weekday'] not in ('Saturday', 'Sunday'))
    hol_wk = [r['date'] for r in rows if r['legal_holiday_rule'] and r['weekday'] not in ('Saturday', 'Sunday')]
    print('calendar days', len(rows), 'weekdays', wk, 'weekday holidays', hol_wk, 'eligible', len(el))
    print([c[m] for m in sorted(c)])
    print('elapsed before 2026-10-25:', sum(1 for r in el if r['date'] < '2026-10-25'))
    print([r for r in rows if 'observance' in r['exclusion_reason']])
