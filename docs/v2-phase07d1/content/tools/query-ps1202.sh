#!/bin/bash
# Phase 07-D.1 content §5.4: READ-ONLY check of which ps1202 (PS 2026-12-02) editions the owner preview holds.
# READ ONLY transaction; credentials from the owner-preview cluster.env (never printed). usage: query-ps1202.sh <out file>
set -euo pipefail; umask 077
OUT=${1:?out}
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
URL="${DATABASE_ADMIN_URL%/*}/teka_test_p07a_owner"
export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=60000"
/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d "$URL" -c "select e.lesson_key||'|'||e.version_no||'|'||e.content_sha256||'|'||e.created_at||'|'||coalesce((select string_agg(v.kind||':'||coalesce(v.resume_policy,'-'), ',') from teka_v2_pilot.edition_event v where v.edition_id = e.id),'')||'|'||(exists(select 1 from teka_v2_pilot.visible_edition w where w.edition_id = e.id))::text||'|intro='||coalesce((select a->'introAudio'->>'mediaId'||'@'||(a->'introAudio'->>'version') from jsonb_array_elements(e.content->'activities') a where a->>'key'='ps1202-3'),'?') from teka_v2_pilot.lesson_edition e where e.lesson_key = 'pilot.december.LSN2-PS-1202' order by e.version_no" > "$OUT"
echo "exit=0 at=$(date -u +%FT%TZ)" > "$OUT.exit"
