#!/bin/bash
set -uo pipefail
cd /private/tmp/teka-p06c-multimonth
source digests.env
PS=b70efb2e-5f54-4654-a9b6-eccc333f32df
jar=$(mktemp jar.XXXXXX); trap 'rm -f "$jar" body.tmp' EXIT
python3 -I -c "
import json,sys;c=json.load(open('family-private.json'))['cookie'].split('teka3e.session_token=')[-1].split(';')[0]
open(sys.argv[1],'w').write('localhost\tFALSE\t/\tFALSE\t0\tteka3e.session_token\t'+c+'\n')" "$jar"
fp() { find media-store -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -c1-64; }
before=$(fp)
files=(media-store/*/"$D_PS_DEC31".*)
u="http://localhost:4410/api/v2/pilot/media/$D_PS_DEC31?child=$PS"
st0=$(curl -s -b "$jar" -o /dev/null -w '%{http_code}' "$u")
for f in "${files[@]}"; do cp -p "$f" "$f.orig"; python3 -I -c "import sys,os;n=os.path.getsize(sys.argv[1]);open(sys.argv[1],'r+b').write(b'X'*n)" "$f"; done
st1=$(curl -s -b "$jar" -o body.tmp -w '%{http_code}' "$u"); leak=$(grep -c -e "$D_PS_DEC31" -e media-store body.tmp)
for f in "${files[@]}"; do mv "$f.orig" "$f"; done
st2=$(curl -s -b "$jar" -o body.tmp -w '%{http_code}' "$u")
ok=no; [ "$(shasum -a 256 body.tmp | cut -c1-64)" = "$D_PS_DEC31" ] && ok=yes
after=$(fp)
printf 'Tamper test (same-size replacement of the served file in all %s store copies, then restored):\n  before replacement: HTTP %s\n  replaced: HTTP %s (lines of the body naming the digest or the store: %s)\n  restored: HTTP %s, body digest matches: %s\n  store fingerprint before %s\n                    after  %s  equal: %s\n' \
  "${#files[@]}" "$st0" "$st1" "$leak" "$st2" "$ok" "$before" "$after" "$([ "$before" = "$after" ] && echo yes || echo no)"
