#!/usr/bin/env python3
"""TEST-ONLY independent witness of the total-loss lab (runs on the lab's "web host", never on a database host).
Python stdlib only; NOT a deployable tool.

Journal: one SQLite file (rollback journal, synchronous=FULL, fullfsync) holding `meta` (schema, genesis = enrolment
SHA-256), `event` (seq, canonical JSON line) and `head` (seq, h). Each event is ONE transaction: the event row and the
head row change together or not at all. After the commit, the expected tip is signed with the witness key
(ssh-keygen, namespace teka-dr-witness-tip@v1) and published ATOMICALLY into a separate tip directory:
tmp + sig fsynced -> rename sig -> rename tip -> fsync(directory). A crash between the journal commit and the tip
publication leaves journal != tip, which the gate (total_loss_gate.assess_witness) treats as HOLD.
"""
import json
import os
import shutil
import sqlite3
import subprocess
import time
from typing import Dict, List, Optional

import total_loss_gate as g


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


class Witness:
    def __init__(self, db_path: str, tip_dir: str, sign_key: str, genesis: str, sysid: str, timeline: int, epoch: int = 1):
        self.db_path, self.tip_dir, self.sign_key = db_path, tip_dir, sign_key
        self.genesis, self.sysid, self.timeline, self.epoch = genesis, sysid, timeline, epoch

    # -------------------------------------------------------------------------------------------- storage
    def _con(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.db_path, isolation_level=None)
        con.execute("PRAGMA journal_mode = DELETE")
        con.execute("PRAGMA synchronous = FULL")
        con.execute("PRAGMA fullfsync = ON")
        return con

    @classmethod
    def create(cls, db_path: str, tip_dir: str, sign_key: str, genesis: str, sysid: str, timeline: int, epoch: int = 1) -> "Witness":
        if os.path.lexists(db_path):
            raise FileExistsError(db_path)
        w = cls(db_path, tip_dir, sign_key, genesis, sysid, timeline, epoch)
        con = w._con()
        try:
            con.execute("BEGIN IMMEDIATE")
            con.execute("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)")
            con.execute("CREATE TABLE event (seq INTEGER PRIMARY KEY, line TEXT NOT NULL)")
            con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, h TEXT NOT NULL)")
            con.executemany("INSERT INTO meta VALUES (?, ?)", [("schema", g.SCHEMA_JOURNAL), ("genesis", genesis)])
            con.execute("INSERT INTO head VALUES (1, 0, ?)", (genesis,))
            con.execute("COMMIT")
        finally:
            con.close()
        g.fsync_dir(os.path.dirname(os.path.abspath(db_path)))
        return w

    def append(self, kind: str, attempt: str, op: str, xid: str = "", lsn: str = "", reason: str = "", publish: bool = True,
               at: Optional[str] = None, sysid: Optional[str] = None) -> Dict[str, object]:
        con = self._con()
        try:
            con.execute("BEGIN IMMEDIATE")
            seq, prev = con.execute("SELECT seq, h FROM head WHERE id = 1").fetchone()
            body = {"at": at or now_iso(), "attempt": attempt, "kind": kind, "lsn": lsn, "op": op, "prev": prev, "reason": reason,
                    "seq": seq + 1, "sysid": sysid or self.sysid, "timeline": self.timeline, "xid": xid}
            e = dict(body, h=g.event_hash(body))
            if not g.event_shape(e):
                raise ValueError("witness_event_shape")
            con.execute("INSERT INTO event (seq, line) VALUES (?, ?)", (e["seq"], g.canonical(e).decode("ascii")))
            con.execute("UPDATE head SET seq = ?, h = ? WHERE id = 1", (e["seq"], e["h"]))
            con.execute("COMMIT")
        except BaseException:
            if con.in_transaction:
                con.execute("ROLLBACK")
            raise
        finally:
            con.close()
        if publish:
            self.publish_tip()
        return e

    def events(self) -> List[Dict[str, object]]:
        events, why = g.read_journal(self.db_path, self.genesis)
        if why and why != "witness_empty":
            raise ValueError(why)
        return events

    # -------------------------------------------------------------------------------------------- expected tip
    def tip_record(self, epoch: Optional[int] = None, role: str = "witness") -> Dict[str, object]:
        ev = self.events()
        last = ev[-1]
        return {"count": len(ev), "enrolment_sha256": self.genesis, "epoch": self.epoch if epoch is None else epoch, "h": last["h"],
                "issued_at": now_iso(), "log_sha256": g.log_digest(ev), "prev": last["prev"], "role": role, "schema": g.SCHEMA_TIP,
                "seq": last["seq"]}

    def publish_tip(self, record: Optional[Dict[str, object]] = None, tip_dir: Optional[str] = None, key: Optional[str] = None) -> str:
        d = tip_dir or self.tip_dir
        os.makedirs(d, mode=0o700, exist_ok=True)
        tmp = os.path.join(d, ".tip.tmp.json")
        for p in (tmp, tmp + ".sig"):
            if os.path.lexists(p):
                os.unlink(p)
        data = g.canonical(record or self.tip_record())
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, data)
            os.fsync(fd)
        finally:
            os.close(fd)
        p = subprocess.run(["ssh-keygen", "-q", "-Y", "sign", "-f", key or self.sign_key, "-n", g.NS_TIP, tmp], capture_output=True,
                           stdin=subprocess.DEVNULL)
        if p.returncode != 0:
            raise RuntimeError("witness tip signing failed")
        fd = os.open(tmp + ".sig", os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(tmp + ".sig", os.path.join(d, "tip.json.sig"))
        os.replace(tmp, os.path.join(d, "tip.json"))
        g.fsync_dir(d)
        return g.sha256_bytes(data)

    def tip_paths(self, tip_dir: Optional[str] = None):
        d = tip_dir or self.tip_dir
        return os.path.join(d, "tip.json"), os.path.join(d, "tip.json.sig")

    # -------------------------------------------------------------------------------------------- lab helpers
    def snapshot(self, db_path: str, tip_dir: str, publish: bool = True) -> "Witness":
        """Consistent copy through the SQLite backup API (never a file copy of a live journal) + its own tip store."""
        src = self._con()
        dst = sqlite3.connect(db_path, isolation_level=None)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        w = Witness(db_path, tip_dir, self.sign_key, self.genesis, self.sysid, self.timeline, self.epoch)
        if publish:
            w.publish_tip()
        return w

    def copy_tip_to(self, tip_dir: str) -> None:
        os.makedirs(tip_dir, mode=0o700, exist_ok=True)
        for f in ("tip.json", "tip.json.sig"):
            shutil.copy(os.path.join(self.tip_dir, f), os.path.join(tip_dir, f))

    def drop_last_event_reheaded(self) -> None:
        """ATTACK (lab negatives only): remove the last COMPLETE event and rewrite the head consistently, so the
        journal is a perfectly valid shorter prefix. Only the independent tip can tell."""
        con = self._con()
        try:
            con.execute("BEGIN IMMEDIATE")
            (n,) = con.execute("SELECT max(seq) FROM event").fetchone()
            con.execute("DELETE FROM event WHERE seq = ?", (n,))
            row = con.execute("SELECT line FROM event WHERE seq = ?", (n - 1,)).fetchone()
            h = json.loads(row[0])["h"] if row else self.genesis
            con.execute("UPDATE head SET seq = ?, h = ? WHERE id = 1", (n - 1, h))
            con.execute("COMMIT")
        finally:
            con.close()
