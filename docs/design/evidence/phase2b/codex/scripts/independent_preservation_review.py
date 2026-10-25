from pathlib import Path
import hashlib,json,subprocess,datetime
root=Path('/Users/Apple/Documents/AppDev/Flutter/teka_edu'); scratch=Path('/private/tmp/teka-phase2b-audit')
before=json.loads((scratch/'preservation-before.json').read_text())
living={'PROJECT_CONTEXT.md','README.md','docs/DECISIONS.md','docs/PHASE_STATUS.md','docs/RISKS.md','docs/design/README.md'}
rows=[]
for row in before['files']:
 if row['path'] in living: continue
 q=root/row['path'];after=hashlib.sha256(q.read_bytes()).hexdigest() if q.is_file() else None
 rows.append({'path':row['path'],'same':after==row['sha256'],'before':row['sha256'],'after':after})
def git(*a):return subprocess.run(['git',*a],cwd=root,capture_output=True,text=True,check=True).stdout.rstrip()
files=sorted((root/'prototypes/phase2b').rglob('*'));build=hashlib.sha256();buildrows=[]
for q in files:
 if q.is_file():
  rel=q.relative_to(root).as_posix();sha=hashlib.sha256(q.read_bytes()).hexdigest();build.update(rel.encode()+b'\0'+sha.encode()+b'\n');buildrows.append({'path':rel,'sha256':sha})
v={'reviewer':'Codex','checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'rule':'Every file in the260-file before manifest except the6 explicitly permitted living documents. Includes.gitignore (Claude narrower named-glob check counts253 instead).','protected_files':len(rows),'byte_identical':sum(r['same'] for r in rows),'phase2_prototype_files':sum(r['path'].startswith('prototypes/phase2/') for r in rows),'failures':[r for r in rows if not r['same']],'files':rows,'build':{'sha256':build.hexdigest(),'files':buildrows},'git':{'branch':git('rev-parse','--abbrev-ref','HEAD'),'head':git('rev-parse','HEAD'),'status':git('status','--porcelain=v1'),'diff_stat':git('diff','--stat')}}
(scratch/'codex-preservation-final.json').write_text(json.dumps(v,indent=2));print(json.dumps({k:v[k] for k in ['checked_at','protected_files','byte_identical','phase2_prototype_files','failures','git']},indent=2))
