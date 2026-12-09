#!/bin/bash
# Phase 07-D.1 content §5.3 (re-verification; adds cluster identity): READ-ONLY export of the 2026-09-03 baseline editions (and every September edition's pinned
# sha256) from the owner-preview database teka_test_p07a_owner on the local cluster (127.0.0.1:45530).
# Every statement runs in a READ ONLY transaction (default_transaction_read_only=on); nothing is written to the DB.
# Credentials: the owner-preview cluster.env (never printed). usage: query.sh <new out dir>
set -euo pipefail; umask 077
OUT=${1:?out}; mkdir "$OUT"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
URL="${DATABASE_ADMIN_URL%/*}/teka_test_p07a_owner"
export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=60000"
Q() { /opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d "$URL" -c "$1"; }
KEYS="'pilot.ps.les-mots-du-jardin','pilot.ms.le-panier-d-oka','pilot.gs.les-coquillages-d-oka'"
Q "show transaction_read_only" > "$OUT/session-read-only.txt"
Q "select json_build_object('database', current_database(), 'server_version', current_setting('server_version'), 'at', now(), 'read_only', current_setting('transaction_read_only'))" > "$OUT/session.json"
# cluster identity (read-only catalog/control functions): which cluster and database answered
Q "select json_build_object('database', current_database(), 'database_oid', (select oid from pg_database where datname = current_database()), 'system_identifier', (select system_identifier::text from pg_control_system()), 'server_port', current_setting('port'))" > "$OUT/db-identity.json"
Q "select coalesce(json_agg(x order by x.lesson_key, x.version_no), '[]') from (select e.id, e.lesson_key, e.version_no, e.grade_code, e.assignment_date, e.slot, e.content_origin, e.template_ref, e.schema_ref, e.source_release_id, e.base_lesson_version_id, e.content_sha256, public.teka_jsonb_sha256(e.content) as recomputed_sha256, e.created_by_user_id, u.email as created_by_email, e.created_at, e.content from teka_v2_pilot.lesson_edition e left join public.auth_user u on u.id::text = e.created_by_user_id::text where e.lesson_key in ($KEYS)) x" > "$OUT/db-editions-2026-09-03.json"
Q "select coalesce(json_agg(x order by x.recorded_at, x.seq), '[]') from (select v.*, e.lesson_key, e.version_no from teka_v2_pilot.edition_event v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id where e.lesson_key in ($KEYS)) x" > "$OUT/db-edition-events-2026-09-03.json"
Q "select coalesce(json_agg(x order by x.grade_code), '[]') from (select v.*, e.lesson_key, e.version_no from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id where e.lesson_key in ($KEYS)) x" > "$OUT/db-visible-2026-09-03.json"
# every sha256 pinned by a September edition: lesson_key|version_no|date|grade|event kinds|sha256 (classifier input)
Q "select e.lesson_key||'|'||e.version_no||'|'||e.assignment_date||'|'||e.grade_code||'|'||coalesce((select string_agg(distinct v.kind, ',') from teka_v2_pilot.edition_event v where v.edition_id = e.id), '')||'|'||s.sha from teka_v2_pilot.lesson_edition e cross join lateral (select distinct jsonb_path_query(e.content, 'strict \$.**.sha256') #>> '{}' as sha) s where e.assignment_date between '2026-09-01' and '2026-09-30' order by 1" > "$OUT/owner-db-september-edition-shas.txt"
Q "select count(*) from teka_v2_pilot.lesson_edition where assignment_date between '2026-09-01' and '2026-09-30'" > "$OUT/september-edition-count.txt"
( cd "$OUT" && shasum -a 256 *.json *.txt > SHA256SUMS )
echo "exit=0 at=$(date -u +%FT%TZ)" > "$OUT/exit"
