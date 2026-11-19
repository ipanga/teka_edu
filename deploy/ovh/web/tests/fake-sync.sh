#!/bin/sh
# FAKE `sync` wrapper (disposable test container only): records the paths the release tool asks to make durable, then
# runs the REAL sync on them. With /tmp/fake-docker/sync-fail present a per-path sync fails (simulated fsync error).
echo "$*" >> /tmp/fake-docker/sync.log
if [ -f /tmp/fake-docker/sync-fail ] && [ $# -gt 0 ]; then echo "sync: simulated fsync failure" >&2; exit 1; fi
exec /bin/sync "$@"
