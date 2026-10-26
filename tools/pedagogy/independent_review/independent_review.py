# Codex-authored independent checker (Phase 1). Versioned copy: only paths, the output target, the Phase 1 workspace-scope
# check and the source-cache skip are adapted (see ADAPTATIONS.md); every educational criterion is unchanged.
import json,csv,hashlib,datetime as dt,collections,pathlib,os,sys
HERE=pathlib.Path(__file__).resolve().parent; ROOT=HERE.parent.parent.parent
P=pathlib.Path(os.environ.get('TEKA_PEDAGOGY_DATA',ROOT/'docs/pedagogy')).resolve(); S=HERE.parent/'fixtures'
CACHE=pathlib.Path(os.environ.get('TEKA_SOURCE_CACHE',HERE.parent/'source-cache')).resolve()
OUT=os.environ.get('TEKA_REVIEW_OUT')
if not OUT:sys.exit('TEKA_REVIEW_OUT is not set; run through tools/pedagogy/pedagogy.py')
OUT=pathlib.Path(OUT).resolve()
if (ROOT/'docs').resolve() in OUT.parents:sys.exit('refusing to write inside docs/: the accepted review output is never overwritten')
x=json.loads((P/'competencies.json').read_text()); records=x['records']; idx={r['id']:r for r in records}
m=list(csv.DictReader((P/'COVERAGE_MATRIX_2026_2027.csv').open())); cal=list(csv.DictReader((P/'calendar_2026_2027.csv').open()))
checks=[]
def ck(name,ok,detail):checks.append({'check':name,'pass':bool(ok),'detail':detail})
def skip(name,detail):checks.append({'check':name,'pass':None,'skipped':True,'detail':detail})
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def ids(row,key):return row[key].split('|') if row[key] else []
def date(s):return dt.date.fromisoformat(s)
all_days=[dt.date(2026,9,1)+dt.timedelta(days=i) for i in range(305)]
holidays={(1,1),(1,4),(1,16),(1,17),(4,6),(5,1),(5,17),(6,30),(8,1),(12,25)}
legal=set()
for y in (2026,2027):
 for month,day in holidays:
  d=dt.date(y,month,day);legal.add(d)
  if d.weekday()==6:legal.add(d-dt.timedelta(days=1))
