#!/usr/bin/env python3
"""MOCK `age` FOR TESTS ONLY. THIS IS NOT age AND NOT AGE CRYPTOGRAPHY.

Why it exists: the session that wrote these tools could not run the real `age` binary (tool permission), and age's
X25519/ChaCha20-Poly1305 are not in the Python standard library. This mock reproduces only what the Teka tools depend
on: the `age-encryption.org/v1` header line, `-> X25519` recipient stanza lines and a `---` header terminator, the
`-r/-i/-d/-o` command-line shape, an identity file containing `AGE-SECRET-KEY-`, and AUTHENTICATION (any modified byte
makes decryption fail with a non-zero exit). Its "encryption" (SHA-256 counter keystream + HMAC-SHA-256, key derived
from the recipient string) is NOT confidential against anyone who knows the recipient. Never use it for real data.

  mock_age.py keygen -o <identity>            prints the mock recipient
  mock_age.py -r <recipient> -o <out> <in>     "encrypt"
  mock_age.py -d -i <identity> -o <out> <in>   "decrypt" (exit 1 on any tampering or wrong identity)
"""
import base64
import hashlib
import hmac
import os
import sys

MAGIC = b"age-encryption.org/v1\n"


def recipient_of(secret: str) -> str:
    return "age1mock" + hashlib.sha256(secret.encode()).hexdigest()[:40]


def keys(recipient: str, nonce: bytes):
    k = hashlib.sha256(b"mock-age-v1|" + recipient.encode() + b"|" + nonce).digest()
    return hashlib.sha256(k + b"enc").digest(), hashlib.sha256(k + b"mac").digest()


def stream(k: bytes, n: int) -> bytes:
    out = bytearray()
    c = 0
    while len(out) < n:
        out += hashlib.sha256(k + c.to_bytes(8, "big")).digest()
        c += 1
    return bytes(out[:n])


def xor(a: bytes, b: bytes) -> bytes:
    return bytes(x ^ y for x, y in zip(a, b))


def read_identity(path: str) -> str:
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if line.startswith("AGE-SECRET-KEY-"):
                return line.strip()
    raise SystemExit(1)


def main(argv):
    if argv[:1] == ["keygen"]:
        out = argv[argv.index("-o") + 1]
        secret = "AGE-SECRET-KEY-1MOCK" + os.urandom(24).hex().upper()
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as fh:
            fh.write("# MOCK test identity for mock_age.py (NOT an age key)\n" + secret + "\n")
        print(recipient_of(secret))
        return 0
    if "--version" in argv:
        print("MOCK-NOT-AGE")
        return 0
    decrypt = "-d" in argv
    out = argv[argv.index("-o") + 1]
    src = argv[-1]
    with open(src, "rb") as fh:
        data = fh.read()
    if decrypt:
        recipient = recipient_of(read_identity(argv[argv.index("-i") + 1]))
        if not data.startswith(MAGIC):
            return 1
        try:
            end = data.index(b"\n", data.index(b"\n--- ") + 1) + 1
        except ValueError:
            return 1
        header = data[:end]
        lines = header.split(b"\n")
        nonce = base64.b64decode(lines[1].split(b" ")[2][4:])
        enc, mac = keys(recipient, nonce)
        body, tag = data[end:-32], data[-32:]
        if not hmac.compare_digest(hmac.new(mac, header + body, hashlib.sha256).digest(), tag):
            return 1
        plain = xor(body, stream(enc, len(body)))
    else:
        recipient = argv[argv.index("-r") + 1]
        nonce = os.urandom(16)
        enc, mac = keys(recipient, nonce)
        header = (MAGIC + b"-> X25519 MOCK" + base64.b64encode(nonce) + b"\n" + base64.b64encode(b"mock-wrapped-file-key") +
                  b"\n--- " + base64.b64encode(hashlib.sha256(nonce).digest()[:16]) + b"\n")
        body = xor(data, stream(enc, len(data)))
        plain = header + body + hmac.new(mac, header + body, hashlib.sha256).digest()
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(plain)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
