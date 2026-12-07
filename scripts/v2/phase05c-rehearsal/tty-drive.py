#!/usr/bin/env python3
"""Pseudo-terminal driver for the Phase 05-C operator rehearsal (run as: python3 -I tty-drive.py ...). Standard library only.

  tty-drive.py --answers ANSWERS.json --transcript FILE --result FILE [--idle SECONDS] -- docker run ... -it ... IMAGE ARGS

The real operator CLI refuses a non-terminal stdin/stdout (tty_required) and takes its household id and its typed confirmation from
a terminal only. This script is the "dedicated tty script": it gives the child a genuine pty and types the answers the harness decided
on, nothing else. ANSWERS.json: [{"expect": "<prompt text>", "send": "<answer>", "hidden": true|false}, ...] in order. Each answer is typed
only after its prompt text has appeared; if the child ends first, the remaining answers are simply not sent (a refusal before the prompt).

Guards (refused with exit 98 before anything starts): the command must be `docker run` with `--pull never` and exactly one
`--network`, which is the lab database network `teka-p05c-rb-db` or `none`; no privileged / capability-adding / device / host-namespace /
publish option and no Docker socket mount.
The transcript is ANSI-stripped, and every hidden answer is replaced by [hidden]. The result file holds the child's exit code,
how many prompts were answered and the transcript digest. Exit 0 unless the driver itself failed (97 idle timeout, 98 refused, 99 bad input).
"""
import fcntl
import hashlib
import json
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

LAB_NETWORK = "teka-p05c-rb-db"
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Za-z0-9]|\x1b[=>]")
DENY_PREFIXES = ("--privileged", "--cap-add", "--device", "--pid", "--ipc", "--uts", "--userns", "--publish", "--add-host", "--volumes-from")


def fail(code, message):
    print(json.dumps({"driver": "refused" if code == 98 else "failed", "code": message}), file=sys.stderr)
    sys.exit(code)


def check_command(cmd):
    if cmd[:2] != ["docker", "run"]:
        fail(98, "not_docker_run")
    nets = [cmd[i + 1] for i, a in enumerate(cmd[:-1]) if a in ("--network", "--net")]
    if len(nets) != 1 or nets[0] not in (LAB_NETWORK, "none"):
        fail(98, "network_not_lab")
    if any(a.startswith(("--network=", "--net=")) for a in cmd):
        fail(98, "network_form")
    pulls = [cmd[i + 1] for i, a in enumerate(cmd[:-1]) if a == "--pull"]
    if pulls != ["never"]:
        fail(98, "pull_not_never")
    # The only allowed option sharing the "--pid" prefix is the hardening limit --pids-limit 128 (not a namespace flag).
    pids = [i for i, a in enumerate(cmd) if a == "--pids-limit" or a.startswith("--pids-limit=")]
    if len(pids) > 1:
        fail(98, "option_refused")
    allowed = set()
    for i in pids:
        if cmd[i] == "--pids-limit" and i + 1 < len(cmd) and cmd[i + 1] == "128":
            allowed = {i, i + 1}
        elif cmd[i] != "--pids-limit=128":
            fail(98, "option_refused")
        else:
            allowed = {i}
    for i, a in enumerate(cmd):
        if i in allowed:
            continue
        if a.startswith(DENY_PREFIXES) or a.startswith(("-p", "-P")) or "docker.sock" in a:
            fail(98, "option_refused")


def main(argv):
    if "--" not in argv:
        fail(99, "usage")
    split = argv.index("--")
    opts, cmd = argv[1:split], argv[split + 1 :]
    cfg = {"idle": 180.0}
    i = 0
    while i < len(opts):
        k = opts[i]
        if k in ("--answers", "--transcript", "--result", "--idle") and i + 1 < len(opts):
            cfg[k[2:]] = float(opts[i + 1]) if k == "--idle" else opts[i + 1]
            i += 2
        elif k == "--lab-network" and i + 1 < len(opts):
            # Phase 06: the lab network name is parametric (teka-pNNc-...-db only); default stays teka-p05c-rb-db.
            if not re.fullmatch(r"teka-p[0-9]{2}c(-[a-z0-9]+)*-db", opts[i + 1]):
                fail(99, "lab_network_invalid")
            global LAB_NETWORK
            LAB_NETWORK = opts[i + 1]
            i += 2
        else:
            fail(99, "usage")
    for need in ("answers", "transcript", "result"):
        if need not in cfg:
            fail(99, "usage")
    check_command(cmd)
    with open(cfg["answers"], encoding="utf-8") as f:
        answers = json.load(f)
    if not isinstance(answers, list) or not all(isinstance(a, dict) and isinstance(a.get("expect"), str) and isinstance(a.get("send"), str) for a in answers):
        fail(99, "answers_invalid")

    pid, master = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 200, 0, 0))
        os.execvp(cmd[0], cmd)
    raw = b""
    cursor = 0
    sent = 0
    last = time.monotonic()
    timed_out = False
    while True:
        r, _, _ = select.select([master], [], [], 1.0)
        if r:
            try:
                chunk = os.read(master, 4096)
            except OSError:
                break
            if not chunk:
                break
            raw += chunk
            last = time.monotonic()
        elif time.monotonic() - last > cfg["idle"]:
            timed_out = True
            os.kill(pid, signal.SIGTERM)
            time.sleep(3)
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            break
        while sent < len(answers):
            text = ANSI.sub("", raw[cursor:].decode("utf-8", "replace"))
            at = text.find(answers[sent]["expect"])
            if at < 0:
                break
            cursor = len(raw)  # later prompts are searched only in output that follows this answer
            os.write(master, (answers[sent]["send"] + "\r").encode())
            sent += 1
            last = time.monotonic()
    try:
        _, status = os.waitpid(pid, 0)
        code = os.waitstatus_to_exitcode(status)
    except ChildProcessError:
        code = -1
    text = ANSI.sub("", raw.decode("utf-8", "replace")).replace("\r\n", "\n").replace("\r", "\n")
    for a in answers:
        if a.get("hidden") and a["send"]:
            text = text.replace(a["send"], "[hidden]")
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
    with os.fdopen(os.open(cfg["transcript"], flags, 0o600), "w", encoding="utf-8") as f:
        f.write(text)
    result = {"exit": code, "answersMatched": sent, "answersTotal": len(answers), "timedOut": timed_out, "transcriptSha256": hashlib.sha256(text.encode()).hexdigest()}
    with os.fdopen(os.open(cfg["result"], flags, 0o600), "w", encoding="utf-8") as f:
        json.dump(result, f)
    print(json.dumps(result))
    sys.exit(97 if timed_out else 0)


main(sys.argv)
