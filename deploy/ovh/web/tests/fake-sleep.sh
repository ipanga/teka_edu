#!/bin/sh
# FAKE `sleep` (disposable test container only): health polling runs instantly; calls are counted.
echo "$*" >> /tmp/fake-docker/sleep.log
exit 0
