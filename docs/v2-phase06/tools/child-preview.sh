#!/bin/bash
# « Aperçu enfant »: starts a built candidate app (Next standalone) in V2 FIXTURE mode against ONE disposable local
# database and ONE pilot media root (one month) or ONE multi-month media store (several months together), on
# http://localhost:<port>, and prints the child player URLs of a fictional family account, for supervised child tests.
# LOCAL ONLY: never production, never a non-disposable database, nothing published.
# See docs/v2-phase06/REVIEW-HUB.md § « Aperçu enfant ».
#
#   docs/v2-phase06/tools/child-preview.sh --standalone DIR --env FILE --db teka_test_<name> \
#       (--media-root DIR | --media-store DIR) --port N --family FILE [--day YYYY-MM-DD] [--check]
#
#   --standalone  a `next build` standalone folder (server.js, .next/static, public, content/v2/pilot copied in)
#   --env         private bash file (chmod 600, outside the repository) exporting the local test settings:
#                 DATABASE_URL (any teka_test_* database on 127.0.0.1; its database name is replaced by --db),
#                 BETTER_AUTH_SECRET, SMTP_HOST (127.0.0.1 or localhost), SMTP_PORT, MAIL_FROM, TEKA_ENV (test or ci),
#                 optionally MAIL_PROVIDER=mailpit. Nothing is printed. Any other variable of the file is ignored.
#   --db          the disposable database: ^teka_(test|e2e)_[a-z0-9_]{6,48}$ (the repository's disposable-name rule)
#   --media-root  pilot media root (contains manifest.json); read only. One month's pictures and sounds.
#   --media-store multi-month fixture store built by docs/v2-phase06/tools/build-media-store.py; read only. Layout
#                 <store>/<sha256 of manifest.json>/{manifest.json, files} + <store>/manifests.txt (1-16 digests, first =
#                 shared art). Checked here (real directories, no symlink, each manifest.json hashing to its directory
#                 name), then passed as TEKA_V2_PILOT_MEDIA_ROOT=<store> + TEKA_V2_PILOT_MEDIA_MANIFESTS=<digests>; the app
#                 re-checks everything itself (src/server/v2/pilot/media.ts « Fixture store », fixture capability only).
#                 Exactly one of --media-root / --media-store.
#   --port        localhost port, 1024-65535, must be free
#   --family      private JSON (chmod 600, outside the repository) of a FICTIONAL family account:
#                 { "email": ..., "password": ..., "children": [{ "grade": "PS"|"MS"|"GS", "id": "<uuid>" }] }
#                 Only the child ids are read here; sign in at /connexion with that account.
#   --day         fixture day (TEKA_V2_PILOT_FIXTURE_DAY), a real calendar date; default: the app's own fixture-day rule
#   --check       start, then REQUIRE (else exit 1): `/` answers 200; the unauthenticated child page answers 303/307
#                 with a Location on this origin under /connexion (the proxy's sign-in redirect, src/proxy.ts); and
#                 /api/health/ready (one database probe, src/server/health.ts) answers 200 "ready". Then print the
#                 URLs and STOP (no server left).
#
# Safety (review R-08): the --env file is read in a subshell and only the variables above come back; node starts under
# `env -i` with an explicit allowlist; SMTP_HOST must be 127.0.0.1 or localhost; before the start a READ-ONLY query
# proves that the database is --db and that its purpose class is fictional_fixture (public.teka_database_purpose_class()).
# Log (review R-10): the server log goes to a private temporary directory OUTSIDE the repository and is removed when the
# script ends, except after a failed start or a failed check, when its path is printed for diagnosis.
#
# Without --check the server runs in the foreground until Ctrl-C (or TERM), which stops it. It never daemonizes.
# The child player shows the answer only after the child responds (feedback classes come from the stored result);
# the lesson JSON delivered to the browser still contains the answer keys (adult devtools could read them).
set -euo pipefail
umask 077

