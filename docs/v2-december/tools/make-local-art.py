#!/usr/bin/env python3
"""Render the December local cards (no AI): geometric shapes, cube towers, pattern strips, typographic letters and
numerals, and composites of existing library pictures. Deterministic given the same Pillow version and font.

    python3 -I docs/v2-december/tools/make-local-art.py --media DIR_WITH_LIBRARY_BYTES --font GEIST_TTF --out NEW_DIR

--media  a directory holding library bytes named <sha256>.webp (the fixture media root).
--font   Geist-Regular.ttf (SIL Open Font License 1.1, shipped in node_modules/next/dist/compiled/@vercel/og/).
Writes NEW_DIR/<mediaId>.webp and NEW_DIR/local-art.json (id, sha256, size, inputs). Approves nothing.
"""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, __version__ as PIL_VERSION

ROOT = Path(__file__).resolve().parents[3]
CREAM = (252, 246, 239, 255)
INK = (31, 42, 68, 255)
LINE = (92, 64, 44, 255)
COL = {"RED": (214, 69, 56, 255), "BLUE": (52, 112, 186, 255), "YELLOW": (240, 190, 50, 255), "GREEN": (86, 154, 82, 255)}
WOOD, WOOD_D = (222, 176, 116, 255), (176, 128, 74, 255)
S = 512
W, H = 1024, 440


def canvas(w=S, h=S):
    return Image.new("RGBA", (w, h), CREAM)


def poly(d, pts, fill):
    d.polygon(pts, fill=fill, outline=LINE, width=6)


def shape(d, kind, cx, cy, r, fill, turned=False):
    if kind == "CIRCLE":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=LINE, width=6)
    elif kind == "SQUARE":
        a = math.pi / 4 if turned else 0
        pts = [(cx + r * math.sqrt(2) * math.cos(a + math.pi / 4 + k * math.pi / 2), cy + r * math.sqrt(2) * math.sin(a + math.pi / 4 + k * math.pi / 2)) for k in range(4)]
        if turned:
            pts = [(cx + r * 1.25 * math.cos(k * math.pi / 2), cy + r * 1.25 * math.sin(k * math.pi / 2)) for k in range(4)]
        poly(d, pts, fill)
    elif kind == "TRIANGLE":
        s = 1 if not turned else -1
        pts = [(cx, cy - s * r * 1.05), (cx + r * 1.1, cy + s * r * 0.85), (cx - r * 1.1, cy + s * r * 0.85)]
        poly(d, pts, fill)
    elif kind == "RECTANGLE":
        d.rectangle([cx - r * 1.4, cy - r * 0.7, cx + r * 1.4, cy + r * 0.7], fill=fill, outline=LINE, width=6)


def dashed_slot(d, box):
    x0, y0, x1, y1 = box
    step = 18
    for x in range(int(x0), int(x1), step * 2):
        d.line([(x, y0), (min(x + step, x1), y0)], fill=LINE, width=5)
        d.line([(x, y1), (min(x + step, x1), y1)], fill=LINE, width=5)
    for y in range(int(y0), int(y1), step * 2):
        d.line([(x0, y), (x0, min(y + step, y1))], fill=LINE, width=5)
        d.line([(x1, y), (x1, min(y + step, y1))], fill=LINE, width=5)


def cube(d, x, y, size):
    d.rectangle([x, y, x + size, y + size], fill=WOOD, outline=WOOD_D, width=6)
    d.line([(x + 14, y + 14), (x + size - 14, y + 14)], fill=(238, 204, 150, 255), width=5)


def tower(d, cx, base, n, size=78):
    for k in range(n):
        cube(d, cx - size // 2, base - (k + 1) * size, size)


def text_card(font_path, ch, single_story_a=False):
    im = canvas()
    d = ImageDraw.Draw(im)
    if single_story_a:
        # School-print single-storey "a": a round bowl and a straight stem, same stroke weight as the font.
        # Same box and stroke as the rendered "o" (x 167-345, y 154-356, stroke 48 px).
        sw, top, bottom, x0, x1 = 46, 154, 356, 160, 352
        d.ellipse([x0, top, x1 - 18, bottom], outline=INK, width=sw)
        d.rectangle([x1 - sw, top, x1, bottom], fill=INK)
        return im
    size = 330
    font = ImageFont.truetype(font_path, size)
    box = d.textbbox((0, 0), ch, font=font, stroke_width=10)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((S - w) / 2 - box[0], (S - h) / 2 - box[1]), ch, font=font, fill=INK, stroke_width=10, stroke_fill=INK)
    return im


