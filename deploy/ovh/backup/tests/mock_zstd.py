#!/usr/bin/env python3
"""MOCK `zstd` FOR TESTS ONLY. NOT the zstd format (the real zstd binary was not runnable in the authoring session).

Implements the command-line subset the Teka tools call, with an integrity check: `-cq FILE` compress to stdout,
`-tq FILE` test, `-dcq FILE` decompress to stdout. Format: b"MOCKZST1" + zlib stream + CRC-32 of the plaintext.
"""
import sys
import zlib

MAGIC = b"MOCKZST1"


def load(path):
    with open(path, "rb") as fh:
        return fh.read()


def unpack(blob):
    if not blob.startswith(MAGIC) or len(blob) < 12:
        raise ValueError("not mock zstd")
    data = zlib.decompress(blob[8:-4])
    if zlib.crc32(data).to_bytes(4, "big") != blob[-4:]:
        raise ValueError("crc")
    return data


def main(argv):
    flags = "".join(a[1:] for a in argv if a.startswith("-"))
    path = [a for a in argv if not a.startswith("-")][-1]
    try:
        if "t" in flags:
            unpack(load(path))
            return 0
        if "d" in flags:
            sys.stdout.buffer.write(unpack(load(path)))
            return 0
        data = load(path)
        sys.stdout.buffer.write(MAGIC + zlib.compress(data, 6) + zlib.crc32(data).to_bytes(4, "big"))
        return 0
    except (ValueError, zlib.error):
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