elig=[d.isoformat() for d in all_days if d.weekday()<5 and d not in legal]; es=set(elig)
ck('calendar.complete_contiguous_bounds',[r['date'] for r in cal]==[d.isoformat() for d in all_days],'305 consecutive dates, 2026-09-01 to 2027-07-02 inclusive')
ck('calendar.independent_eligible_rule',[r['date'] for r in cal if r['eligible_teaching_date']=='yes']==elig and len(elig)==213,{'weekdays':sum(d.weekday()<5 for d in all_days),'eligible':len(elig)})
months=dict(collections.Counter(d[:7] for d in elig));expected=[22,22,21,22,19,20,23,21,20,21,2]
ck('calendar.monthly_counts',list(months.values())==expected,months)
excluded=[d.isoformat() for d in all_days if d.weekday()<5 and d in legal]
ck('calendar.weekday_holiday_exclusions',excluded==['2026-12-25','2027-01-01','2027-01-04','2027-04-06','2027-05-17','2027-06-30'],excluded)
ck('calendar.sunday_previous_saturday', '2027-01-18' in es and '2027-01-16' not in es,'January 17 Sunday holiday does not exclude Monday January 18')
ck('calendar.metadata_and_exclusion_reasons',all(r['timezone']=='Africa/Kinshasa' and r['weekday']==date(r['date']).strftime('%A') and r['month']==r['date'][:7] and (r['eligible_teaching_date']=='yes' or r['exclusion_reason']) for r in cal),'All dates checked')
breaks=[('2026-11-05','2026-11-07'),('2026-12-23','2027-01-09'),('2027-02-18','2027-02-20'),('2027-03-22','2027-04-03')]
breakdays={d for d in elig if any(a<=d<=b for a,b in breaks)}
ck('calendar.ordinary_breaks_continue',len(breakdays)==24 and all(r['school_break'] and r['teka_continues_during_break']=='yes' for r in cal if r['date'] in breakdays),'24 eligible dates during the four ordinary school breaks')
ck('calendar.late_start_example',sum(d<'2026-10-26' for d in elig)==39,'39 elapsed dates is an example, not an assigned child entry date')
ck('matrix.unique_complete_slots',len(m)==426 and len({(r['level'],r['date']) for r in m})==426 and all({r['date'] for r in m if r['level']==lv}==es for lv in ('PS','GS')),'426 slots, 213 exactly for each level')
ck('inventory.unique_ids_and_roles',len(idx)==len(records)==446 and collections.Counter((r['level'],r['record_type']) for r in records)=={('PS','target'):123,('GS','target'):173,('GS','bridge'):150},'123 PS targets + 173 GS targets + 150 GS readiness bridges')
ind=json.loads((S/'codex-independent-row-counts.json').read_text())['counts']; dm={'LANG':'LNG','MOVE':'PHY','ART':'ART','MATH':'MTH','TIME_SPACE':'TSP','WORLD':'VIV'}; ages={'U4':'A4-','4+':'A4+','5+':'A5+'}
main=[r for r in records if r['source_id']=='SRC-CUR-2026']; observed=collections.Counter((r['domain'],r['age_band']) for r in main)
ck('inventory.curriculum_independent_source_counts',len(main)==417 and all(observed[dm[d],ages[a]]==v for d,ac in ind.items() for a,v in ac.items()),{a:sum(r['age_band']==a for r in main) for a in ages.values()})
evr=[r for r in records if r['source_id']=='SRC-EVAR-2025']; ec=collections.Counter(r['age_band'] for r in evr)
ck('inventory.evar_source_counts',len(evr)==29 and ec=={'A4-':7,'A4+':13,'A5+':9},dict(ec))
ck('inventory.age_level_rules',all((r['level']=='PS' and r['age_band']=='A4-' and r['record_type']=='target') or (r['level']=='GS' and ((r['age_band']=='A5+' and r['record_type']=='target') or (r['age_band']=='A4+' and r['record_type']==('target' if r['domain']=='LNG' and r['subdomain_code']=='DIV' else 'bridge')))) for r in records),'Two terminal from-4 diversity rows are GS targets; no MS programme')
ck('inventory.domains_and_required_fields',all({r['domain'] for r in records if r['level']==lv}=={'LNG','MTH','PHY','ART','TSP','VIV','EVR'} for lv in ('PS','GS')) and all(all(r.get(k) for k in ['objective_fr','prerequisites','progression','suggested_activity_types','observable_success_indicators','french_language_support','home_adaptation','limits','official_identifier_notice']) for r in records),'All 446 records, six domains plus EVAR; required learning fields populated')
expectedpages=json.loads((S/'codex-expected-source-pages.json').read_text()); badpages=[r['id'] for r in expectedpages if idx[r['id']]['source_pdf_page']!=r['expected_pdf_page']]
ck('references.independent_curriculum_pages',len(expectedpages)==415 and not badpages and all(r['source_pdf_page']==16 for r in main if r['subdomain_code']=='DIV' and r['age_band']=='A4+'),{'mapped':415,'terminal_diversity':2,'mismatches':badpages})
ep={('A4-','CRP'):10,('A4-','REL'):11,('A4-','SOC'):11,('A4+','CRP'):12,('A4+','REL'):12,('A4+','SOC'):13,('A5+','CRP'):14,('A5+','REL'):14,('A5+','SOC'):15}
ck('references.evar_pages',all(r['source_pdf_page']==ep[r['age_band'],r['subdomain_code']] and r['source_printed_page'] is None for r in evr),'All 29 EVAR notions, PDF page convention')
ck('references.spans_and_folios',all(r['source_printed_page']==r['source_pdf_page']-1 and r['source_pdf_page_end']>=r['source_pdf_page'] and r['source_printed_page_end']==r['source_pdf_page_end']-1 for r in main) and idx['TK-GS-LNG-SUP-02']['source_pdf_page_end']==18 and idx['TK-GS-VIV-OBJ-03']['source_pdf_page_end']==63,'Both multi-page objective spans preserved')
sourcefiles={CACHE/'fr-curriculum-2026.pdf':'15f244ef5937eaead0a4eb85cb11fceb34cb8a0ac0453ec0a6df5b12006bee8a',CACHE/'evar.pdf':'7090b6e2cba1009b063a8bac2ab390f63cfc55aa38256b21e3024e897dba9a97',CACHE/'drc-calendar-2026-2027.pdf':'5c4572fa4f204f3fee336bafdc98a7c701d11a9f887effe8670f3662e7367ccd'}
missing=[p.name for p in sourcefiles if not p.is_file()]
if missing:skip('references.pinned_official_pdf_hashes',{'skipped':'source cache incomplete; nothing verified','missing':missing,'cache':'tools/pedagogy/source-cache (see tools/pedagogy/README.md)'})
else:ck('references.pinned_official_pdf_hashes',all(sha(p)==v for p,v in sourcefiles.items()),{p.name:v for p,v in sourcefiles.items()})
ck('graph.valid_project_references',all(r['id'].startswith('TK-') and all(p.startswith('ENTRY:') or p in idx for p in r['prerequisites']) and r['id'] not in r['prerequisites'] for r in records),'All prerequisite references valid; project identifiers explicit')
visiting=set();done=set()
def visit(i):
 if i in visiting:return False
 if i in done:return True
 visiting.add(i)
 for q in idx[i]['prerequisites']:
  if q in idx and not visit(q):return False
 visiting.remove(i);done.add(i);return True