def library_bytes(media, mid):
    with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            if row["mediaId"] == mid:
                p = Path(media) / (row["sha256"] + ".webp")
                if hashlib.sha256(p.read_bytes()).hexdigest() != row["sha256"]:
                    raise SystemExit("digest mismatch for %s" % mid)
                return Image.open(p).convert("RGBA"), row["sha256"]
    raise SystemExit("not in library: %s" % mid)


def strip(media, ids):
    im = canvas(W, H)
    n = len(ids) + 1
    cell = W // n
    used = []
    for i, mid in enumerate(ids):
        tile, sha = library_bytes(media, mid)
        tile.thumbnail((cell - 16, cell - 16))
        im.alpha_composite(tile, (i * cell + (cell - tile.width) // 2, (H - tile.height) // 2))
        used.append({"mediaId": mid, "sha256": sha})
    d = ImageDraw.Draw(im)
    dashed_slot(d, ((n - 1) * cell + 14, H // 2 - cell // 2 + 14, n * cell - 14, H // 2 + cell // 2 - 14))
    return im, used


def collection(media, mid, n, cols, thresh=34):
    """Exactly n copies of one library sprite, in rows of `cols`, no overlap (counting must be unambiguous)."""
    im = canvas()
    tile, sha = library_bytes(media, mid)
    # Key out the tile's own paper colour (taken from its corner) so repeated tiles show no visible squares.
    # Drop the tile's thin paper border, then flood-fill the textured paper from the edges (interior highlights kept).
    tile = tile.crop((16, 16, tile.width - 16, tile.height - 16))
    probe = tile.convert("RGB")
    w, h, m = probe.width, probe.height, 14
    seeds = [(x, y) for x in range(m, w - m, 32) for y in (m, h - 1 - m)] + [(x, y) for y in range(m, h - m, 32) for x in (m, w - 1 - m)]
    seeds += [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    for xy in seeds:
        if probe.getpixel(xy) != (255, 0, 255):
            ImageDraw.floodfill(probe, xy, (255, 0, 255), thresh=thresh)
    tile.putdata([(r, g, b, 0) if q == (255, 0, 255) else (r, g, b, a) for (r, g, b, a), q in zip(tile.getdata(), probe.getdata())])
    rows = -(-n // cols)
    cell = min((S - 40) // cols, (S - 40) // rows)
    tile.thumbnail((cell - 14, cell - 14))
    x0, y0 = (S - cols * cell) // 2, (S - rows * cell) // 2
    for k in range(n):
        r, c = divmod(k, cols)
        in_row = min(cols, n - r * cols)
        dx = (cols - in_row) * cell // 2
        im.alpha_composite(tile, (x0 + dx + c * cell + (cell - tile.width) // 2, y0 + r * cell + (cell - tile.height) // 2))
    return im, [{"mediaId": mid, "sha256": sha, "copies": n}]


def number_strip(font_path, gap):
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    cell = 96
    top = (H - cell) // 2
    x0 = (W - 10 * cell) // 2
    font = ImageFont.truetype(font_path, 58)
    for k in range(10):
        box = (x0 + k * cell + 4, top, x0 + (k + 1) * cell - 4, top + cell)
        if k + 1 == gap:
            dashed_slot(d, box)
            continue
        d.rectangle(box, fill=(255, 252, 246, 255), outline=LINE, width=4)
        t = str(k + 1)
        b = d.textbbox((0, 0), t, font=font, stroke_width=2)
        d.text(((box[0] + box[2] - (b[2] - b[0])) / 2 - b[0], (box[1] + box[3] - (b[3] - b[1])) / 2 - b[1]), t, font=font, fill=INK, stroke_width=2, stroke_fill=INK)
    return im


def marks(colour=(52, 112, 186, 255)):
    im = canvas()
    d = ImageDraw.Draw(im)
    for i in range(3):
        y0 = 60 + i * 140
        d.rectangle([56, y0, 456, y0 + 110], fill=(255, 252, 246, 255), outline=LINE, width=4)
        cy = y0 + 55
        if i == 0:
            for x in range(86, 440, 34):
                d.line([(x, cy - 32), (x, cy + 32)], fill=colour, width=9)
        elif i == 1:
            for row in (-18, 18):
                pts = [(x, cy + row + 14 * math.sin((x - 80) / 22)) for x in range(80, 434, 3)]
                d.line(pts, fill=colour, width=8)
        else:
            for x in range(92, 440, 44):
                for dy in (-20, 20):
                    d.ellipse([x - 9, cy + dy - 9, x + 9, cy + dy + 9], fill=colour)
    return im


def build(media, font):
    out = {}
    sizes = {"BIG": 150, "SMALL": 70, None: 110}
    for c in ("CIRCLE", "SQUARE", "TRIANGLE"):
        pass
    specs = {
        "SHAPE-CIRCLE-RED-BIG": ("CIRCLE", "RED", "BIG", False), "SHAPE-CIRCLE-BLUE-SMALL": ("CIRCLE", "BLUE", "SMALL", False),
        "SHAPE-CIRCLE-YELLOW": ("CIRCLE", "YELLOW", None, False), "SHAPE-SQUARE-YELLOW-BIG": ("SQUARE", "YELLOW", "BIG", False),
        "SHAPE-SQUARE-RED-SMALL": ("SQUARE", "RED", "SMALL", False), "SHAPE-SQUARE-BLUE": ("SQUARE", "BLUE", None, False),
        "SHAPE-TRIANGLE-BLUE-BIG": ("TRIANGLE", "BLUE", "BIG", False), "SHAPE-TRIANGLE-YELLOW-SMALL": ("TRIANGLE", "YELLOW", "SMALL", False),
        "SHAPE-TRIANGLE-RED": ("TRIANGLE", "RED", None, False), "SHAPE-TRIANGLE-GREEN-TURNED": ("TRIANGLE", "GREEN", None, True),
        "SHAPE-SQUARE-GREEN-TURNED": ("SQUARE", "GREEN", None, True), "SHAPE-RECTANGLE-GREEN": ("RECTANGLE", "GREEN", None, False),
        "SHAPE-CIRCLE-BLUE": ("CIRCLE", "BLUE", None, False), "SHAPE-TRIANGLE-BLUE": ("TRIANGLE", "BLUE", None, False),
        "SHAPE-TRIANGLE-GREEN": ("TRIANGLE", "GREEN", None, False),
    }
    for mid, (k, c, sz, turned) in specs.items():
        im = canvas()
        shape(ImageDraw.Draw(im), k, S // 2, S // 2 + (12 if k == "TRIANGLE" and not turned else 0), sizes[sz], COL[c], turned)
        out[mid] = (im, [])
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([136, 230, 376, 450], fill=COL["YELLOW"], outline=LINE, width=6)
    poly(d, [(256, 70), (400, 226), (112, 226)], COL["RED"])
    out["HOUSE-SHAPES"] = (im, [])
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([136, 230, 376, 450], fill=COL["YELLOW"], outline=LINE, width=6)
    for a, b in (((256, 70), (400, 226)), ((400, 226), (112, 226)), ((112, 226), (256, 70))):
        n = 9
        for k in range(0, n, 2):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            q = (a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n)
            d.line([p, q], fill=LINE, width=5)
    out["HOUSE-NO-ROOF"] = (im, [])
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([136, 230, 376, 450], fill=COL["YELLOW"], outline=LINE, width=6)
    d.ellipse([186, 86, 326, 226], fill=COL["RED"], outline=LINE, width=6)
    out["HOUSE-ROOF-CIRCLE"] = (im, [])
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([136, 230, 376, 450], fill=COL["YELLOW"], outline=LINE, width=6)
    d.rectangle([191, 100, 321, 226], fill=COL["RED"], outline=LINE, width=6)
    out["HOUSE-ROOF-SQUARE"] = (im, [])
    out["MARKS-SAMPLES"] = (marks(), [])
    for n in (2, 3, 4, 5):
        im = canvas()
        tower(ImageDraw.Draw(im), S // 2, 470, n, size=80)
        out["TOWER-%d" % n] = (im, [])
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    for i, n in enumerate((1, 2, 3)):
        tower(d, 128 + i * 256, 410, n, size=78)
    dashed_slot(d, (3 * 256 + 50, 100, 4 * 256 - 50, 410))
    out["PATTERN-TOWERS-GROWING"] = (im, [])
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    for i, k in enumerate(("CIRCLE", "SQUARE", "TRIANGLE", "CIRCLE", "SQUARE")):
        shape(d, k, 85 + i * 171, H // 2 + (8 if k == "TRIANGLE" else 0), 58, COL["BLUE"])
    dashed_slot(d, (5 * 171 + 20, H // 2 - 75, 6 * 171 - 20, H // 2 + 75))
    out["PATTERN-SHAPES-ABC"] = (im, [])
    R, B = "MED2-P04-ART-B4-PS-BALL-RED", "MED2-P04-ART-B4-PS-BALL-BLUE"
    out["PATTERN-BALLS-RED-BLUE"] = strip(media, [R, B, R, B])
    BA, MA = "MED2-PILOT-ART-BANANA", "MED2-PILOT-ART-MANGO"
    out["PATTERN-FRUITS-ABB"] = strip(media, [BA, MA, MA, BA, MA, MA])
    ST, RO = "MED2-P04-ART-B4-PS-HAT-STAR", "MED2-P04-ART-B4-PS-HAT-ROUND"
    out["PATTERN-HATS-AB"] = strip(media, [ST, RO, ST, RO])
    for L in "AOMLSR":
        out["LETTER-%s-CAP" % L] = (text_card(font, L), [])
        out["LETTER-%s-LOW" % L] = (text_card(font, L.lower(), single_story_a=(L == "A")), [])
    for n in range(1, 11):
        out["NUMERAL-%d" % n] = (text_card(font, str(n)), [])
    out["NUMBER-STRIP-GAP-6"] = (number_strip(font, 6), [])
    out["COLLECTION-MANGO-6"] = collection(media, "MED2-PILOT-ART-MANGO", 6, 3, thresh=14)
    out["COLLECTION-SHELL-6"] = collection(media, "MED2-PILOT-ART-SHELL", 6, 3, thresh=14)
    out["COLLECTION-SEED-8"] = collection(media, "MED2-P04-ART-B2-GS-SEED", 8, 4)
    out["COLLECTION-FLOWER-9"] = collection(media, "MED2-PILOT-ART-FLOWER", 9, 3, thresh=14)
    out["COLLECTION-BEAD-10"] = collection(media, "MED2-P04-ART-B4-GS-BEAD", 10, 5)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", required=True)
    ap.add_argument("--font", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=False, exist_ok=False)
    font_sha = hashlib.sha256(Path(a.font).read_bytes()).hexdigest()
    records = []
    for name, (im, inputs) in sorted(build(a.media, a.font).items()):
        mid = "MED2-DEC-ART-" + name
        p = out / (mid + ".webp")
        im.convert("RGB").save(p, "WEBP", lossless=True, method=6)
        b = p.read_bytes()
        records.append({"mediaId": mid, "version": 1, "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b),
                        "widthPx": im.width, "heightPx": im.height, "renderer": "local Pillow %s" % PIL_VERSION,
                        "font": {"file": Path(a.font).name, "sha256": font_sha, "licence": "SIL OFL 1.1 (Geist)"} if name.startswith(("LETTER", "NUMERAL", "NUMBER-STRIP")) else None,
                        "libraryInputs": inputs})
    (out / "local-art.json").write_text(json.dumps(records, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("rendered %d cards into %s" % (len(records), out))


if __name__ == "__main__":
    main()
