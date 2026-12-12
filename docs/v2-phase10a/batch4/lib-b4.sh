#!/bin/bash
# Teka Edu Phase 10-A, batch 4 (TD-93): shared checks of the owner kit. Sourced by owner-envelope-b4.sh and
# owner-transfer-b4.sh from the SAME directory; never run alone. Reads no key and opens no connection.
#   b4_tree <release sha>    the kit's own checkout is at exactly that commit and clean (node_modules link allowed)
#   b4_record                reads release-record.conf (pinned by the release SHA); refuses unless STATUS=frozen
#   b4_package <dir>         package.json / manifest.json / media files reproduce the record
#   b4_audio                 the audio gate and acceptance state files reproduce the record
#   b4_actor <file>          the owner's account id from an owner-only file (regular, owned by the user, mode 600,
#                            exactly one lower-case uuid line); cross-checked against the batch-3 production envelope
#                            pub-1 when that envelope is on this Mac. The value is never printed.
# Sets: REPO, REC_*, PKG (absolute). Messages are in French (the owner runs the kit).

# The two READ-ONLY remote commands of owner-envelope-b4.sh (run through ssh; tested locally with stubs by kit-check.sh).
# DB: the recorded manifest list, as teka_preflight (SELECT on that column only), after a hostname guard.
B4_DBREAD="test \"\$(hostname)\" = vps-34a67c11 || { echo pas-DB >&2; exit 9; }; psql -X -w -At -d 'user=teka_preflight dbname=teka_production host=localhost' -c 'select distinct media_manifest_sha256 from teka_v2_release.edition_approval order by 1'"
# WEB: the operator-input names installed and those waiting in any drop zone, then END-OF-LIST, after a hostname guard.
B4_WEBREAD="test \"\$(hostname)\" = vps-fd370808 || { echo pas-WEB >&2; exit 9; }; ls -1A /srv/tootiye/production/operator-input || exit 8; for d in /home/ubuntu/teka-incoming/*/input; do [ ! -d \"\$d\" ] || ls -1A \"\$d\" || exit 7; done; echo END-OF-LIST"

die() { echo "REFUSÉ : $*" >&2; exit 3; }
sha_of() { shasum -a 256 "$1" | cut -d' ' -f1; }
HEX64='^[0-9a-f]{64}$'

b4_tree() {
  local release=$1 head top dirty
  [[ "$release" =~ ^[0-9a-f]{40}$ ]] || die "--release doit être le SHA complet (40 caractères hexadécimaux en minuscules)"
  REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)
  top=$(git -C "$REPO" rev-parse --show-toplevel 2>/dev/null) || die "$REPO n'est pas un dépôt git"
  [ "$(cd "$top" && pwd -P)" = "$REPO" ] || die "le kit n'est pas à sa place dans le dépôt ($REPO)"
  git -C "$REPO" cat-file -e "$release^{commit}" 2>/dev/null || die "le commit $release est inconnu de $REPO"
  head=$(git -C "$REPO" rev-parse --verify 'HEAD^{commit}')
  [ "$head" = "$release" ] || die "référence de version périmée : l'arbre $REPO est à $head, pas à $release"
  # Clean: no tracked change, nothing staged, no untracked file (the node_modules link of a worktree is the only exception).
  local st
  st=$(git -C "$REPO" status --porcelain=v1 --untracked-files=all --ignored=no) || die "git status a échoué dans $REPO"
  dirty=$(printf '%s\n' "$st" | grep -vxF '?? node_modules' | grep -v '^$' || true)
  [ -z "$dirty" ] || die "l'arbre $REPO n'est pas propre (modifications ou fichiers non suivis) :
$(printf '%s\n' "$dirty" | head -10)"
  local f
  for f in docs/v2-phase10a/batch4/lib-b4.sh docs/v2-phase10a/batch4/release-record.conf docs/v2-phase09b/batch3/envelope-tool.ts scripts/v2/release-lib.ts; do
    git -C "$REPO" ls-files --error-unmatch "$f" >/dev/null 2>&1 || die "$f n'est pas suivi dans le commit $release"
  done
}

