#!/usr/bin/env python3
"""Phase 09-A.2: local page for the owner's counting-voice decision (2 recordings). 127.0.0.1 only, stdlib only.

    python3 -I serve.py --port 4453 --ledger <evidence>/counting/decisions.jsonl

Serves exactly the two recordings below after checking their sha256, and appends each owner decision (with the
recorded full-play coverage of THAT page session) to the ledger. The page enables the buttons of a recording only
after one continuous play covering >= 95 % of it (same threshold as teka_audio.playback.COVERAGE_MIN). Nothing else is
written; nothing is decided here: the ledger is evidence that the acceptance builder reads.
"""
import argparse, hashlib, json, sys, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path

STORE = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store/"
             "185af54c3f19ec39541db764161c8a7f74d6ba6012fc4313f1a988c94d6f2d7b")
SAMPLES = [
    {"sha256": "e89a50455fd2ba816f8288edab2066ec60866f78f8ecdfd6e2d433dc89e4b91f", "ref": "MED2-P04-V-MS-0902-2-POS@1",
     "lesson": "2026-09-02 MS", "text": "Oui : un, deux, trois. Même en ligne, il y a trois mangues."},
    {"sha256": "c03b332fe404bd97a5656974b19a573fb171b8202a4a8f4a4b25d274ec395a11", "ref": "MED2-P04-VOICE-GS-0909-A1-POS@1",
     "lesson": "2026-09-09 GS", "text": "Oui : un, deux, trois, quatre. Il y a quatre graines dans le bol."},
]
QUESTION = "Dans cet enregistrement, « un » et « deux » sont-ils correctement prononcés ?"
DECISIONS = {"correct": "oui, « un » et « deux » sont corrects",
             "incorrect": "non, « un » ou « deux » est mal prononcé",
             "unsure": "je ne sais pas"}
HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=4453)
    ap.add_argument("--ledger", required=True)
    a = ap.parse_args()
    blobs = {}
    for s in SAMPLES:
        b = (STORE / (s["sha256"] + ".wav")).read_bytes()
        if hashlib.sha256(b).hexdigest() != s["sha256"]:
            sys.exit("refused: %s bytes changed" % s["ref"])
        blobs[s["sha256"]] = b
    page = (HERE / "index.html").read_bytes()
    page_sha = hashlib.sha256(page).hexdigest()
    ledger = Path(a.ledger)
    ledger.parent.mkdir(parents=True, exist_ok=True)

    class H(BaseHTTPRequestHandler):
        def log_message(self, *x):
            pass

        def send(self, code, body, ctype):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                return self.send(200, page, "text/html; charset=utf-8")
            if self.path == "/samples.json":
                body = json.dumps({"samples": SAMPLES, "question": QUESTION, "decisions": DECISIONS,
                                   "pageSha256": page_sha}, ensure_ascii=False).encode()
                return self.send(200, body, "application/json")
            if self.path == "/ledger.json":
                rows = [json.loads(l) for l in ledger.read_text().splitlines() if l.strip()] if ledger.exists() else []
                return self.send(200, json.dumps(rows, ensure_ascii=False).encode(), "application/json")
            if self.path.startswith("/audio/") and self.path.endswith(".wav"):
                sha = self.path[len("/audio/"):-4]
                if sha in blobs:
                    return self.send(200, blobs[sha], "audio/wav")
            return self.send(404, b"not found", "text/plain")

        def do_POST(self):
            if self.path != "/decision" or self.headers.get("Origin") not in (None, "http://127.0.0.1:%d" % a.port,
                                                                              "http://localhost:%d" % a.port):
                return self.send(403, b"refused", "text/plain")
            try:
                d = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4096)))
                s = next(x for x in SAMPLES if x["sha256"] == d["sha256"])
                cov = float(d["coverage"])
                if d["decision"] not in DECISIONS or not (0.95 <= cov <= 1.0) or not d.get("playEndedAt"):
                    raise ValueError("decision needs a full play (>= 95 %) and a known answer")
            except Exception as e:
                return self.send(400, ("refused: %s" % e).encode(), "text/plain")
            row = {"schema": "teka-v2-owner-counting-decision/1", "decidedBy": "owner (local page, 127.0.0.1)",
                   "sha256": s["sha256"], "ref": s["ref"], "lesson": s["lesson"], "text": s["text"],
                   "question": QUESTION, "decision": d["decision"], "decisionFr": DECISIONS[d["decision"]],
                   "note": str(d.get("note") or "")[:500], "coverage": round(cov, 4),
                   "playStartedAt": d.get("playStartedAt"), "playEndedAt": d.get("playEndedAt"),
                   "recordedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "pageSha256": page_sha,
                   "userAgent": self.headers.get("User-Agent", "")[:200]}
            with ledger.open("a") as fh:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
            return self.send(200, json.dumps(row, ensure_ascii=False).encode(), "application/json")

    print("http://127.0.0.1:%d/ page %s ledger %s" % (a.port, page_sha[:12], ledger), flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), H).serve_forever()


if __name__ == "__main__":
    main()