die() { echo "child-preview: $*" >&2; exit 2; }
standalone="" envfile="" db="" media="" store="" port="" family="" day="" check=0
# A valued flag given last (or followed by another flag) dies with a clear message (second review R7).
val() { [ $# -ge 2 ] && [ -n "$2" ] && [[ "$2" != --* ]] || die "$1 needs a value"; }
while [ $# -gt 0 ]; do
  case $1 in
    --standalone) val "$@"; standalone=$2; shift 2;;
    --env) val "$@"; envfile=$2; shift 2;;
    --db) val "$@"; db=$2; shift 2;;
    --media-root) val "$@"; media=$2; shift 2;;
    --media-store) val "$@"; store=$2; shift 2;;
    --port) val "$@"; port=$2; shift 2;;
    --family) val "$@"; family=$2; shift 2;;
    --day) val "$@"; day=$2; shift 2;;
    --check) check=1; shift;;
    *) die "unknown argument (see the header of this script)";;
  esac
done

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)
outside_repo() { case "$(cd "$(dirname "$1")" && pwd -P)/" in "$repo"/*) die "$2 must be outside the repository";; esac; }
private_file() {
  [ -f "$1" ] && [ ! -L "$1" ] || die "$2 must be a regular file"
  [ "$(stat -f '%Lp' "$1" 2>/dev/null || stat -c '%a' "$1")" = 600 ] || die "$2 must be chmod 600"
  outside_repo "$1" "$2"
}

[[ "$db" =~ ^teka_(test|e2e)_[a-z0-9_]{6,48}$ ]] || die "--db must be a disposable teka_test_* / teka_e2e_* database"
[[ "$port" =~ ^[0-9]{4,5}$ ]] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || die "--port must be 1024-65535"
if [ -n "$day" ]; then
  # Shape, then a round-trip parse: 2026-19-39 or 2026-02-30 are refused (review R-06).
  [[ "$day" =~ ^20[0-9]{2}-[0-9]{2}-[0-9]{2}$ ]] \
    && /usr/bin/python3 -I -c 'import datetime,sys; d=sys.argv[1]; sys.exit(0 if datetime.date.fromisoformat(d).isoformat()==d else 1)' "$day" 2>/dev/null \
    || die "--day must be a real YYYY-MM-DD date"
fi
[ -f "$standalone/server.js" ] && [ -d "$standalone/.next/static" ] || die "--standalone is not a built standalone folder"
manifests=""
if [ -n "$store" ]; then
  [ -z "$media" ] || die "give --media-root OR --media-store, not both"
  [ -d "$store" ] && [ ! -L "$store" ] || die "--media-store must be a real directory"
  store=$(cd "$store" && pwd -P)
  outside_repo "$store/x" "--media-store"
  [ -f "$store/manifests.txt" ] && [ ! -L "$store/manifests.txt" ] || die "--media-store has no manifests.txt"
  # Every listed digest: 64 lower-case hex, distinct, at most 16, a real subdirectory whose manifest.json hashes to it.
  manifests=$(/usr/bin/python3 -I - "$store" <<'PY'
import hashlib, os, re, stat, sys
store = sys.argv[1]
lines = open(os.path.join(store, "manifests.txt")).read().split()
ok = 1 <= len(lines) <= 16 and len(set(lines)) == len(lines) and all(re.fullmatch(r"[0-9a-f]{64}", d) for d in lines)
for d in lines if ok else []:
    sub, man = os.path.join(store, d), os.path.join(store, d, "manifest.json")
    if not (stat.S_ISDIR(os.lstat(sub).st_mode) and os.path.lexists(man) and stat.S_ISREG(os.lstat(man).st_mode)):
        ok = False
        break
    if hashlib.sha256(open(man, "rb").read()).hexdigest() != d:
        ok = False
        break
if not ok:
    sys.exit(1)
print(",".join(lines))
PY
) || die "--media-store is not a valid store (see build-media-store.py)"
  media=$store
else
  [ -f "$media/manifest.json" ] || die "--media-root has no manifest.json"
fi
private_file "$envfile" "--env"
private_file "$family" "--family"
node_bin=$(command -v node) || die "node not found"
safe_path="$(dirname "$node_bin"):/usr/bin:/bin"
if /usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN -t >/dev/null 2>&1; then die "port $port is in use"; fi

# Child ids only (never the email or password).
children=$(/usr/bin/python3 -I - "$family" <<'PY'
import json, re, sys
d = json.load(open(sys.argv[1]))
for c in d.get("children", []):
    if c.get("grade") in ("PS", "MS", "GS") and re.fullmatch(r"[0-9a-fA-F-]{36}", str(c.get("id", ""))):
        print(c["grade"], c["id"].lower())
PY
) || die "--family is not valid JSON"
[ -n "$children" ] || die "--family lists no PS/MS/GS child"

case $- in *x*) die "refusing to run with xtrace on";; esac
# The --env file is sourced in a SUBSHELL; only the named variables come back, NUL-separated (review R-08).
NAMES=(DATABASE_URL BETTER_AUTH_SECRET SMTP_HOST SMTP_PORT MAIL_FROM TEKA_ENV MAIL_PROVIDER)
envdump=$(bash -c 'source "$1" >/dev/null 2>&1 || exit 3; shift; for v in "$@"; do printf "%s\0" "${!v:-}"; done' _ "$envfile" "${NAMES[@]}" | base64) \
  && [ -n "$envdump" ] || die "--env could not be loaded"
declare -a vals=()
while IFS= read -r -d '' x; do vals+=("$x"); done < <(base64 -d <<<"$envdump")
unset envdump
[ "${#vals[@]}" = "${#NAMES[@]}" ] || die "--env could not be read"
DATABASE_URL=${vals[0]} BETTER_AUTH_SECRET=${vals[1]} SMTP_HOST=${vals[2]} SMTP_PORT=${vals[3]} MAIL_FROM=${vals[4]} TEKA_ENV=${vals[5]} MAIL_PROVIDER=${vals[6]}
unset vals
for v in DATABASE_URL BETTER_AUTH_SECRET SMTP_HOST SMTP_PORT MAIL_FROM TEKA_ENV; do [ -n "${!v}" ] || die "--env does not set $v"; done
case $TEKA_ENV in test|ci) ;; *) die "TEKA_ENV must be test or ci";; esac
case $SMTP_HOST in 127.0.0.1|localhost) ;; *) die "SMTP_HOST must be 127.0.0.1 or localhost";; esac
[[ "$SMTP_PORT" =~ ^[0-9]{1,5}$ ]] || die "SMTP_PORT must be a port number"
case $MAIL_PROVIDER in ""|mailpit) ;; *) die "MAIL_PROVIDER must be absent or mailpit";; esac
DATABASE_URL=$(U="$DATABASE_URL" DB="$db" /usr/bin/python3 -I - <<'PY'
import os, re, sys
from urllib.parse import urlsplit, urlunsplit
u = urlsplit(os.environ["U"])
ok = u.scheme in ("postgres", "postgresql") and u.hostname == "127.0.0.1" and not u.query and not u.fragment \
    and re.fullmatch(r"teka_(test|e2e)_[a-z0-9_]{6,48}", u.path[1:] or "")
if not ok:
    sys.stderr.write("child-preview: DATABASE_URL must name a teka_test_* database on 127.0.0.1\n"); sys.exit(1)
print(urlunsplit(u._replace(path="/" + os.environ["DB"])))
PY
) || exit 2

# Read-only purpose check with the standalone's own driver, as the runtime role (one SELECT; no write, no DDL).
purpose=$(cd "$standalone" && env -i PATH="$safe_path" DATABASE_URL="$DATABASE_URL" "$node_bin" -e '
const { Client } = require("pg");
const c = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000, statement_timeout: 3000 });
c.connect()
  .then(() => c.query("select current_database() as d, public.teka_database_purpose_class() as c"))
  .then((r) => { process.stdout.write(`${r.rows[0].d} ${r.rows[0].c}`); return c.end(); })
  .catch(() => process.exit(1));
' 2>/dev/null) || die "the database purpose class could not be read (read-only check)"
[ "$purpose" = "$db fictional_fixture" ] || die "refused: database $db is not of purpose class fictional_fixture"

logdir=$(mktemp -d "${TMPDIR:-/tmp}/teka-child-preview.XXXXXX")
case "$(cd "$logdir" && pwd -P)/" in "$repo"/*) die "the temporary directory is inside the repository";; esac
log="$logdir/server.log"
keep_log=0
pid=""
stop() {
  if [ -n "$pid" ]; then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; pid=""; fi
  if [ "$keep_log" = 0 ]; then rm -rf "$logdir"; fi
}
fail() { keep_log=1; echo "child-preview: $*; server log kept: $log" >&2; exit 1; }
# Traps are installed BEFORE node starts (review R-10).
trap 'stop; exit 130' INT
trap 'stop; exit 143' TERM
trap 'stop' EXIT

origin="http://localhost:$port"
allow=(PATH="$safe_path" TMPDIR="${TMPDIR:-/tmp}" NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
  HOSTNAME=localhost PORT="$port" APP_ORIGIN="$origin" TEKA_ENV="$TEKA_ENV"
  DATABASE_URL="$DATABASE_URL" BETTER_AUTH_SECRET="$BETTER_AUTH_SECRET" SMTP_HOST="$SMTP_HOST" SMTP_PORT="$SMTP_PORT" MAIL_FROM="$MAIL_FROM"
  TEKA_V2_FOUNDATION=fixture TEKA_V2_PILOT_MEDIA_ROOT="$media")
[ -z "$manifests" ] || allow+=(TEKA_V2_PILOT_MEDIA_MANIFESTS="$manifests")
[ -z "$MAIL_PROVIDER" ] || allow+=(MAIL_PROVIDER="$MAIL_PROVIDER")
[ -z "$day" ] || allow+=(TEKA_V2_PILOT_FIXTURE_DAY="$day")
(cd "$standalone" && exec env -i "${allow[@]}" "$node_bin" server.js) >"$log" 2>&1 &
pid=$!
unset BETTER_AUTH_SECRET allow

C=(curl -s --max-time 2) # every request is bounded (review R-07)
for _ in $(seq 1 120); do "${C[@]}" -o /dev/null "$origin/" && break; kill -0 "$pid" 2>/dev/null || break; sleep .25; done
status=$("${C[@]}" -o /dev/null -w '%{http_code}' "$origin/" || true)
[ "$status" = 200 ] || fail "the app did not start (HTTP $status)"

if [ -n "$manifests" ]; then media_desc="store of $(awk -F, '{print NF}' <<<"$manifests") month manifests"; else media_desc="one media root"; fi
echo "Aperçu enfant (fixture, fictional family; database $db; fixture day ${day:-app default}; $media_desc)"
echo "1. Sign in as the fictional family: $origin/connexion (account in the --family file)"
echo "2. Child player per grade:"
while read -r grade id; do echo "   $grade  $origin/app/pilote/$id"; done <<<"$children"

if [ "$check" = 1 ]; then
  first=$(head -1 <<<"$children" | awk '{print $2}')
  answer=$("${C[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "$origin/app/pilote/$first" || true)
  code=${answer%% *} location=${answer#* }
  case $code in 303|307) ;; *) fail "check: the unauthenticated child page answered ${code:-nothing}, expected 303/307 to sign-in";; esac
  rel=${location#"$origin"}
  [ "$rel" != "$location" ] && [[ "$rel" =~ ^/connexion([?].*)?$ ]] || fail "check: the child page redirect does not go to $origin/connexion"
  ready=$("${C[@]}" -w ' %{http_code}' "$origin/api/health/ready" || true)
  [ "${ready##* }" = 200 ] && [[ "$ready" == *'"status":"ready"'* ]] || fail "check: /api/health/ready (database probe) answered ${ready##* }, expected 200 ready"
  echo "check passed: / 200; unauthenticated child page $code -> /connexion; /api/health/ready 200 (database probe); stopping"
  exit 0
fi
echo "Ctrl-C stops the server."
wait "$pid"