b4_get() { # key -> value; exactly one line KEY=VALUE, non-empty
  local rec=$REPO/docs/v2-phase10a/batch4/release-record.conf n
  n=$(grep -cE "^$1=" "$rec" || true)
  [ "$n" = 1 ] || die "release-record.conf : $1 doit apparaître exactement une fois ($n)"
  grep -E "^$1=" "$rec" | cut -d= -f2-
}

b4_record() {
  REC_STATUS=$(b4_get STATUS)
  [ "$REC_STATUS" = frozen ] || die "release-record.conf n'est pas gelé (STATUS=$REC_STATUS) : le kit attend la version finale"
  REC_PACKAGE_SHA256=$(b4_get PACKAGE_SHA256)
  REC_NEW_MANIFEST=$(b4_get NEW_MANIFEST_SHA256)
  REC_MEDIA_FILES=$(b4_get MEDIA_FILES)
  REC_EDITIONS=$(b4_get EDITIONS)
  REC_AUDIO_GATE=$(b4_get AUDIO_GATE)
  REC_AUDIO_GATE_SHA256=$(b4_get AUDIO_GATE_SHA256)
  REC_AUDIO_STATE=$(b4_get AUDIO_STATE)
  REC_AUDIO_STATE_SHA256=$(b4_get AUDIO_STATE_SHA256)
  REC_PUBLISHED_REQUIRED=$(b4_get PUBLISHED_MANIFESTS_REQUIRED)
  local v
  for v in "$REC_PACKAGE_SHA256" "$REC_NEW_MANIFEST" "$REC_AUDIO_GATE_SHA256" "$REC_AUDIO_STATE_SHA256"; do
    [[ "$v" =~ $HEX64 ]] || die "release-record.conf : empreinte mal formée ($v)"
  done
  # PUBLISHED_MANIFESTS_REQUIRED: comma-separated, every manifest production must already record (a subset of the live list).
  local d
  for d in ${REC_PUBLISHED_REQUIRED//,/ }; do
    [[ "$d" =~ $HEX64 ]] || die "release-record.conf : PUBLISHED_MANIFESTS_REQUIRED mal formé ($d)"
    [ "$d" != "$REC_NEW_MANIFEST" ] || die "release-record.conf : le nouveau manifeste figure parmi les manifestes déjà publiés"
  done
  [[ "$REC_MEDIA_FILES" =~ ^[1-9][0-9]{0,4}$ ]] && [[ "$REC_EDITIONS" =~ ^[1-9][0-9]{0,3}$ ]] || die "release-record.conf : MEDIA_FILES / EDITIONS"
  [ "$(grep -cE '^ACTOR_USER_ID=' "$REPO/docs/v2-phase10a/batch4/release-record.conf" || true)" = 0 ] || die "release-record.conf ne doit pas contenir ACTOR_USER_ID (fichier local actor-user-id)"
  [[ "$REC_AUDIO_GATE" = /* ]] && [[ "$REC_AUDIO_STATE" = /* ]] || die "release-record.conf : chemins audio absolus attendus"
}

b4_package() {
  local dir=$1 extra n got
  [ -n "$dir" ] && [ -d "$dir" ] && [ ! -L "$dir" ] || die "--package : dossier absent ou lien ($dir)"
  PKG=$(cd "$dir" && pwd -P)
  [ -f "$PKG/package.json" ] && [ -f "$PKG/manifest.json" ] || die "$PKG : package.json ou manifest.json absent"
  got=$(sha_of "$PKG/package.json")
  [ "$got" = "$REC_PACKAGE_SHA256" ] || die "paquet modifié ou différent : sha256(package.json) = $got, attendu $REC_PACKAGE_SHA256"
  got=$(sha_of "$PKG/manifest.json")
  [ "$got" = "$REC_NEW_MANIFEST" ] || die "manifeste du paquet modifié : sha256(manifest.json) = $got, attendu $REC_NEW_MANIFEST"
  extra=$(cd "$PKG" && ls -A | grep -vxE '[0-9a-f]{64}\.[a-z0-9]+|package\.json|manifest\.json|release-manifest\.json' || true)
  [ -z "$extra" ] || die "$PKG contient des entrées inattendues : $(echo $extra | head -c 200)"
  [ -z "$(find "$PKG" -mindepth 1 \( -type l -o ! -type f \))" ] || die "$PKG contient un lien, un dossier ou un fichier spécial"
  n=$(cd "$PKG" && ls | grep -cE '^[0-9a-f]{64}\.[a-z0-9]+$' || true)
  [ "$n" = "$REC_MEDIA_FILES" ] || die "$REC_MEDIA_FILES médias attendus dans le paquet, $n trouvés"
  # Every media file hashes to its own name (one shasum call for all of them).
  got=$(cd "$PKG" && ls | grep -E '^[0-9a-f]{64}\.[a-z0-9]+$' | tr '\n' '\0' | xargs -0 shasum -a 256 | awk '{ n=$2; sub(/\..*/, "", n); if (n != $1) { print $2; bad=1 } } END { exit bad }') \
    || die "média modifié dans le paquet : $(echo $got | head -c 200)"
  got=$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["editions"]))' "$PKG/package.json") || die "package.json illisible"
  [ "$got" = "$REC_EDITIONS" ] || die "$REC_EDITIONS éditions attendues, $got dans package.json"
}

