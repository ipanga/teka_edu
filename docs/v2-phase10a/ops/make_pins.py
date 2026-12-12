#!/usr/bin/env python3
"""Writes docs/v2-phase10a/ops/install-pins.sha256: SHA-256 of every file BACKUP-INSTALL installs on WEB, keyed by its
INSTALLED path (format of `sha256sum -c` and of `teka_media_ops_check.py install-check --pins`). Run from the tree root:
python3 -I docs/v2-phase10a/ops/make_pins.py"""
import hashlib
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
LIB = "/usr/local/lib/teka-edu-ops/media-backup/"
U = "docs/v2-phase07c/ops/systemd/"
MAP = [
    ("scripts/v2/media-backup/teka_media_backup.py", LIB + "teka_media_backup.py"),
    ("scripts/v2/media-backup/teka_media_offsite.py", LIB + "teka_media_offsite.py"),
    ("deploy/ovh/backup/teka_media_ops_check.py", LIB + "teka_media_ops_check.py"),
    (U + "notify.sh", LIB + "notify.sh"),
] + [(U + n, "/etc/systemd/system/" + n) for n in (
    "teka-v2-media-backup.service", "teka-v2-media-backup.timer", "teka-v2-media-offsite.service",
    "teka-v2-media-offsite-check.service", "teka-v2-media-offsite-check.timer",
    "teka-v2-media-heartbeat@.service", "teka-v2-media-alert@.service")] + [
    ("docs/v2-phase10a/ops/systemd/teka-v2-media-backup.service.d/10-disk-guard.conf",
     "/etc/systemd/system/teka-v2-media-backup.service.d/10-disk-guard.conf"),
    ("docs/v2-phase10a/ops/media-offsite.env", "/etc/teka-edu-ops/media-offsite.env"),
]


def render():
    lines = []
    for src, dst in MAP:
        with open(os.path.join(ROOT, src), "rb") as fh:
            lines.append(hashlib.sha256(fh.read()).hexdigest() + "  " + dst + "\n")
    return "".join(lines)


if __name__ == "__main__":
    with open(os.path.join(ROOT, "docs/v2-phase10a/ops/install-pins.sha256"), "w") as out:
        out.write(render())
    print("pins:", len(MAP))
