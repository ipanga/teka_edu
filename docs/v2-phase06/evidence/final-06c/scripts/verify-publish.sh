#!/bin/bash
# Read-only: compares every publish receipt row (grade, date, contentSha256) with the DB editions of teka_test_p06c_final.
set -euo pipefail
R=/private/tmp/teka-p06c-final
/usr/bin/python3 -I - "$R" > "$R/publish-expected.tsv" <<'PY'
import json, sys, glob, os
R = sys.argv[1]
rows = {}
for f in sorted(glob.glob(R + "/receipts/*-publish-*.json")):
    d = json.load(open(f))
    month = d["tool"].split("-")[3].split("/")[0]
    for r in d["rows"]:
        rows[(month, r["grade"], r["date"])] = r["contentSha256"]
for (m, g, dt), sha in sorted(rows.items()):
    print(f"{m}\t{g}\t{dt}\t{sha}")
PY
bash "$R/psql-as.sh" teka_test_p06c_final admin -At -F $'\t' -c "
select split_part(e.lesson_key,'.',2), e.grade_code, e.assignment_date, e.content_sha256,
       exists (select 1 from teka_v2_pilot.visible_edition v where v.edition_id = e.id),
       (select x.kind from teka_v2_pilot.edition_event x where x.edition_id = e.id order by x.seq desc limit 1)
  from teka_v2_pilot.lesson_edition e where to_char(e.assignment_date,'MM') in ('10','11','12','01') order by 1,2,3" > "$R/publish-db.tsv"
/usr/bin/python3 -I - "$R" <<'PY'
import sys
R = sys.argv[1]
exp = {tuple(l.split("\t")[:3]): l.split("\t")[3] for l in open(R + "/publish-expected.tsv").read().splitlines()}
db = {}
for l in open(R + "/publish-db.tsv").read().splitlines():
    m, g, d, sha, vis, kind = l.split("\t")
    db.setdefault((m, g, d), []).append((sha, vis, kind))
ok = 0; bad = []
for k, sha in exp.items():
    got = db.get(k, [])
    if len(got) == 1 and got[0] == (sha, "t", "published"): ok += 1
    else: bad.append((k, got))
extra = [k for k in db if k not in exp]
for m in ("october", "november", "december", "january"):
    print(f"{m}: {sum(1 for k in exp if k[0]==m and k not in [b[0] for b in bad])}/{sum(1 for k in exp if k[0]==m)} receipt rows match a single visible published DB edition with the same content_sha256")
print(f"mismatches: {len(bad)}; DB editions without a receipt row: {len(extra)}")
for b in bad[:10]: print("MISMATCH", b)
PY