ck('graph.acyclic',all(visit(i) for i in idx),'Entire 446-record prerequisite graph independently traversed')
ck('matrix.valid_level_references',all(r['month']==r['date'][:7] and all(i in idx and idx[i]['level']==r['level'] for k in ['focus_ids','review_ids','observe_ids'] for i in ids(r,k)) for r in m),'Every cell reference and level/date metadata checked')
maxima={lv:max(sum(len(ids(r,k)) for k in ['focus_ids','review_ids','observe_ids']) for r in m if r['level']==lv) for lv in ('PS','GS')}
ck('matrix.daily_caps',all(len(ids(r,'focus_ids'))<=3 and len(ids(r,'review_ids'))<=3 and len(ids(r,'observe_ids'))<=2 for r in m) and maxima=={'PS':6,'GS':8},maxima)
events=collections.defaultdict(lambda:collections.defaultdict(list))
for r in m:
 for k in ['focus_ids','review_ids','observe_ids']:
  for i in ids(r,k):events[i][k].append(r['date'])
targets=[r for r in records if r['record_type']=='target'];bridges=[r for r in records if r['record_type']=='bridge']
ck('coverage.all_targets_focus_revisit_observe',all(len(events[r['id']]['focus_ids'])>=1 and len(events[r['id']]['review_ids'])>=1 and len(events[r['id']]['observe_ids'])>=2 for r in targets),'All 296 targets have introduction, revisit and at least two observations')
ck('coverage.sequence_and_spacing',all((lambda e: e['focus_ids'][0]<e['review_ids'][0]<e['observe_ids'][0] and all((date(b)-date(a)).days>=7 for a,b in zip(sorted(set(sum(e.values(),[]))),sorted(set(sum(e.values(),[])))[1:])))(events[r['id']]) for r in targets),'Introduction before revisit before observations; consecutive formal checkpoints at least seven calendar days apart')
ck('coverage.three_months',all(len({d[:7] for ds in events[r['id']].values() for d in ds})>=3 for r in targets),'Every target spans at least three distinct months')
ck('coverage.schedule_json_csv_agreement',all(r['schedule']['first_focus']==events[r['id']]['focus_ids'][0] and all(r['schedule'][f]==events[r['id']][k] for f,k in [('focus_dates','focus_ids'),('review_dates','review_ids'),('observe_dates','observe_ids')]) for r in targets),'All dated target arrays agree between JSON and CSV')
ck('coverage.prerequisite_order',all(idx[p]['schedule']['first_focus']<r['schedule']['first_focus'] and idx[p]['introduction_stage']<=r['introduction_stage'] for r in targets for p in r['prerequisites'] if p in idx and idx[p]['level']==r['level'] and idx[p]['record_type']=='target'),'Same-level target prerequisites introduced earlier without stage inversions')
ck('coverage.gs_readiness_before_dependents',all(not events[r['id']]['focus_ids'] and sorted(events[r['id']]['review_ids']+events[r['id']]['observe_ids'])==sorted(r['readiness_check_dates']) and r['used_by'] and min(r['readiness_check_dates'])<min(idx[t]['schedule']['first_focus'] for t in r['used_by']) for r in bridges),'All 150 bridges referenced, scheduled as checks, and checked before first dependent GS focus')
ck('coverage.daily_french_and_weekly_maths',all('Daily French oral routine' in r['planning_note'] for r in m) and all(sum(any(idx[i]['domain']=='MTH' for k in ['focus_ids','review_ids','observe_ids'] for i in ids(r,k)) for r in week)>=min(3,len(week)) for lv in ('PS','GS') for wk in {date(d).isocalendar()[:2] for d in elig} for week in [[r for r in m if r['level']==lv and date(r['date']).isocalendar()[:2]==wk]]),'French routine every date; maths on at least three dates in full weeks and all dates in shorter weeks up to three')
evarsessions={lv:[r for r in m if r['level']==lv and 'EVAR specific session' in r['planning_note']] for lv in ('PS','GS')}
ck('coverage.evar_specific_sessions_axes_and_all_notions',all(len(rows)==3 and {idx[i]['subdomain_code'] for r in rows for k in ['focus_ids','review_ids','observe_ids'] for i in ids(r,k) if idx[i]['domain']=='EVR'}=={'CRP','REL','SOC'} and {i for r in rows for k in ['focus_ids','review_ids','observe_ids'] for i in ids(r,k) if idx[i]['domain']=='EVR'}=={r['id'] for r in targets if r['level']==lv and r['domain']=='EVR'} for lv,rows in evarsessions.items()),{lv:[r['date'] for r in rows] for lv,rows in evarsessions.items()})
ck('evidence.context_limits_preserved',{r['id'] for r in records if r.get('context_limited')}=={'TK-GS-PHY-EQU-02','TK-GS-ART-SPE-03'} and all('never mark the official objective demonstrated' in r['attainment_rule'] for r in records if r.get('context_limited')),'Aquatic and real-artist objectives require authentic-setting evidence; planned coverage is not child attainment')
required={'README.md','SOURCES.md','SOURCE_OBJECTIVE_INVENTORY.md','PS_COMPETENCY_FRAMEWORK.md','GS_COMPETENCY_FRAMEWORK.md','GS_READINESS_BRIDGE.md','ANNUAL_PROGRESSION_2026_2027.md','COVERAGE_MATRIX_2026_2027.csv','calendar_2026_2027.csv','LANGUAGE_TRANSITION.md','DAILY_LESSON_SPECIFICATION.md','MONTHLY_APPROVAL_PROTOCOL.md','LATE_START_CATCH_UP.md','competencies.json','QA_EVIDENCE_PHASE1.json'}
ck('deliverables.required_files',all((P/f).is_file() for f in required) and (ROOT/'TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md').is_file(),'All Phase 1 deliverables exist')
# Adapted: the Phase 1 check 'scope.no_app_git_or_dependencies' required an uninitialised, documentation-only workspace,
# which no longer applies to the versioned project. The pedagogy baseline itself must still be documentation/data only.
# 2026-10-26 (Phase 3A): the owner-authorised application now lives at the project root, so the former root no-app
# condition was removed; only the pedagogy-folder condition remains (see ADAPTATIONS.md #6).
pedfiles=[p for p in P.rglob('*') if p.is_file()]
ck('scope.pedagogy_baseline_documentation_only',bool(pedfiles) and all(p.suffix in ('.md','.json','.csv') for p in pedfiles),'Pedagogy baseline holds only .md/.json/.csv files (adapted from the Phase 1 no-Git workspace check; the owner-authorised Phase 3A application at the project root is out of this check\'s scope)')
ck('scope.kickoff_unchanged',sha(ROOT/'CODEX_KICKOFF_PROMPT.md')=='090b8379427cbe29eced396191d17f8cd064cb0ef018857803872884687df24c','Mandatory kickoff file byte-identical')
q=json.loads((P/'QA_EVIDENCE_PHASE1.json').read_text());ck('implementer.self_validation_attribution',q['summary']['checks_total']==57 and q['summary']['checks_passed']==57,'Claude-authored 57/57 self-checks inspected separately from this independent review')
result={'reviewer':'Codex independent supervisor','date':'2026-10-25','method':'Independent Python standard-library recomputation from delivered JSON/CSV and Codex source-row/page extraction; no Claude generator or validation modules imported. Check counts denote named verification categories, not per-row tests.','checks':checks,'summary':{'checks_total':len(checks),'checks_passed':sum(c['pass'] is True for c in checks),'checks_failed':[c['check'] for c in checks if c['pass'] is False],'checks_skipped':[c['check'] for c in checks if c['pass'] is None]},'manual_review':{'completed':['Official objective-column inventory and age-band placement; EVAR notions and objective groups; paraphrase fidelity; all 33 corrected page starts and two multi-page objective spans','French transition, PS/GS duration arithmetic, safety, context-limited evidence, monthly natural-language acceptance and late-start semantics','User Phase 1 attachment reread fully by Codex; all binding decisions accounted for; child French baseline and actual start dates remain unknown'],'correction_history':['Direct EVAR URL verified by Codex and supplied to Claude; plosive exception and spontaneous-observation language corrected by Claude and textually checked by Codex','The first independent EVAR session check tested three axes only. Codex corrected that insufficient acceptance criterion after locating the explicit all-notions requirement on EVAR PDF pages 10, 12 and 14. The final independent check requires every age-band notion within the three marked sessions. No owner ruling is required on this explicit source instruction.'],'final_editorial_actions':[]},'limitations':['Planning and source coverage are verified; no child learning outcomes measured and no monthly lesson package authored','No fresh production audit, application tests, Git operations or deployment in Phase 1','Two targets have documented 88/89-day touchpoint spans against a soft 90-day preference; both cover at least three months; GS reaches eight integrated tags on fourteen dates within 3/3/2 caps'],'audited_data_hashes':{f:sha(P/f) for f in ['competencies.json','COVERAGE_MATRIX_2026_2027.csv','calendar_2026_2027.csv']}}
OUT.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(result['summary'],indent=2));print('FAIL_DETAILS',[(c['check'],c['detail']) for c in checks if c['pass'] is False])
sys.exit(1 if result['summary']['checks_failed'] else 0)
