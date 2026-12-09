# Phase 07-C ops LAB ONLY: a disposable Ubuntu 26.04 container with systemd as PID 1, to test the media backup units.
FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus python3 age curl rsync rclone acl sudo ca-certificates && rm -rf /var/lib/apt/lists/*
# Phase 07-D.1: the container is --privileged, and binfmt_misc is NOT per container: systemd-binfmt.service (enabled here by
# /usr/lib/binfmt.d/python3.14.conf) clears every handler of the Docker Desktop VM kernel at boot and registers its own.
# Lab runs r8-r10 of 2026-12-09 removed Docker Desktop's Rosetta amd64 handler that way (amd64 builds then failed with
# "exec format error"). The lab never touches binfmt_misc: the unit and the mount/automount are masked.
RUN systemctl mask systemd-binfmt.service proc-sys-fs-binfmt_misc.automount proc-sys-fs-binfmt_misc.mount
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
