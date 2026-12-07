#!/bin/bash
# « Aperçu enfant »: starts a built candidate app (Next standalone) in V2 FIXTURE mode against ONE disposable local
# database and ONE pilot media root, on http://localhost:<port>, and prints the child player URLs of a fictional family
# account, for supervised child tests. LOCAL ONLY: never production, never a non-disposable database, nothing published.
# See docs/v2-phase06/REVIEW-HUB.md § « Aperçu enfant ».
#
#   docs/v2-phase06/tools/child-preview.sh --standalone DIR --env FILE --db teka_test_<name> --media-root DIR \
#       --port N --family FILE [--day YYYY-MM-DD] [--check]
#
#   --standalone  a `next build` standalone folder (server.js, .next/static, public, content/v2/pilot copied in)
#   --env         private bash file (chmod 600, outside the repository) exporting the local test settings:
#                 DATABASE_URL (any teka_test_* database on 127.0.0.1; its database name is replaced by --db),
#                 BETTER_AUTH_SECRET, SMTP_HOST, SMTP_PORT, MAIL_FROM, TEKA_ENV (test or ci). Nothing is printed.
#   --db          the disposable database: ^teka_(test|e2e)_[a-z0-9_]{6,48}$ (the repository's disposable-name rule)
#   --media-root  pilot media root (contains manifest.json); read only
#   --port        localhost port, 1024-65535, must be free
#   --family      private JSON (chmod 600, outside the repository) of a FICTIONAL family account:
#                 { "email": ..., "password": ..., "children": [{ "grade": "PS"|"MS"|"GS", "id": "<uuid>" }] }
#                 Only the child ids are read here; sign in at /connexion with that account.
#   --day         fixture day (TEKA_V2_PILOT_FIXTURE_DAY); default: the app's own fixture-day rule
#   --check       start, check that the server and the child page answer, print the URLs, then STOP (no server left)
#
# Without --check the server runs in the foreground until Ctrl-C (or TERM), which stops it. It never daemonizes.
# The child player shows the answer only after the child responds (feedback classes come from the stored result);
# the lesson JSON delivered to the browser still contains the answer keys (adult devtools could read them).
set -euo pipefail
umask 077

die() { echo "child-preview: $*" >&2; exit 2; }
standalone="" envfile="" db="" media="" port="" family="" day="" check=0
while [ $# -gt 0 ]; do
  case $1 in
    --standalone) standalone=${2:-}; shift 2;;
    --env) envfile=${2:-}; shift 2;;
    --db) db=${2:-}; shift 2;;
    --media-root) media=${2:-}; shift 2;;
    --port) port=${2:-}; shift 2;;
    --family) family=${2:-}; shift 2;;
    --day) day=${2:-}; shift 2;;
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
[ -z "$day" ] || [[ "$day" =~ ^20[0-9]{2}-[01][0-9]-[0-3][0-9]$ ]] || die "--day must be YYYY-MM-DD"
[ -f "$standalone/server.js" ] && [ -d "$standalone/.next/static" ] || die "--standalone is not a built standalone folder"
[ -f "$media/manifest.json" ] || die "--media-root has no manifest.json"
private_file "$envfile" "--env"
private_file "$family" "--family"
command -v node >/dev/null || die "node not found"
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
set -a
# shellcheck disable=SC1090
source "$envfile" >/dev/null 2>&1 || die "--env could not be loaded"
set +a
for v in DATABASE_URL BETTER_AUTH_SECRET SMTP_HOST SMTP_PORT MAIL_FROM TEKA_ENV; do [ -n "${!v:-}" ] || die "--env does not set $v"; done
case $TEKA_ENV in test|ci) ;; *) die "TEKA_ENV must be test or ci";; esac
DATABASE_URL=$(DB="$db" /usr/bin/python3 -I - <<'PY'
import os, re, sys
from urllib.parse import urlsplit, urlunsplit
u = urlsplit(os.environ["DATABASE_URL"])
ok = u.scheme in ("postgres", "postgresql") and u.hostname == "127.0.0.1" and not u.query and not u.fragment \
    and re.fullmatch(r"teka_(test|e2e)_[a-z0-9_]{6,48}", u.path[1:] or "")
if not ok:
    sys.stderr.write("child-preview: DATABASE_URL must name a teka_test_* database on 127.0.0.1\n"); sys.exit(1)
print(urlunsplit(u._replace(path="/" + os.environ["DB"])))
PY
) || exit 2
unset DATABASE_MIGRATOR_URL DATABASE_ADMIN_URL TEKA_EDITORIAL_FEATURE
export DATABASE_URL
export TEKA_V2_FOUNDATION=fixture TEKA_V2_PILOT_MEDIA_ROOT="$media" NODE_ENV=production
export APP_ORIGIN="http://localhost:$port" HOSTNAME=localhost PORT="$port" NEXT_TELEMETRY_DISABLED=1
if [ -n "$day" ]; then export TEKA_V2_PILOT_FIXTURE_DAY="$day"; else unset TEKA_V2_PILOT_FIXTURE_DAY; fi

log=$(mktemp "${TMPDIR:-/tmp}/teka-child-preview.XXXXXX")
(cd "$standalone" && exec node server.js) >"$log" 2>&1 &
pid=$!
stop() { kill -TERM "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }
trap 'stop; exit 130' INT
trap 'stop; exit 143' TERM
trap 'stop' EXIT

for _ in $(seq 1 120); do curl -s -o /dev/null "http://localhost:$port/" && break; kill -0 "$pid" 2>/dev/null || break; sleep .25; done
status=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$port/" || true)
[ "$status" = 200 ] || { echo "child-preview: the app did not start (HTTP $status); log: $log" >&2; exit 1; }

echo "Aperçu enfant (fixture, fictional family; database $db; fixture day ${day:-app default}; log $log)"
echo "1. Sign in as the fictional family: http://localhost:$port/connexion (account in the --family file)"
echo "2. Child player per grade:"
while read -r grade id; do echo "   $grade  http://localhost:$port/app/pilote/$id"; done <<<"$children"

if [ "$check" = 1 ]; then
  first=$(head -1 <<<"$children" | awk '{print $2}')
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$port/app/pilote/$first" || true)
  echo "check: / answered $status; unauthenticated child page answered $code (a redirect to sign-in is expected); stopping"
  exit 0
fi
echo "Ctrl-C stops the server."
wait "$pid"
