#!/usr/bin/env python3
"""Render the October local cards (no AI) requested in content/v2/october/illustration-requests.json: animal rows,
Oka strips, numeral strips, exact-count collections, silhouettes, shape cards, letter cards, shape configurations and
courtyard-plan overlays. Adapted from docs/v2-december/tools/make-local-art.py (same palette, stroke, font, keying).
Deterministic given the same Pillow version, font and library bytes.

    python3 -B docs/v2-october/tools/make-local-art.py --font GEIST_TTF --out NEW_DIR [--plan PLAN_WEBP --landmarks JSON]

--font       Geist-Regular.ttf (SIL OFL 1.1, node_modules/next/dist/compiled/@vercel/og/).
--plan       the generated courtyard plan (MED2-OCT-ART-GS-COURTYARD-PLAN, WebP from import-generated-art.py) and
--landmarks  docs/v2-october/media/courtyard-landmarks.json (pixel centres measured on that plan). Without them the
             MAP-* overlays are listed as waiting, never faked.
Library bytes are found by sha256 (docs/v2-december/media/illustration-library.tsv) in the 05-B fixture media root,
content/v2/phase05b/generated or the December media root, and re-hashed. Writes NEW_DIR/<mediaId>.webp (lossless) and
NEW_DIR/local-art.json. Approves nothing.
"""
import argparse
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, __version__ as PIL_VERSION

sys.path.insert(0, str(Path(__file__).resolve().parent))
import art_grammar as G  # noqa: E402
import month_cfg  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
ROOTS = month_cfg.MEDIA_ROOTS  # read-only; bytes are re-hashed against the library index
CREAM = (252, 246, 239, 255)
PAPER = (255, 252, 246, 255)
INK = (31, 42, 68, 255)
LINE = (92, 64, 44, 255)
SLATE = (58, 66, 92, 255)
COL = {"RED": (214, 69, 56, 255), "BLUE": (52, 112, 186, 255), "YELLOW": (240, 190, 50, 255), "GREEN": (86, 154, 82, 255),
       "ORANGE": (236, 132, 52, 255), "PURPLE": (128, 82, 170, 255), "BROWN": (150, 98, 56, 255)}
S = 512
W, H = 1024, 440
SIZES = {"BIG": 150, "SMALL": 70, None: 110}


def canvas(w=S, h=S):
    return Image.new("RGBA", (w, h), CREAM)


def poly(d, pts, fill):
    d.polygon(pts, fill=fill, outline=LINE, width=6)


