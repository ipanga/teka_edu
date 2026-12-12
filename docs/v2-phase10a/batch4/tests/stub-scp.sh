#!/bin/bash
# TEST ONLY (kit-check.sh section I): stands in for scp with `docker cp` into the disposable container @CID@.
while [ $# -gt 2 ]; do case "$1" in -F|-i|-o) shift 2 ;; -q) shift ;; *) break ;; esac; done
src=$1; dst=${2#ubuntu@51.222.220.78:}
[ "$dst" != "$2" ] || { echo "stub-scp: unexpected destination $2" >&2; exit 255; }
exec docker cp "$src" "@CID@:$dst"
