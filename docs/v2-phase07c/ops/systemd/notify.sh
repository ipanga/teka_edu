#!/bin/sh
# PROPOSAL, NOT INSTALLED. notify.sh failure <job> | heartbeat <last-run.json>
# The endpoint URL comes from the systemd credential "url" (never in a unit, never printed, never in argv: curl reads
# it from a config file on stdin). heartbeat sends only the snapshot name and snapshotSha256 of a successful run.
set -eu
url=$(cat "$CREDENTIALS_DIRECTORY/url")
case "$url" in https://*|http://127.0.0.1:*) ;; *) echo "notify: url must be https" >&2; exit 2;; esac
post() { # post <url> <content-type> <body>: the URL goes to curl through stdin (-K -), not the process list
  printf 'url = "%s"\n' "$1" | exec curl -fsS -m 30 --retry 3 -o /dev/null -X POST -H "Content-Type: $2" --data "$3" -K -
}
case "${1:-}" in
  failure)
    job=${2:-teka-v2-media}
    case "$job" in *[!a-z0-9-]*) echo "notify: bad job name" >&2; exit 2;; esac
    post "$url/fail" text/plain "$job failed" ;;
  heartbeat)
    body=$(/usr/bin/python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));assert d.get("ok") is True;print(json.dumps({"snapshot":d["snapshot"],"snapshotSha256":d["snapshotSha256"]}))' "$2")
    post "$url" application/json "$body" ;;
  *) echo "usage: notify.sh failure <job> | heartbeat <last-run.json>" >&2; exit 2 ;;
esac
