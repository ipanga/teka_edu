#!/bin/bash
# TEST ONLY (kit-check.sh section I): stands in for ssh. Drops the ssh options, requires WEB's address, and runs the
# remote command with `docker exec` in the disposable container @CID@ (replaced by kit-check.sh). Never a real host.
while [ $# -gt 0 ]; do case "$1" in -F|-i|-o) shift 2 ;; -T|-t|-q|-n) shift ;; *) break ;; esac; done
[ "${1:-}" = ubuntu@51.222.220.78 ] || { echo "stub-ssh: unexpected host ${1:-}" >&2; exit 255; }
shift
exec docker exec -i @CID@ bash -c "$*"
