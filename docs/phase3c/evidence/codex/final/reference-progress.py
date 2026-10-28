"""Codex independent C1-C14 reference, plain Python over actual DB rows in memory.
Never writes records/ids/names/notes; callers persist comparisons and counts only.
"""
from collections import defaultdict

def calculate(sessions, events, links, observations, start, end, today, domain=None, domains=None):
    within=lambda d: d is not None and (start is None or start<=d) and d<=end
    ss={s['id']:s for s in sessions}
    ev=[e for e in events if e['session_id'] in ss]
    done=[e for e in ev if e['kind']=='activity_done']
    by_slot={}
    for e in done:
        key=(e['session_id'],e['activity_index'])
        if key in by_slot: raise AssertionError('Actual DB has duplicate authoritative completion')
        by_slot[key]=e
    period_done=[e for e in by_slot.values() if within(e['actual_local_date'])]
    closed=[s for s in sessions if s['status'] in ('completed','ended_partial') and within(s['closed_local_date'])]
    completed=[s for s in closed if s['status']=='completed']
    partial=[s for s in closed if s['status']=='ended_partial']
    latest={}
    for e in ev:
        sid=e['session_id']; latest[sid]=max(latest.get(sid,''),e['actual_local_date'])
    opened=[s for s in sessions if s['status'] in ('in_progress','paused') and within(latest.get(s['id']))]
    minutes=[s['self_reported_minutes'] for s in closed if s['self_reported_minutes'] is not None]
    months=defaultdict(lambda:{'learning_days':set(),'activities_done':0,'completed':0,'open':0,'ended_partial':0})
    for e in period_done:
        m=months[e['actual_local_date'][:7]];m['learning_days'].add(e['actual_local_date']);m['activities_done']+=1
    for field, records, date_key in [('completed',completed,'closed_local_date'),('ended_partial',partial,'closed_local_date')]:
        for s in records: months[s[date_key][:7]][field]+=1
    for s in opened: months[latest[s['id']][:7]]['open']+=1
    monthly={}
    for month,m in sorted(months.items()): monthly[month]={**m,'learning_days':len(m['learning_days']),'partial_month':month==today[:7]}
    lac=defaultdict(set)
    for l in links:
        key=(l['curriculum_revision_id'],l['competency_id'])
        if domain is None or (domains or {}).get(key)==domain:
            lac[(l['lesson_revision_id'],l['activity_index'])].add(key)
    exposure=defaultdict(set)
    for e in done:
        revision=e['source_lesson_revision_id'] or ss[e['session_id']]['planned_lesson_revision_id']
        slot=e['source_activity_index'] if e['source_activity_index'] is not None else e['activity_index']
        for comp in lac[(revision,slot)]: exposure[comp].add(e['actual_local_date'])
    introduced={c:min(ds) for c,ds in exposure.items() if within(min(ds))}
    revisited={c:sorted(d for d in ds if within(d) and d>min(ds)) for c,ds in exposure.items() if any(within(d) and d>min(ds) for d in ds)}
    practised={c:sorted(d for d in ds if within(d)) for c,ds in exposure.items() if any(within(d) for d in ds)}
    assert set(introduced)|set(revisited)==set(practised)
    obs=[o for o in observations if domain is None or (domains or {}).get((o['curriculum_revision_id'],o['competency_id']))==domain]
    asof=[o for o in obs if o['observed_on']<=end]
    superseded={o['supersedes_observation_id'] for o in asof if o['supersedes_observation_id'] is not None}
    effective=[o for o in asof if o['id'] not in superseded]
    dimensions={}
    for field in ('concept','comprehension','production'):
        grouped=defaultdict(list)
        for o in effective:
            if o[field]!='not_observed':grouped[(o['curriculum_revision_id'],o['competency_id'])].append(o)
        dims={}
        for key,records in grouped.items():
            newest=max(records,key=lambda o:(o['observed_on'],o['recorded_at'],o['id']))
            dims[key]={'value':newest[field],'date':newest['observed_on'],'effective_observations':len(records)}
        dimensions[field]=dims
    help_counts={k:sum(1 for o in effective if within(o['observed_on']) and o['help']==k) for k in ('independent','prompted','modelled')}
    superseders={o['supersedes_observation_id']:o for o in obs if o['supersedes_observation_id'] is not None}
    history=[{'row':o,'superseded_by':superseders.get(o['id']),'effective_asof':o['id'] not in superseded and o['observed_on']<=end} for o in sorted(obs,key=lambda o:(o['observed_on'],o['recorded_at'],o['id'])) if within(o['observed_on'])]
    return {'C1':len({e['actual_local_date'] for e in period_done}),'C2':len(completed),'C3':{'open':len(opened),'ended_partial':len(partial)},'C4':len(period_done),'C5':{'minutes':sum(minutes) if minutes else None,'reported_sessions':len(minutes)},'C6':monthly,'C7':introduced,'C8':revisited,'C9':practised,'C10':dimensions['concept'],'C11':dimensions['comprehension'],'C12':dimensions['production'],'C13':help_counts,'C14':history,'effective_count_in_period':sum(1 for o in effective if within(o['observed_on']))}