b4_audio() {
  local got
  [ -f "$REC_AUDIO_GATE" ] && [ -f "$REC_AUDIO_STATE" ] || die "porte audio ou état d'acceptation absent ($REC_AUDIO_GATE, $REC_AUDIO_STATE)"
  got=$(sha_of "$REC_AUDIO_GATE")
  [ "$got" = "$REC_AUDIO_GATE_SHA256" ] || die "preuve de porte audio incorrecte : sha256(porte) = $got, attendu $REC_AUDIO_GATE_SHA256"
  got=$(sha_of "$REC_AUDIO_STATE")
  [ "$got" = "$REC_AUDIO_STATE_SHA256" ] || die "état d'acceptation audio incorrect : sha256 = $got, attendu $REC_AUDIO_STATE_SHA256"
  got=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["acceptanceStateSha256"])' "$REC_AUDIO_GATE") || die "porte audio illisible"
  [ "$got" = "$REC_AUDIO_STATE_SHA256" ] || die "la porte audio ne nomme pas cet état d'acceptation ($got)"
}

B4_PUB1=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3/input/pub-1/approval.json
b4_actor() {
  local f=$1 mode owner lines
  [ -e "$f" ] || die "identifiant du compte absent : $f (README §1 : créez-le)"
  [ -f "$f" ] && [ ! -L "$f" ] || die "identifiant du compte : $f n'est pas un fichier ordinaire"
  owner=$(stat -f %u "$f"); mode=$(stat -f %Lp "$f")
  [ "$owner" = "$(id -u)" ] || die "identifiant du compte : $f n'appartient pas à l'utilisateur courant"
  [ "$mode" = 600 ] || die "identifiant du compte : $f a le mode $mode, 600 attendu (chmod 600 $f)"
  lines=$(wc -l < "$f" | tr -d ' ')
  ACTOR=$(cat "$f")
  [ "$lines" = 1 ] && [[ "$ACTOR" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] \
    || { ACTOR=""; die "identifiant du compte mal formé dans $f (une seule ligne : un uuid en minuscules)"; }
  if [ -f "$B4_PUB1" ]; then
    python3 -I -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["actorUserId"] == sys.argv[2] else 1)' "$B4_PUB1" "$ACTOR" \
      || die "l'identifiant du compte diffère de celui signé dans l'enveloppe de production du lot 3 (pub-1)"
    ACTOR_CHECK="égal à celui de l'enveloppe pub-1 du lot 3"
  else
    ACTOR_CHECK="NON comparé (enveloppe pub-1 du lot 3 absente de ce Mac)"
  fi
}
