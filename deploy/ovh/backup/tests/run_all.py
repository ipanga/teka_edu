#!/usr/bin/env python3
"""Run the offline unit suites (no Docker, no network): python3 -I run_all.py [--tmp DIR] [--with-network-suites].

--tmp sets tempfile.tempdir so every disposable root lands in a chosen scratch directory (created 0700 if absent).
--with-network-suites also runs deploy/ovh/network/tests (egress renderer and public-edge checker, both offline).
The Docker integration rehearsal is separate: integration_docker.py.
"""
import importlib.util
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SUITES = [os.path.join(HERE, n) for n in ("test_include.py", "test_receipt.py", "test_restore_unit.py", "test_db_recovery_unit.py",
                                                "test_total_loss_gate.py", "test_lost_source_unit.py",
                                                "test_v2_backup_coverage.py", "test_media_ops_check.py")]
NET = os.path.join(HERE, "..", "..", "network", "tests")


def main(argv):
    if "--tmp" in argv:
        d = argv[argv.index("--tmp") + 1]
        os.makedirs(d, mode=0o700, exist_ok=True)
        tempfile.tempdir = d
    suites = list(SUITES)
    if "--with-network-suites" in argv:
        suites += [os.path.join(NET, n) for n in ("test_egress.py", "test_public_edge.py")]
    loader = unittest.TestLoader()
    all_tests = unittest.TestSuite()
    for path in suites:
        name = os.path.splitext(os.path.basename(path))[0]
        spec = importlib.util.spec_from_file_location(name, path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        all_tests.addTests(loader.loadTestsFromModule(mod))
    res = unittest.TextTestRunner(verbosity=1).run(all_tests)
    left = os.listdir(tempfile.gettempdir()) if "--tmp" in argv else []
    left = [x for x in left if x.startswith(("teka-bkeg-", "teka-receipt.", "teka-restore.", "teka-egress-", "teka-dbrec", "teka-mopc-"))]
    print(f"leftover disposable temp entries: {len(left)}")
    return 0 if res.wasSuccessful() and not left else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