def dashed_path(d, pts, closed=True, step=16):
    seq = list(pts) + ([pts[0]] if closed else [])
    for a, b in zip(seq, seq[1:]):
        length = math.dist(a, b)
        n = max(1, int(length // step))
        for k in range(0, n, 2):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            q = (a[0] + (b[0] - a[0]) * min(k + 1, n) / n, a[1] + (b[1] - a[1]) * min(k + 1, n) / n)
            d.line([p, q], fill=LINE, width=5)


def dashed_box(d, box):
    x0, y0, x1, y1 = box
    dashed_path(d, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def dashed_circle(d, cx, cy, r):
    pts = [(cx + r * math.cos(2 * math.pi * k / 48), cy + r * math.sin(2 * math.pi * k / 48)) for k in range(48)]
    for k in range(0, 48, 2):
        d.line([pts[k], pts[(k + 1) % 48]], fill=LINE, width=5)


def shape_pts(kind, cx, cy, r, turn=None):
    if kind == "SQUARE":
        if turn == "TURNED":
            return [(cx + r * 1.25 * math.cos(k * math.pi / 2), cy + r * 1.25 * math.sin(k * math.pi / 2)) for k in range(4)]
        return [(cx - r, cy - r), (cx + r, cy - r), (cx + r, cy + r), (cx - r, cy + r)]
    if kind == "TRIANGLE":
        if turn == "SIDE":
            return [(cx + r * 1.05, cy), (cx - r * 0.85, cy - r * 1.1), (cx - r * 0.85, cy + r * 1.1)]
        s = -1 if turn == "TURNED" else 1
        return [(cx, cy - s * r * 1.05), (cx + r * 1.1, cy + s * r * 0.85), (cx - r * 1.1, cy + s * r * 0.85)]
    if kind == "RECTANGLE":
        if turn == "TURNED":
            return [(cx - r * 0.7, cy - r * 1.4), (cx + r * 0.7, cy - r * 1.4), (cx + r * 0.7, cy + r * 1.4), (cx - r * 0.7, cy + r * 1.4)]
        return [(cx - r * 1.4, cy - r * 0.7), (cx + r * 1.4, cy - r * 0.7), (cx + r * 1.4, cy + r * 0.7), (cx - r * 1.4, cy + r * 0.7)]
    raise ValueError(kind)


def shape(d, kind, cx, cy, r, fill, turn=None):
    if kind == "CIRCLE":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=LINE, width=6)
    else:
        poly(d, shape_pts(kind, cx, cy, r, turn), fill)


class Library:
    def __init__(self):
        self.sha = {}
        with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
            for row in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
                self.sha[(row["mediaId"], int(row["version"]))] = row["sha256"]
        self.cache = {}

    def image(self, mid, version):
        sha = self.sha.get((mid, version))
        if sha is None:
            raise SystemExit("not in library: %s@%s" % (mid, version))
        for r in ROOTS:
            p = r / (sha + ".webp")
            if p.is_file():
                if hashlib.sha256(p.read_bytes()).hexdigest() != sha:
                    raise SystemExit("digest mismatch for %s" % mid)
                return Image.open(p).convert("RGBA"), sha
        raise SystemExit("bytes not found for %s@%s" % (mid, version))

    def sprite(self, code, thresh=34):
        """A library sprite with its paper background keyed out (December's method), cropped to its content."""
        if code in self.cache:
            return self.cache[code]
        mid, version = G.SPRITES[code][0], G.SPRITES[code][1]
        tile, sha = self.image(mid, version)
        tile = tile.crop((16, 16, tile.width - 16, tile.height - 16))
        probe = tile.convert("RGB")
        w, h, m = probe.width, probe.height, 14
        seeds = [(x, y) for x in range(m, w - m, 32) for y in (m, h - 1 - m)] + [(x, y) for y in range(m, h - m, 32) for x in (m, w - 1 - m)]
        seeds += [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
        for xy in seeds:
            if probe.getpixel(xy) != (255, 0, 255):
                ImageDraw.floodfill(probe, xy, (255, 0, 255), thresh=thresh)
        tile.putdata([(r, g, b, 0) if q == (255, 0, 255) else (r, g, b, a) for (r, g, b, a), q in zip(tile.getdata(), probe.getdata())])
        bbox = tile.getbbox()
        tile = tile.crop(bbox) if bbox else tile
        self.cache[code] = (tile, {"mediaId": mid, "version": version, "sha256": sha})
        return self.cache[code]


THRESH = {"SHELL": 14, "MANGO": 14}  # MANGO: November only (October rendered no mango sprite)


def fit(tile, box_w, box_h):
    t = tile.copy()
    scale = min(box_w / t.width, box_h / t.height)
    return t.resize((max(1, round(t.width * scale)), max(1, round(t.height * scale))), Image.LANCZOS)


def paste_bottom(im, tile, cx, bottom):
    im.alpha_composite(tile, (int(cx - tile.width / 2), int(bottom - tile.height)))


def render_row(lib, animals):
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    n = len(animals) + 1
    cell = W // n
    ground = H - 70
    d.line([(20, ground + 6), (W - 20, ground + 6)], fill=LINE, width=4)
    inputs = []
    flag, meta = lib.sprite("PENNANT")
    paste_bottom(im, fit(flag, cell - 40, 150), cell // 2, ground)
    inputs.append(meta)
    for i, a in enumerate(animals):
        t, meta = lib.sprite(a, THRESH.get(a, 34))
        # Library sprites face right; mirrored so the queue faces the flag (the start: "le premier" is next to it).
        t = t.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        paste_bottom(im, fit(t, cell - 24, 170), (i + 1) * cell + cell // 2, ground)
        inputs.append(meta)
    return im, inputs


def render_strip(lib, n, k):
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    cell = min(130, (W - 60) // (n + 1))
    x0 = (W - (n + 1) * cell) // 2
    top, bottom = H // 2 - cell // 2 + 30, H // 2 + cell // 2 + 30
    flag, fm = lib.sprite("PENNANT")
    paste_bottom(im, fit(flag, cell - 30, 120), x0 + cell // 2, bottom)
    oka, om = lib.sprite("OKA")
    for b in range(1, n + 1):
        box = (x0 + b * cell + 4, top, x0 + (b + 1) * cell - 4, bottom)
        d.rounded_rectangle(box, radius=10, fill=PAPER, outline=LINE, width=5)
        if b == k:
            paste_bottom(im, fit(oka, cell - 20, cell + 60), (box[0] + box[2]) / 2, bottom - 8)
    return im, [fm, om]


def render_numstrip(lib, font_path, n, k, mode):
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    cell = min(96, (W - 40) // n)
    x0 = (W - n * cell) // 2
    top = H - cell - 70 if mode == "OKA" else (H - cell) // 2
    font = ImageFont.truetype(font_path, 58)
    inputs = []
    for b in range(1, n + 1):
        box = (x0 + (b - 1) * cell + 4, top, x0 + b * cell - 4, top + cell)
        if mode == "GAP" and b == k:
            dashed_box(d, box)
            continue
        d.rectangle(box, fill=PAPER, outline=LINE, width=4)
        t = str(b)
        bb = d.textbbox((0, 0), t, font=font, stroke_width=2)
        d.text(((box[0] + box[2] - (bb[2] - bb[0])) / 2 - bb[0], (box[1] + box[3] - (bb[3] - bb[1])) / 2 - bb[1]), t, font=font, fill=INK, stroke_width=2, stroke_fill=INK)
        if mode == "OKA" and b == k:
            oka, om = lib.sprite("OKA")
            paste_bottom(im, fit(oka, cell * 1.6, top - 40), (box[0] + box[2]) / 2, top - 6)
            inputs.append(om)
    return im, inputs


COLS = {1: 1, 2: 2, 3: 3, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 3, 10: 5}


def render_coll(lib, code, n):
    im = canvas()
    tile, meta = lib.sprite(code, THRESH.get(code, 34))
    cols = COLS[n]
    rows = -(-n // cols)
    # Same item size for every count of a size class (1–6 on a 3×2 grid, 7–10 on a 5×2 grid): the number of items is
    # the only thing that changes between cards, never their size.
    cell = (S - 40) // (3 if n <= 6 else 5)
    t = fit(tile, cell - 18, cell - 18)
    x0, y0 = (S - cols * cell) // 2, (S - rows * cell) // 2
    for i in range(n):
        r, c = divmod(i, cols)
        in_row = min(cols, n - r * cols)
        dx = (cols - in_row) * cell // 2
        im.alpha_composite(t, (x0 + dx + c * cell + (cell - t.width) // 2, y0 + r * cell + (cell - t.height) // 2))
    return im, [dict(meta, copies=n)]


def silhouette_mask(tile, colour_assist=False):
    """Solid object mask from the library drawing's dark outline: dark pixels (the brown/ink contour) are dilated, the
    background is flood-filled from the borders, and everything not reached is the object. Enclosed regions that
    have the paper colour (e.g. the hole of a cup handle) are reopened when large enough. Pure Pillow + BFS."""
    from collections import deque
    from PIL import ImageFilter
    w, h = tile.size
    rgb = tile.convert("RGB")
    alpha = tile.getchannel("A")
    lum = rgb.convert("L")
    px, al, lu = rgb.load(), alpha.load(), lum.load()
    paper = px[2, 2] if al[2, 2] >= 128 else (252, 246, 239)
    dark = Image.new("L", (w, h), 0)
    dk = dark.load()
    for y in range(h):
        for x in range(w):
            c = px[x, y]
            if al[x, y] >= 128 and (lu[x, y] < 120 or (colour_assist and sum(abs(c[i] - paper[i]) for i in range(3)) > 75)):
                dk[x, y] = 255
    dark = dark.filter(ImageFilter.MaxFilter(7 if colour_assist else 5))
    dk = dark.load()
    outside = [[False] * w for _ in range(h)]
    q = deque((x, y) for x in range(w) for y in (0, h - 1))
    q.extend((x, y) for y in range(h) for x in (0, w - 1))
    while q:
        x, y = q.popleft()
        if not (0 <= x < w and 0 <= y < h) or outside[y][x] or dk[x, y]:
            continue
        outside[y][x] = True
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    near = lambda c: sum(abs(c[i] - paper[i]) for i in range(3)) < 24  # noqa: E731
    seen = [[False] * w for _ in range(h)]
    for y0 in range(h):
        for x0 in range(w):
            if outside[y0][x0] or seen[y0][x0] or dk[x0, y0] or not near(px[x0, y0]):
                continue
            comp, q = [], deque([(x0, y0)])
            while q:
                x, y = q.popleft()
                if not (0 <= x < w and 0 <= y < h) or seen[y][x] or outside[y][x] or dk[x, y] or not near(px[x, y]):
                    continue
                seen[y][x] = True
                comp.append((x, y))
                q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
            if len(comp) > 0.004 * w * h:
                for x, y in comp:
                    outside[y][x] = True
    mask = Image.new("L", (w, h), 0)
    mk = mask.load()
    for y in range(h):
        for x in range(w):
            if not outside[y][x]:
                mk[x, y] = 255
    if colour_assist:
        mask = mask.filter(ImageFilter.MinFilter(5))
    return mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))


# Library drawings whose contour is not closed or too light: the mask also takes strongly coloured pixels.
COLOUR_ASSIST = {"BANANA", "BROOM", "BUCKET", "DOG", "DOLL", "GOAT", "HAMMER", "PINEAPPLE", "POT", "SHOVEL", "UMBRELLA", "WATERING-CAN"}


def render_sil(lib, code, small):
    """Silhouette from the ORIGINAL library drawing (not the keyed sprite), cropped to the object and centred."""
    im = canvas()
    mid, version = G.SPRITES[code][0], G.SPRITES[code][1]
    src, sha = lib.image(mid, version)
    src = src.crop((16, 16, src.width - 16, src.height - 16))
    src.thumbnail((420, 420))
    mask = silhouette_mask(src, colour_assist=code in COLOUR_ASSIST)
    bbox = mask.getbbox()
    mask = mask.crop(bbox)
    side = 380 * (0.55 if small else 1)
    scale = min(side / mask.width, side / mask.height)
    mask = mask.resize((max(1, round(mask.width * scale)), max(1, round(mask.height * scale))), Image.LANCZOS)
    sil = Image.new("RGBA", mask.size, SLATE)
    sil.putalpha(mask)
    im.alpha_composite(sil, ((S - mask.width) // 2, (S - mask.height) // 2))
    return im, [{"mediaId": mid, "version": version, "sha256": sha}]


def render_shape(p):
    im = canvas()
    off = 12 if p["shape"] == "TRIANGLE" and p["turn"] is None else (-12 if p["shape"] == "TRIANGLE" and p["turn"] == "TURNED" else 0)
    shape(ImageDraw.Draw(im), p["shape"], S // 2, S // 2 + off, SIZES[p["size"]], COL[p["colour"]], p["turn"])
    return im, []


def render_letter(font_path, ch):
    im = canvas()
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(font_path, 330)
    box = d.textbbox((0, 0), ch, font=font, stroke_width=10)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((S - w) / 2 - box[0], (S - h) / 2 - box[1]), ch, font=font, fill=INK, stroke_width=10, stroke_fill=INK)
    return im, []


def render_config(name, missing, wrong=None):
    im = canvas()
    d = ImageDraw.Draw(im)

    def part(key, draw, dashed):
        (dashed if missing == key else draw)()

    if name == "TREE":
        part("TRUNK", lambda: d.rectangle([221, 300, 291, 460], fill=COL["BROWN"], outline=LINE, width=6), lambda: dashed_box(d, (221, 300, 291, 460)))
        part("TOP", lambda: d.ellipse([136, 70, 376, 310], fill=COL["GREEN"], outline=LINE, width=6), lambda: dashed_circle(d, 256, 190, 120))
    elif name == "CART":
        part("BODY", lambda: d.rectangle([96, 170, 416, 330], fill=COL["BLUE"], outline=LINE, width=6), lambda: dashed_box(d, (96, 170, 416, 330)))
        d.ellipse([126, 300, 226, 400], fill=COL["YELLOW"], outline=LINE, width=6)
        part("WHEEL", lambda: d.ellipse([286, 300, 386, 400], fill=COL["YELLOW"], outline=LINE, width=6), lambda: dashed_circle(d, 336, 350, 50))
    elif name == "BOAT":
        for y in (430, 462):
            d.line([(x, y + 8 * math.sin(x / 18)) for x in range(40, 474, 3)], fill=COL["BLUE"], width=5)
        sail = [(256, 80), (370, 312), (142, 312)]
        part("SAIL", lambda: poly(d, sail, COL["RED"]), lambda: dashed_path(d, sail))
        part("HULL", lambda: d.rectangle([106, 318, 406, 400], fill=COL["BLUE"], outline=LINE, width=6), lambda: dashed_box(d, (106, 318, 406, 400)))
    elif name == "ROCKET":
        nose = [(256, 60), (311, 165), (201, 165)]
        fl, fr = [(201, 320), (201, 420), (141, 420)], [(311, 320), (311, 420), (371, 420)]
        d.rectangle([201, 165, 311, 420], fill=COL["YELLOW"], outline=LINE, width=6)
        nc, fc = COL["BLUE" if wrong == "NOSE" else "RED"], COL["RED" if wrong == "FINS" else "BLUE"]
        part("NOSE", lambda: poly(d, nose, nc), lambda: dashed_path(d, nose))
        part("FINS", lambda: (poly(d, fl, fc), poly(d, fr, fc)), lambda: (dashed_path(d, fl), dashed_path(d, fr)))
    elif name == "SNAIL":
        d.rectangle([76, 370, 436, 430], fill=COL["GREEN"], outline=LINE, width=6)
        part("SHELL", lambda: d.ellipse([196, 170, 396, 370], fill=COL["ORANGE"], outline=LINE, width=6), lambda: dashed_circle(d, 296, 270, 100))
    else:
        raise ValueError(name)
    return im, []


def render_pat(lib, letters, tokens):
    """November: a pattern strip, every place the same size; X is an empty dashed place."""
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    n = len(letters)
    cell = min(150, (W - 40) // n)
    x0 = (W - n * cell) // 2
    ground = H // 2 + cell // 2
    inputs, seen = [], set()
    for i, L in enumerate(letters):
        box = (x0 + i * cell + 8, ground - cell + 16, x0 + (i + 1) * cell - 8, ground)
        if L == "X":
            dashed_box(d, box)
            continue
        code = tokens["ABC".index(L)]
        t, meta = lib.sprite(code, THRESH.get(code, 34))
        tt = fit(t, cell - 30, cell - 30)
        im.alpha_composite(tt, (int((box[0] + box[2] - tt.width) / 2), int((box[1] + box[3] - tt.height) / 2)))
        if code not in seen:
            inputs.append(meta)
            seen.add(code)
    return im, inputs


DICE = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
        5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)], 6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)]}


def render_dots(n):
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([56, 106, 456, 406] if n > 6 else [86, 86, 426, 426], radius=36, fill=PAPER, outline=LINE, width=6)
    r = 26
    if n <= 6:
        pts = [(256 + 100 * x, 256 + 100 * y) for x, y in DICE[n]]
    else:
        top = 5
        pts = [(256 + 76 * (i - 2), 196) for i in range(top)] + [(256 + 76 * (i - 2), 316) for i in range(n - top)]
    for x, y in pts:
        d.ellipse([x - r, y - r, x + r, y + r], fill=INK)
    return im, []


def render_split(lib, code, a, b):
    im = canvas()
    d = ImageDraw.Draw(im)
    tile, meta = lib.sprite(code, THRESH.get(code, 34))
    cell = 92
    t = fit(tile, cell - 14, cell - 14)
    for k in range(40, S - 40, 22):
        d.line([(S // 2, k), (S // 2, k + 11)], fill=LINE, width=5)
    for side, n in ((0, a), (1, b)):
        cols = 1 if n == 1 else 2
        rows = -(-n // cols)
        cx = S // 4 + side * S // 2
        y0 = (S - rows * cell) // 2
        for i in range(n):
            r_, c = divmod(i, cols)
            in_row = min(cols, n - r_ * cols)
            x = cx - in_row * cell // 2 + c * cell
            im.alpha_composite(t, (x + (cell - t.width) // 2, y0 + r_ * cell + (cell - t.height) // 2))
    return im, [dict(meta, copies=a + b)]


# Support geometry (fractions of the support picture): where an item rests ON it.
ON_SINK = {"BANANA": 0.16}
ON_TOP = {"CHAIR": 0.50, "TABLE": 0.20, "BASKET": 0.10, "BUCKET": 0.08, "BOWL": 0.15, "BOOK": 0.10}


UNDER_CUT = {"CHAIR": 0.55, "TABLE": 0.25}


JAN_CLEAN = {"CHICK"}  # January ids only (AI review round 2, J2-17): earlier months' cards are left unchanged


def clean_sprite(lib, code):
    """The sprite keyed with a tighter threshold (no hole in a pale head) and without its pale ground shadow."""
    key = "clean:" + code
    if key not in lib.cache:
        saved = lib.cache.pop(code, None)
        tile, _ = lib.sprite(code, 10)
        tile = tile.copy()
        lib.cache.pop(code, None)
        if saved is not None:
            lib.cache[code] = saved
        px = tile.load()
        for y in range(int(tile.height * 0.80), tile.height):
            for x in range(tile.width):
                r, g, b, a = px[x, y]
                if a and min(r, g, b) > 170 and max(r, g, b) - min(r, g, b) < 60:
                    px[x, y] = (r, g, b, 0)
        bbox = tile.getbbox()
        lib.cache[key] = tile.crop(bbox) if bbox else tile
    return lib.cache[key]


def render_pos(lib, item, rel, sup, clear_gap=False):
    """November: one sprite on / under / next to / in a support sprite; same sizes across the whole series.

    clear_gap (January ids only, so earlier months render unchanged): a NEXT item stands clear of a table's leg and
    top, so it cannot read as « sous » (January AI review round 1, J1-32)."""
    im = canvas()
    d = ImageDraw.Draw(im)
    ground = 450
    d.line([(30, ground + 4), (S - 30, ground + 4)], fill=LINE, width=4)
    big = {"CHAIR": 300, "TABLE": 280}.get(sup, 200)
    st, sm = lib.sprite(sup, THRESH.get(sup, 34))
    it, imeta = lib.sprite(item, THRESH.get(item, 34))
    if clear_gap and item in JAN_CLEAN:
        it = clean_sprite(lib, item)
    stile = fit(st, 360 if sup == "TABLE" else 300, big)
    itile = fit(it, 100, 100)  # one item scale for every relation (AI review round 1, m15)
    if rel == "NEXT":
        paste_bottom(im, stile, 190, ground)
        paste_bottom(im, itile, 440 if (clear_gap and sup == "TABLE") else 410, ground)
    elif rel == "UNDER":
        # the item stands between the legs; the support's lower part (below the seat or top) is drawn again in front,
        # so the item reads as under it, not in front of it
        paste_bottom(im, stile, S // 2, ground)
        paste_bottom(im, fit(it, 90, 90), S // 2, ground)
        top = ground - stile.height
        cut = int(stile.height * UNDER_CUT.get(sup, 0.55))
        front = stile.crop((0, cut, stile.width, stile.height))
        legs = Image.new("RGBA", front.size, (0, 0, 0, 0))
        # keep only the outer quarters (the legs), so the item stays visible between them
        q = front.width // 4
        legs.alpha_composite(front.crop((0, 0, q, front.height)), (0, 0))
        legs.alpha_composite(front.crop((front.width - q, 0, front.width, front.height)), (front.width - q, 0))
        im.alpha_composite(legs, (int(S // 2 - stile.width / 2), int(top + cut)))
    elif rel == "ON":
        paste_bottom(im, stile, S // 2, ground)
        top = ground - stile.height + stile.height * ON_TOP.get(sup, 0.1)
        # some sprites carry their own ground shadow below the object (the banana): sink them so the object itself
        # touches the surface (AI review round 2, m17)
        paste_bottom(im, itile, S // 2, top + 6 + itile.height * ON_SINK.get(item, 0))
    else:  # IN: the item sinks into the container; the container's lower part is drawn again in front of it
        paste_bottom(im, stile, S // 2, ground)
        top = ground - stile.height
        paste_bottom(im, itile, S // 2, top + itile.height * 0.75)
        front = stile.crop((0, int(stile.height * 0.30), stile.width, stile.height))
        im.alpha_composite(front, (int(S // 2 - stile.width / 2), int(top + stile.height * 0.30)))
    return im, [imeta, sm]


def render_seq(lib, scenes):
    n = len(scenes)
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    gap = 16
    pw = (W - gap * (n + 1)) // n
    ph = min(pw, H - 40)
    y0 = (H - ph) // 2
    inputs = []
    for i, code in enumerate(scenes):
        mid, ver, _ = G.SCENES[code]
        src, sha = lib.image(mid, ver)
        src = src.crop((16, 16, src.width - 16, src.height - 16))
        t = fit(src, pw - 12, ph - 12)
        x0 = gap + i * (pw + gap)
        d.rounded_rectangle([x0, y0, x0 + pw, y0 + ph], radius=12, fill=PAPER, outline=LINE, width=5)
        im.alpha_composite(t, (x0 + (pw - t.width) // 2, y0 + (ph - t.height) // 2))
        inputs.append({"mediaId": mid, "version": ver, "sha256": sha})
    return im, inputs


def render_ribbons(ribbons):
    """January: ribbons on 10-case tracks from one shared start line (same case size and thickness on every card)."""
    im = canvas(W, H)
    d = ImageDraw.Draw(im)
    case, x0 = 84, 92
    n = len(ribbons)
    band = 56
    gap = (H - n * band) // (n + 1)
    d.line([(x0, 24), (x0, H - 24)], fill=LINE, width=8)
    for i, (c, length, start) in enumerate(ribbons):
        y = gap + i * (band + gap)
        for k in range(10):
            d.rectangle([x0 + k * case, y - 6, x0 + (k + 1) * case, y + band + 6], outline=(214, 200, 184, 255), width=2)
        a, b = x0 + start * case + 4, x0 + (start + length) * case - 4
        d.rounded_rectangle([a, y, b, y + band], radius=band // 2, fill=COL[c], outline=LINE, width=5)
    return im, []


def render_map(plan, marks, p):
    im = plan.copy().convert("RGBA")
    d = ImageDraw.Draw(im)
    sx, sy = im.width / marks["width"], im.height / marks["height"]
    at = lambda k: (marks["landmarks"][k][0] * sx, marks["landmarks"][k][1] * sy)  # noqa: E731
    red = (204, 40, 40, 255)
    if p["kind"] == "mapmark":
        cx, cy, r = marks["rings"][p["at"]]
        x, y, r = cx * sx, cy * sy, r * sx
        d.ellipse([x - r, y - r, x + r, y + r], outline=red, width=8)
    else:
        route = marks.get("routes", {}).get("%s-%s" % (p["src"], p["dst"]))
        pts = [at(p["src"])] + [(x * sx, y * sy) for x, y in (route or [])] + [at(p["dst"])]
        for a, b in zip(pts, pts[1:]):
            n = max(1, int(math.dist(a, b) // 26))
            for k in range(n + 1):
                x, y = a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n
                d.ellipse([x - 8, y - 8, x + 8, y + 8], fill=red)
        for k in (p["src"], p["dst"]):
            x, y = at(k)
            d.ellipse([x - 16, y - 16, x + 16, y + 16], fill=red, outline=(255, 255, 255, 255), width=4)
    return im, []


def main():
    M, argv = month_cfg.pop_month(sys.argv[1:])
    ap = argparse.ArgumentParser()
    ap.add_argument("--font", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--plan")
    ap.add_argument("--landmarks")
    ap.add_argument("--ids", nargs="*", help="preview only: render these ids instead of the manifest requests")
    a = ap.parse_args(argv)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=False)
    font_sha = hashlib.sha256(Path(a.font).read_bytes()).hexdigest()
    lib = Library()
    plan = Image.open(a.plan) if a.plan else None
    marks = json.loads(Path(a.landmarks).read_text(encoding="utf-8")) if a.landmarks else None
    if not a.ids:
        manifest = json.loads((ROOT / M["content"] / "illustration-requests.json").read_text(encoding="utf-8"))
    else:
        manifest = {"requests": [dict(zip(("altFr", "brief", "aspect", "production"), G.describe(i)), mediaId=i, status="preview") for i in a.ids]}
    records, waiting = [], []
    for r in manifest["requests"]:
        if r["production"] == "ai_generation" or r["status"] == "rejected":
            continue
        p = G.parse(r["mediaId"])
        if p is None:
            raise SystemExit("local request outside the grammar: %s" % r["mediaId"])
        k = p["kind"]
        if k == "row":
            im, inputs = render_row(lib, p["animals"])
        elif k == "strip":
            im, inputs = render_strip(lib, p["n"], p["k"])
        elif k == "numstrip":
            im, inputs = render_numstrip(lib, a.font, p["n"], p["k"], p["mode"])
        elif k == "coll":
            im, inputs = render_coll(lib, p["sprite"], p["n"])
        elif k == "sil":
            im, inputs = render_sil(lib, p["obj"], p["small"])
        elif k == "shape":
            im, inputs = render_shape(p)
        elif k == "letter":
            im, inputs = render_letter(a.font, p["letter"] if p["case"] == "CAP" else p["letter"].lower())
        elif k == "config":
            im, inputs = render_config(p["name"], p["missing"], p.get("wrong"))
        elif k == "pat":
            im, inputs = render_pat(lib, p["letters"], p["tokens"])
        elif k == "dots":
            im, inputs = render_dots(p["n"])
        elif k == "split":
            im, inputs = render_split(lib, p["sprite"], p["a"], p["b"])
        elif k == "pos":
            im, inputs = render_pos(lib, p["item"], p["rel"], p["support"], clear_gap=r["mediaId"].startswith("MED2-JAN-"))
        elif k == "seq":
            im, inputs = render_seq(lib, p["scenes"])
        elif k in ("ribbon", "ribbons"):
            im, inputs = render_ribbons(p["ribbons"])
        elif k in ("mapmark", "maproute"):
            if plan is None or marks is None:
                waiting.append(r["mediaId"])
                continue
            im, inputs = render_map(plan, marks, p)
            inputs = [{"mediaId": G.PLAN_ID, "version": 1, "sha256": hashlib.sha256(Path(a.plan).read_bytes()).hexdigest()}]
        else:
            raise AssertionError(k)
        dst = out / (r["mediaId"] + ".webp")
        im.convert("RGB").save(dst, "WEBP", lossless=True, method=6)
        b = dst.read_bytes()
        records.append({"mediaId": r["mediaId"], "version": 1, "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b),
                        "widthPx": im.width, "heightPx": im.height, "altFr": r["altFr"], "production": r["production"],
                        "status": "generated_candidate", "renderer": "local Pillow %s (docs/v2-october/tools/make-local-art.py)" % PIL_VERSION,
                        "font": {"file": Path(a.font).name, "sha256": font_sha, "licence": "SIL OFL 1.1 (Geist)"} if k in ("letter", "numstrip") else None,
                        "libraryInputs": inputs})
    (out / "local-art.json").write_text(json.dumps({"records": records, "waiting": waiting}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("rendered %d cards into %s; waiting for the plan: %d %s" % (len(records), out, len(waiting), waiting))


if __name__ == "__main__":
    main()
