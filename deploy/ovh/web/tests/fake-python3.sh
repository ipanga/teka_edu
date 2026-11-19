#!/usr/bin/env bash
# FAKE `python3` for tests/test-teka-release.sh (disposable container only; the test image has no Python). It stands in
# for `python3 -I teka_release.py verify-bundle ...` and replays the verifier's --outputs-file CONTRACT from
# /tmp/fake-docker/verifier.outputs (the same key set the REAL verifier writes; test_teka_release.py
# ContractTest checks that set against the keys this shell tool reads). Exit code from verifier.exit (default 0).
# Offline owner-signed mode (--offline-approval-sha256 ...): every offline option must be present and the GitHub options
# absent; outputs come from verifier.offline.outputs.<record sha256> when present (several genuine approvals in one
# scenario), else verifier.offline.outputs, with web_operation set to the requested operation; the exit code comes from
# verifier.exit.<operation> (else verifier.exit). The real signature checks are test_offline_approval.py's.
set -u
F=/tmp/fake-docker
printf '%s\n' "$*" >> "$F/python.log"
[ "${1:-}" = -I ] || { echo "fake-python3: not isolated (-I missing)" >&2; exit 90; }
[ "${3:-}" = verify-bundle ] || { echo "fake-python3: unexpected command ${3:-}" >&2; exit 91; }
arg() { local prev="" a; for a in "$@"; do [ "$prev" = "$WANT" ] && { printf '%s' "$a"; return 0; }; prev=$a; done; return 1; }
out=""; prev=""
for a in "$@"; do [ "$prev" = --outputs-file ] && out=$a; prev=$a; done
[ -n "$out" ] && [ ! -e "$out" ] || { echo "fake-python3: --outputs-file must be a new file" >&2; exit 94; }
case " $* " in
  *" --offline-approval-sha256 "*)
    case " $* " in *" --require-approval "*|*" --approval-record-sha256 "*) echo "fake-python3: both approval kinds" >&2; exit 95 ;; esac
    for o in --offline-approval-dir --allowed-signers --allowed-signers-sha256 --target-name --target-hostname --web-operation --sha --repo; do
      case " $* " in *" $o "*) ;; *) echo "fake-python3: offline option $o missing" >&2; exit 96 ;; esac
    done
    WANT=--web-operation; op=$(arg "$@")
    case "$op" in load|deploy) ;; *) echo "fake-python3: bad operation" >&2; exit 97 ;; esac
    WANT=--offline-approval-sha256; rec=$(arg "$@")
    code=$(cat "$F/verifier.exit.$op" 2>/dev/null || cat "$F/verifier.exit" 2>/dev/null || echo 0)
    if [ "$code" != 0 ]; then echo "REFUSED: fixture refusal ($op)" >&2; exit "$code"; fi
    src="$F/verifier.offline.outputs"; [ -f "$src.$rec" ] && src="$src.$rec"
    sed "s/^web_operation=.*/web_operation=$op/" "$src" > "$out"
    echo '{"fixture": true}'
    exit 0 ;;
esac
case " $* " in *" --require-approval "*) ;; *) echo "fake-python3: approval not required" >&2; exit 92 ;; esac
case " $* " in *" --approval-record-sha256 "*) ;; *) echo "fake-python3: approval hash missing" >&2; exit 93 ;; esac
code=$(cat "$F/verifier.exit" 2>/dev/null || echo 0)
if [ "$code" != 0 ]; then echo "REFUSED: fixture refusal" >&2; exit "$code"; fi
cp "$F/verifier.outputs" "$out"
echo '{"fixture": true}'
