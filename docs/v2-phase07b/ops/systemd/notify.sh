#!/bin/sh
# PROPOSAL, NOT INSTALLED. notify.sh failure | heartbeat <last-run.json>
# The endpoint URL comes from the systemd credential "url" (never in the unit, never printed). heartbeat sends only the
# snapshot name and snapshotSha256 of a successful run; failure sends nothing but the failure itself.
set -eu
url=$(cat "$CREDENTIALS_DIRECTORY/url")
case "${1:-}" in
  failure) exec curl -fsS -m 30 --retry 3 -o /dev/null -X POST --data 'teka-v2-media-backup failed' "$url/fail" ;;
  heartbeat)
    body=$(/usr/bin/python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));assert d.get("ok") is True;print(json.dumps({"snapshot":d["snapshot"],"snapshotSha256":d["snapshotSha256"]}))' "$2")
    exec curl -fsS -m 30 --retry 3 -o /dev/null -X POST -H 'Content-Type: application/json' --data "$body" "$url" ;;
  *) echo "usage: notify.sh failure | heartbeat <last-run.json>" >&2; exit 2 ;;
esac
