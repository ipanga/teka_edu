#!/usr/bin/env python3
"""LOCAL rehearsal helper: run an operator command in a pseudo-terminal and type its confirmation phrase only once the
prompt « … to continue: » is shown (as an operator would). stdlib only.

    python3 -I pty-confirm.py <phrase> -- <command> [args...]     (output on stdout; exit = the command's exit code)
"""
import os, pty, sys

def main():
    i = sys.argv.index("--")
    phrase, cmd = sys.argv[1], sys.argv[i + 1:]
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    buf, sent = b"", False
    while True:
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        buf += chunk
        sys.stdout.buffer.write(chunk); sys.stdout.flush()
        if not sent and b"to continue: " in buf:
            os.write(fd, (phrase + "\n").encode()); sent = True
    _, status = os.waitpid(pid, 0)
    sys.exit(os.waitstatus_to_exitcode(status))

main()
