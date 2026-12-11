import sys, os, itertools, importlib.util, json, pickle
from pathlib import Path
from collections import Counter
REV="/Users/Apple/.codex/worktrees/teka-v2-p09a-review/teka_edu/tools/audio-qa"
INT="/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/tools/audio-qa"
sys.path.insert(0, REV); sys.path.insert(0, REV+"/scripts")
import measure_autoaccept_09a1 as M
spec=importlib.util.spec_from_file_location("aa_wt", INT+"/teka_audio_qa/autoaccept.py"); AA=importlib.util.module_from_spec(spec); spec.loader.exec_module(AA)
cache=Path(sys.argv[1])
if cache.exists(): rows=pickle.load(open(cache,'rb'))
else:
    T=M.D.load_thresholds(); rows=[(it,dec) for it,dec,ev in M.C.load_rows(str(M.WORK),T=T)]; pickle.dump(rows,open(cache,'wb'))
plus=M.plus_evidence()
narr=[(it,dec) for it,dec in rows if it["track"]=="narration" and it.get("set") in ("controlled","risk1","risk2")]
ALL=["nasal_oral","vowel","cons_del","cons_sub","cons_ins","sib_ins"]
def run(classes, glide=True, signal=True):
    AA.ORDINARY_DEFECT_CLASSES=set(classes)
    if not glide: AA.COSMETIC_CATS.add("glide")
    else: AA.COSMETIC_CATS.discard("glide")
    sig=AA.SIGNAL_REVIEW_DEFECTS
    if not signal: AA.SIGNAL_REVIEW_DEFECTS=set()
    d=Counter(); c=Counter(); kinds=Counter(); kn=Counter()
    for it,dec in narr:
        st=AA.decide(M.record(it,dec,"other",plus.get(it["sha256"],[])))["state"]   # kind other: isolate non-plus rules
        if it["label"]=="positive_clean": c["n"]+=1; c["aa"]+=st=="AUTO_ACCEPTED"
        elif it["label"] in ("negative_controlled","negative_old_rule"): d["n"]+=1; d["aa"]+=st=="AUTO_ACCEPTED"; kn[it["kind"]]+=1; kinds[it["kind"]]+=st=="AUTO_ACCEPTED"
    AA.SIGNAL_REVIEW_DEFECTS=sig
    return d["aa"],d["n"],c["aa"],c["n"],kinds,kn
for name,cl,g,sg in [("1.0-like",[],False,False),("signal only",[],False,True),("+glide",[],True,True),
    ("+nasal",["nasal_oral"],True,True),("+nasal+consdel",["nasal_oral","cons_del"],True,True),
    ("+nasal+consdel+conssub",["nasal_oral","cons_del","cons_sub"],True,True),
    ("+nasal+cons*",["nasal_oral","cons_del","cons_sub","cons_ins"],True,True),
    ("all but sib/vowel",["nasal_oral","cons_del","cons_sub","cons_ins"],True,True),("all",ALL,True,True),("all-but-sib",[x for x in ALL if x!="sib_ins"],True,True)]:
    a,n,ca,cn,k,kn=run(cl,g,sg)
    print(f"{name:28s} defective AA {a}/{n}  clean AA {ca}/{cn}   ", {x:f"{k[x]}/{kn[x]}" for x in kn if kn[x]})
for x in ALL:
    a,n,ca,cn,k,kn=run([x],True,True); print("only",x,a,n,ca,cn)
