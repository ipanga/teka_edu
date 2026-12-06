#!/usr/bin/env bash
# PAUSE SHIM for tests/test-teka-release.sh (post-closure review): installed TEMPORARILY as /usr/local/bin/{cat,mv,mkdir,cut,flock}
# inside the disposable test container only, by the few concurrency scenarios that need to stop a tool between two
# file-system steps (the fake Docker pause cannot, because no Docker call happens there). It then runs the real
# /usr/bin/<name> with the same arguments.
#
# Token: /tmp/fake-docker/shim-<name>.on holds a shell glob; the FIRST call whose full argument string matches it takes
# the token (atomic rename), creates shim-<name>.paused and waits (bounded, 30 s) for shim-<name>.resume, which it then
# removes after .paused. No token = no effect.
name=${0##*/}
F=/tmp/fake-docker
tok="$F/shim-$name.on"
if [ -f "$tok" ]; then
  pat=$(/usr/bin/cat "$tok" 2>/dev/null || true)
  # shellcheck disable=SC2254  # the token is a glob on purpose
  case "$*" in
    $pat)
      if [ -n "$pat" ] && /usr/bin/mv "$tok" "$F/shim-$name.taken" 2>/dev/null; then
        : > "$F/shim-$name.paused"; n=0
        while [ ! -e "$F/shim-$name.resume" ] && [ "$n" -lt 600 ]; do /bin/sleep 0.05; n=$((n + 1)); done
        /usr/bin/rm -f "$F/shim-$name.paused" "$F/shim-$name.resume"   # .paused first: "resume gone" implies "no longer paused"
      fi ;;
  esac
fi
exec "/usr/bin/$name" "$@"
