# Phase 07-C ops LAB ONLY: a disposable Ubuntu 26.04 container with systemd as PID 1, to test the media backup units.
FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus python3 age curl rsync rclone acl sudo ca-certificates && rm -rf /var/lib/apt/lists/*
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
