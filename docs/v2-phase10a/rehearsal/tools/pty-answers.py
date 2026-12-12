#!/usr/bin/env python3
"""Phase 10-A TD-87 LOCAL rehearsal helper: run an operator command in a pseudo-terminal and type each answer only once its
prompt is shown, in order (as an operator would; e.g. the hidden household id of `invite`, then the confirmation phrase).
The answers are never echoed by this helper; the command's own output goes to stdout. stdlib only.

    python3 -I pty-answers.py '<prompt substring>=<answer>' ... -- <command> [args...]   (exit = the command's exit code)
"""
import os, pty, sys

def main():
    i = sys.argv.index("--")
    pairs = [a.split("=", 1) for a in sys.argv[1:i]]
    cmd = sys.argv[i + 1:]
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    buf, k = b"", 0
    while True:
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        buf += chunk
        sys.stdout.buffer.write(chunk); sys.stdout.flush()
        while k < len(pairs) and pairs[k][0].encode() in buf:
            buf = buf.split(pairs[k][0].encode(), 1)[1]
            os.write(fd, (pairs[k][1] + "\n").encode()); k += 1
    _, status = os.waitpid(pid, 0)
    sys.exit(os.waitstatus_to_exitcode(status))

main()
