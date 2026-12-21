#!/usr/bin/env python3
"""Layered drawn character rigs for JARVIS / Midnight Horror Studios.

Indian Shinkai Horror Style: palette Midnight Blue #0A0A1F, Diya Orange
#FF6B00, Blood Red #8B0000, fog grey, moonlight silver. Original art only.

Design rules that separate this from the rejected childish prototype:
adult proportions (small almond eyes, long face, defined jaw/cheekbones),
2-3 tone cel shading + moonlight rim light, tapered line work, hair strands,
clothing folds, and separately composited layers
(back-hair -> body -> arms -> neck -> head -> props) so head tilt/turn,
blink, expression and parametric mouth all move independently.
Characters render on a transparent 1200x1500 canvas; render at 2x and
downscale in the scene compositor for anti-aliased lines.
"""
import math
from dataclasses import dataclass, field
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CW, CH = 1200, 1500
INK = (26, 18, 22, 255)

@dataclass
class Mouth:
    openness: float = 0.0   # 0 closed .. 1 wide open (jaw drop)
    width: float = 0.55     # 0 narrow/round .. 1 wide (E/I)
    roundness: float = 0.0  # O/U lip rounding
    teeth: float = 0.0      # upper teeth visibility (S/T/D-ish)
    corner: float = 0.0     # -1 downturned .. 1 smile

@dataclass
class Pose:
    mouth: Mouth = field(default_factory=Mouth)
    blink: float = 0.0          # 0 open .. 1 shut
    expression: str = "neutral" # neutral|fear|warn|shock|grim
    head_tilt: float = 0.0      # degrees
    head_turn: float = 0.0      # -1 left .. 1 right (feature shift)
    look_x: float = 0.0
    look_y: float = 0.0
    arm_raise: float = 0.0      # 0 down .. 1 raised palm / torch up
    bob: float = 0.0            # px, breathing / speaking body motion
    sway: float = 0.0           # ghost hair / body sway px
    phase: float = 0.0          # seconds, for strand motion
    torch: bool = True

# ---------------------------------------------------------------- helpers
def smooth(pts, closed=True, n=8):
    """Catmull-Rom smoothing of a point list."""
    p = [tuple(map(float, q)) for q in pts]
    if closed:
        ext = [p[-1]] + p + [p[0], p[1]]
    else:
        ext = [p[0]] + p + [p[-1]]
    out = []
    for i in range(len(ext) - 3):
        p0, p1, p2, p3 = ext[i:i + 4]
        for j in range(n):
            t = j / n; t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t +
                             (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
                             (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)
                             for k in (0, 1)))
    if closed:
        out.append(out[0])
    else:
        out.append(p[-1])
    return out

def poly(d, pts, fill, outline=None, width=3, sm=True):
    q = smooth(pts) if sm else pts
    d.polygon(q, fill=fill)
    if outline:
        d.line(q + [q[0]], fill=outline, width=width, joint="curve")

def line(d, pts, fill, width=4, sm=True):
    q = smooth(pts, closed=False) if sm and len(pts) > 2 else pts
    d.line(q, fill=fill, width=width, joint="curve")
    r = width / 2
    for x, y in (q[0], q[-1]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

def tapered(d, pts, w0, w1, fill):
    """Tapered stroke (brows, lashes, hair strands, fingers)."""
    q = smooth(pts, closed=False, n=10)
    left, right = [], []
    for i, (x, y) in enumerate(q):
        t = i / max(1, len(q) - 1)
        w = (w0 + (w1 - w0) * t) / 2
        j = min(i + 1, len(q) - 1); k = max(i - 1, 0)
        dx, dy = q[j][0] - q[k][0], q[j][1] - q[k][1]
        L = math.hypot(dx, dy) or 1
        left.append((x - dy / L * w, y + dx / L * w))
        right.append((x + dy / L * w, y - dx / L * w))
    d.polygon(left + right[::-1], fill=fill)

def shade(img, pts, color, alpha=70, blur=6):
    """Soft cel-shadow / highlight patch clipped to a smooth polygon (bbox-cropped)."""
    q = smooth(pts)
    pad = blur * 3 + 4
    x0 = max(0, int(min(x for x, _ in q)) - pad); x1 = min(img.width, int(max(x for x, _ in q)) + pad)
    y0 = max(0, int(min(y for _, y in q)) - pad); y1 = min(img.height, int(max(y for _, y in q)) + pad)
    if x1 <= x0 or y1 <= y0:
        return
    m = Image.new("L", (x1 - x0, y1 - y0), 0)
    ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in q], fill=alpha)
    if blur:
        m = m.filter(ImageFilter.GaussianBlur(blur))
    img.paste(Image.new("RGBA", m.size, color + (255,)), (x0, y0), m)

def layer():
    return Image.new("RGBA", (CW, CH), (0, 0, 0, 0))

EXPR = {  # brow_raise, brow_angle(inner down +), lid, pupil, corner
    "neutral": (0.0, 0.0, 0.12, 1.0, 0.0),
    "fear":    (16.0, -14.0, 0.0, 0.62, -0.55),
    "warn":    (-6.0, 13.0, 0.30, 1.05, -0.3),
    "shock":   (24.0, -18.0, 0.0, 0.5, -0.8),
    "grim":    (-2.0, 8.0, 0.38, 1.0, -0.45),
}

# ---------------------------------------------------------------- face parts
def draw_eye(d, cx, cy, w, iris_rgb, pose, side, female=True):
    """Almond adult eye. side=-1 left, +1 right."""
    br, ba, lid0, pupil_k, _ = EXPR[pose.expression]
    h = w * 0.34 * (1.25 if pose.expression in ("fear", "shock") else 1.0)
    lid = max(lid0, pose.blink)
    # sclera almond
    top = [(cx - w, cy), (cx - w * .45, cy - h), (cx + w * .4, cy - h * .92), (cx + w, cy - h * .12)]
    bot = [(cx + w, cy - h * .12), (cx + w * .4, cy + h * .72), (cx - w * .45, cy + h * .78), (cx - w, cy)]
    poly(d, top + bot, (246, 244, 240, 255))
    # iris clipped to almond (bbox-cropped for speed)
    bx0, by0 = int(cx - w - 6), int(cy - h - 8)
    bw, bh = int(2 * w + 12), int(2 * h + 20)
    mask = Image.new("L", (bw, bh), 0)
    ImageDraw.Draw(mask).polygon([(x - bx0, y - by0) for x, y in smooth(top + bot)], fill=255)
    eye = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); ed = ImageDraw.Draw(eye)
    cx, cy = cx - bx0, cy - by0
    top = [(x - bx0, y - by0) for x, y in top]
    ix, iy = cx + pose.look_x * 12 + pose.head_turn * 8, cy + pose.look_y * 7 - h * .08
    ir = h * 1.02
    ed.ellipse([ix - ir, iy - ir, ix + ir, iy + ir], fill=iris_rgb + (255,))
    ed.ellipse([ix - ir, iy - ir, ix + ir, iy + ir], outline=(30, 16, 10, 255), width=3)
    pr = ir * 0.46 * pupil_k
    ed.ellipse([ix - pr, iy - pr, ix + pr, iy + pr], fill=(8, 6, 8, 255))
    ed.ellipse([ix - ir * .55, iy - ir * .72, ix - ir * .12, iy - ir * .3], fill=(255, 255, 255, 235))
    ed.ellipse([ix + ir * .18, iy + ir * .28, ix + ir * .42, iy + ir * .52], fill=(255, 240, 220, 160))
    # upper-lid shadow inside eye
    ed.polygon(smooth([(cx - w, cy), (cx - w * .45, cy - h), (cx + w * .4, cy - h * .92),
                       (cx + w, cy - h * .12), (cx + w * .4, cy - h * .45), (cx - w * .45, cy - h * .5)]),
               fill=(70, 45, 40, 90))
    return eye, mask, (top, h, lid, br, ba, bx0, by0)

def finish_eye(img, d, cx, cy, w, skin, pose, side, female=True):
    eye, mask, (top, h, lid, br, ba, bx0, by0) = draw_eye(d, cx, cy, w, (74, 42, 24), pose, side, female)
    img.paste(eye, (bx0, by0), mask)
    d = ImageDraw.Draw(img)
    # eyelid closure / expression lid: skin band descending from top
    if lid > 0.03:
        drop = lid * h * 1.9
        poly(d, [(cx - w - 4, cy - h - 16), (cx + w + 4, cy - h - 16),
                 (cx + w, cy - h * .12 + drop), (cx + w * .4, cy - h * .92 + drop),
                 (cx - w * .45, cy - h + drop), (cx - w, cy + drop)], skin)
        line(d, [(cx - w, cy + drop), (cx - w * .45, cy - h + drop),
                 (cx + w * .4, cy - h * .92 + drop), (cx + w, cy - h * .12 + drop)],
             (60, 35, 30, 255), width=6 if female else 5)
    else:
        # thick tapered upper lash line, flick at outer corner
        lw = 11 if female else 8
        tapered(d, [(cx - w * .98, cy + 2), (cx - w * .45, cy - h - 3),
                    (cx + w * .4, cy - h * .95), (cx + w * (1.12 if female else 1.0), cy - h * .3)],
                lw * .45, lw, INK)
        line(d, [(cx - w * .8, cy + h * .55), (cx, cy + h * .82), (cx + w * .75, cy + h * .42)],
             (120, 80, 70, 160), width=3)
        if female:  # lower lashes
            for t in (-.55, -.15, .3, .65):
                x = cx + w * t
                tapered(d, [(x, cy + h * .72), (x + 3, cy + h * 1.02)], 4, 1, (40, 25, 25, 200))
    # brow: tapered, inner end moves with expression
    by = cy - h - 34 - br
    inner_x, outer_x = cx - side * w * .92, cx + side * w * 1.02
    inner_y, outer_y = by + ba, by + 10 - br * .25
    tapered(d, [(inner_x, inner_y), (cx - side * w * .2, by - 9), (outer_x, outer_y)],
            13 if female else 17, 3, (32, 22, 20, 255))
    return d

def draw_mouth(img, cx, cy, base_w, m: Mouth, lip=(156, 66, 70), skin_dark=(120, 70, 55)):
    d = ImageDraw.Draw(img)
    w = base_w * (0.45 + 0.75 * m.width) * (1 - 0.35 * m.roundness)
    open_h = 4 + m.openness * base_w * 0.95
    corner_y = -m.corner * 10
    lx, rx = cx - w, cx + w
    if m.openness < 0.06:  # closed lips, natural bow
        poly(d, [(lx, cy + corner_y), (cx - w * .35, cy - 11), (cx, cy - 5),
                 (cx + w * .35, cy - 11), (rx, cy + corner_y),
                 (cx + w * .4, cy + 13), (cx, cy + 17), (cx - w * .4, cy + 13)],
             lip + (255,), outline=(105, 42, 48, 255), width=3)
        line(d, [(lx, cy + corner_y), (cx - w * .3, cy + 1), (cx + w * .3, cy + 1), (rx, cy + corner_y)],
             (80, 30, 36, 255), width=4)
        line(d, [(cx - w * .35, cy + 10), (cx, cy + 14), (cx + w * .35, cy + 10)],
             (255, 210, 205, 130), width=4)
        return
    # oral cavity
    top_y, bot_y = cy - open_h * .32, cy + open_h * .78
    cav = [(lx, cy + corner_y), (cx - w * .55, top_y), (cx + w * .55, top_y),
           (rx, cy + corner_y), (cx + w * .6, bot_y), (cx - w * .6, bot_y)]
    poly(d, cav, (74, 18, 24, 255))
    # tongue
    if m.openness > 0.3:
        poly(d, [(cx - w * .52, bot_y - 2), (cx - w * .3, bot_y - open_h * .34),
                 (cx + w * .3, bot_y - open_h * .34), (cx + w * .52, bot_y - 2),
                 (cx, bot_y + 4)], (178, 84, 92, 255))
    # upper teeth (S/T/D and wide shapes)
    teeth_h = max(m.teeth, 0.55 if m.width > 0.8 else 0.0) * open_h * .42
    if teeth_h > 4:
        tx0, ty0 = int(cx - w - 6), int(top_y - 8)
        tw, th = int(2 * w + 12), int(teeth_h + 16)
        tm = Image.new("L", (tw, th), 0)
        ImageDraw.Draw(tm).polygon([(x - tx0, y - ty0) for x, y in smooth(cav)], fill=255)
        teeth = Image.new("RGBA", (tw, th), (0, 0, 0, 0)); td = ImageDraw.Draw(teeth)
        td.rounded_rectangle([cx - w * .78 - tx0, top_y - 2 - ty0, cx + w * .78 - tx0, top_y + teeth_h - ty0],
                             radius=8, fill=(248, 244, 232, 255))
        for t in (-.38, 0, .38):
            td.line([cx + w * t - tx0, top_y - ty0, cx + w * t - tx0, top_y + teeth_h - ty0],
                    fill=(190, 180, 165, 255), width=2)
        img.paste(teeth, (tx0, ty0), tm); d = ImageDraw.Draw(img)
    # lips around cavity
    line(d, [(lx, cy + corner_y), (cx - w * .55, top_y - 4), (cx, top_y - 9),
             (cx + w * .55, top_y - 4), (rx, cy + corner_y)], lip + (255,), width=9)
    line(d, [(lx + 4, cy + corner_y + 4), (cx - w * .5, bot_y + 5), (cx, bot_y + 10),
             (cx + w * .5, bot_y + 5), (rx - 4, cy + corner_y + 4)],
         tuple(min(255, c + 28) for c in lip) + (255,), width=10)
    line(d, [(cx - w * .3, bot_y + 8), (cx, bot_y + 12), (cx + w * .3, bot_y + 8)],
         (255, 215, 210, 120), width=4)

def nose(d, cx, top_y, bot_y, shadow, female=True):
    line(d, [(cx + 7, top_y), (cx + 13, (top_y + bot_y) / 2), (cx + 4, bot_y)],
         shadow + (150,), width=5)
    line(d, [(cx - 16, bot_y + 6), (cx, bot_y + 13), (cx + 17, bot_y + 5)],
         shadow + (190,), width=4)
    for s in (-1, 1):
        d.ellipse([cx + s * 13 - 4, bot_y + 3, cx + s * 13 + 4, bot_y + 10],
                  fill=shadow + (220,))
    line(d, [(cx - 9, top_y + 8), (cx - 11, bot_y - 14)], (255, 235, 220, 90), width=6)

# ---------------------------------------------------------------- MEERA
def meera(pose: Pose):
    img = layer(); d = ImageDraw.Draw(img)
    cx, bob = 600, pose.bob
    skin, skin_sh, skin_hi = (232, 178, 140, 255), (196, 138, 102), (252, 210, 175)
    hair, hair_hi = (24, 17, 22, 255), (86, 66, 78, 255)
    uni, uni_sh = (236, 240, 244, 255), (176, 190, 204)
    # --- back hair + braid (over left shoulder, red tie) ---
    poly(d, [(cx - 205, 300 + bob), (cx - 235, 620 + bob), (cx - 200, 900 + bob),
             (cx - 120, 960 + bob), (cx - 95, 640 + bob), (cx - 120, 330 + bob)], hair)
    poly(d, [(cx + 205, 300 + bob), (cx + 230, 600 + bob), (cx + 185, 820 + bob),
             (cx + 120, 840 + bob), (cx + 105, 600 + bob), (cx + 125, 330 + bob)], hair)
    # --- body: white nurse uniform ---
    ty = 800 + bob
    poly(d, [(cx - 330, 1500), (cx - 345, 1080 + bob), (cx - 300, ty + 90),
             (cx - 150, ty), (cx + 150, ty), (cx + 300, ty + 90),
             (cx + 345, 1080 + bob), (cx + 330, 1500)], uni,
         outline=(105, 120, 138, 255), width=4)
    shade(img, [(cx + 130, ty), (cx + 300, ty + 90), (cx + 345, 1080 + bob),
                (cx + 330, 1500), (cx + 190, 1500)], uni_sh, alpha=95, blur=18)
    shade(img, [(cx - 330, 1500), (cx - 345, 1080 + bob), (cx - 300, ty + 90),
                (cx - 215, ty + 40), (cx - 235, 1500)], (140, 165, 195), alpha=70, blur=16)
    d = ImageDraw.Draw(img)
    # moonlight rim on shoulders
    line(d, [(cx - 300, ty + 92), (cx - 215, ty + 28), (cx - 150, ty + 2)],
         (200, 220, 245, 220), width=7)
    line(d, [(cx + 300, ty + 92), (cx + 220, ty + 30)], (255, 190, 140, 170), width=6)
    # collar V + placket + buttons
    poly(d, [(cx - 128, ty - 6), (cx + 128, ty - 6), (cx, ty + 205)], (214, 196, 172, 255))
    poly(d, [(cx - 138, ty - 18), (cx - 14, ty + 205), (cx - 70, ty + 190), (cx - 168, ty + 18)], uni,
         outline=(105, 120, 138, 255), width=4)
    poly(d, [(cx + 138, ty - 18), (cx + 14, ty + 205), (cx + 70, ty + 190), (cx + 168, ty + 18)], uni,
         outline=(105, 120, 138, 255), width=4)
    line(d, [(cx, ty + 208), (cx, 1500)], (150, 165, 182, 255), width=4)
    for i in range(4):
        y = ty + 300 + i * 130
        d.ellipse([cx - 13, y - 13, cx + 13, y + 13], fill=(250, 250, 252, 255),
                  outline=(130, 145, 162, 255), width=3)
    # pocket + red cross badge + folds
    d.rounded_rectangle([cx + 150, ty + 330, cx + 300, ty + 500], radius=10,
                        outline=(150, 165, 182, 255), width=4)
    bx2, by2 = cx + 225, ty + 415
    d.rectangle([bx2 - 13, by2 - 40, bx2 + 13, by2 + 40], fill=(196, 36, 44, 255))
    d.rectangle([bx2 - 40, by2 - 13, bx2 + 40, by2 + 13], fill=(196, 36, 44, 255))
    for fx, fy in [(-240, 320), (-185, 480), (245, 560), (-95, 600)]:
        line(d, [(cx + fx, ty + fy), (cx + fx + 22, ty + fy + 150), (cx + fx + 8, ty + fy + 300)],
             (165, 180, 196, 150), width=5)
    # --- arms: left down, right raises (palm / file) with pose ---
    def arm(side, raise_amt):
        sx, sy = cx + side * 300, ty + 105
        ex, ey = cx + side * (378 - raise_amt * 30), ty + 415 - raise_amt * 60
        hx, hy = cx + side * (345 - raise_amt * 95), ty + 690 - raise_amt * 560
        poly(d, [(sx - 56, sy), (sx + 62, sy + 22), (ex + 52, ey), (ex - 48, ey + 28)],
             uni, outline=(105, 120, 138, 255), width=4)  # sleeve
        line(d, [(ex - 48, ey + 24), (ex + 52, ey - 4)], (150, 165, 182, 255), width=6)
        poly(d, [(ex - 46, ey + 6), (ex + 50, ey - 8), (hx + 40, hy), (hx - 38, hy + 16)],
             skin, outline=(150, 100, 72, 255), width=3)  # forearm
        shade(img, [(ex + 8, ey), (ex + 50, ey - 8), (hx + 40, hy), (hx + 6, hy + 8)],
              skin_sh, alpha=80, blur=8)
        dd = ImageDraw.Draw(img)
        # hand: palm + tapered fingers (spread when raised)
        poly(dd, [(hx - 42, hy), (hx + 42, hy - 6), (hx + 36, hy + 74), (hx - 34, hy + 80)],
             skin, outline=(150, 100, 72, 255), width=3)
        spread = 16 + raise_amt * 22
        fdir = -1 if raise_amt > 0.4 else 1
        fy0 = hy + (6 if fdir < 0 else 66)
        for i, t in enumerate((-1.5, -.5, .5, 1.5)):
            fx0 = hx + t * 19
            tapered(dd, [(fx0, fy0), (fx0 + t * spread * .55, fy0 + fdir * (74 - abs(t) * 13))],
                    17, 7, skin)
        tapered(dd, [(hx - side * 40, hy + 30), (hx - side * (72 + raise_amt * 18), hy + 78)],
                18, 8, skin)
        return dd
    d = arm(-1, 0.0)
    d = arm(1, pose.arm_raise)
    # --- stethoscope over uniform ---
    line(d, [(cx - 118, ty + 26), (cx - 168, ty + 230), (cx - 120, ty + 430), (cx - 8, ty + 520)],
         (32, 38, 48, 255), width=17)
    line(d, [(cx + 118, ty + 26), (cx + 168, ty + 230), (cx + 128, ty + 420), (cx + 30, ty + 512)],
         (32, 38, 48, 255), width=17)
    line(d, [(cx - 118, ty + 26), (cx - 168, ty + 230)], (120, 140, 160, 200), width=5)
    d.ellipse([cx - 52, ty + 492, cx + 62, ty + 606], fill=(196, 206, 216, 255),
              outline=(52, 60, 72, 255), width=6)
    d.ellipse([cx - 30, ty + 514, cx + 40, ty + 584], fill=(150, 164, 180, 255),
              outline=(90, 102, 118, 255), width=4)
    d.ellipse([cx - 18, ty + 522, cx + 12, ty + 552], fill=(235, 242, 248, 230))
    # braid over front left shoulder with red tie
    bx = cx - 282
    for i in range(6):
        y = 760 + bob + i * 72; off = 20 if i % 2 else -20
        poly(d, [(bx - 40 + off, y), (bx + 40 - off, y - 12), (bx + 34, y + 58),
                 (bx, y + 82), (bx - 34, y + 58)], hair, outline=(8, 6, 8, 255), width=3)
        line(d, [(bx - 22 + off, y + 10), (bx + 2, y + 40), (bx + 20 - off, y + 6)], hair_hi, width=5)
    d.rounded_rectangle([bx - 42, 760 + bob + 6 * 72 - 6, bx + 42, 760 + bob + 6 * 72 + 32],
                        radius=11, fill=(178, 30, 40, 255), outline=(110, 14, 24, 255), width=3)
    tapered(d, [(bx - 10, 1222 + bob), (bx - 24, 1326 + bob)], 30, 4, hair)
    tapered(d, [(bx + 14, 1222 + bob), (bx + 30, 1306 + bob)], 26, 4, hair)
    # --- neck + head layer (tilts as one unit) ---
    head = layer(); hd = ImageDraw.Draw(head)
    poly(hd, [(cx - 62, 640 + bob), (cx + 62, 640 + bob), (cx + 56, 850 + bob),
              (cx - 56, 850 + bob)], skin)
    shade(head, [(cx - 62, 640 + bob), (cx + 62, 640 + bob), (cx + 58, 760 + bob),
                 (cx - 58, 760 + bob)], skin_sh, alpha=110, blur=10)
    hd = ImageDraw.Draw(head)
    fx = cx + pose.head_turn * 26
    # face: long oval, tapered jaw, defined chin
    face = [(fx - 168, 330 + bob), (fx - 182, 500 + bob), (fx - 150, 660 + bob),
            (fx - 82, 768 + bob), (fx, 800 + bob), (fx + 82, 768 + bob),
            (fx + 150, 660 + bob), (fx + 182, 500 + bob), (fx + 168, 330 + bob),
            (fx + 90, 238 + bob), (fx - 90, 238 + bob)]
    poly(hd, face, skin, outline=(146, 96, 66, 255), width=4)
    shade(head, [(fx + 62, 260 + bob), (fx + 168, 330 + bob), (fx + 182, 500 + bob),
                 (fx + 150, 660 + bob), (fx + 82, 768 + bob), (fx + 30, 700 + bob),
                 (fx + 70, 480 + bob)], skin_sh, alpha=62, blur=16)   # warm shadow side
    shade(head, [(fx - 168, 330 + bob), (fx - 182, 500 + bob), (fx - 150, 660 + bob),
                 (fx - 105, 700 + bob), (fx - 128, 480 + bob)], (150, 175, 215), alpha=55, blur=14)
    hd = ImageDraw.Draw(head)
    # ears + earring
    for s in (-1, 1):
        poly(hd, [(fx + s * 172, 520 + bob), (fx + s * 208, 545 + bob),
                  (fx + s * 200, 625 + bob), (fx + s * 168, 640 + bob)], skin,
             outline=(146, 96, 66, 255), width=3)
    hd.ellipse([fx - 202, 632 + bob, fx - 186, 648 + bob], fill=(212, 160, 60, 255))
    # cheekbones, blush, jaw shading
    shade(head, [(fx - 160, 585 + bob), (fx - 88, 560 + bob), (fx - 70, 640 + bob),
                 (fx - 135, 665 + bob)], (226, 130, 118), alpha=52, blur=18)
    shade(head, [(fx + 160, 585 + bob), (fx + 88, 560 + bob), (fx + 70, 640 + bob),
                 (fx + 135, 665 + bob)], (226, 130, 118), alpha=46, blur=18)
    hd = ImageDraw.Draw(head)
    line(hd, [(fx - 148, 640 + bob), (fx - 92, 742 + bob), (fx - 30, 788 + bob)],
         (170, 112, 78, 130), width=4)
    # eyes / nose / mouth
    ey = 508 + bob
    hd = finish_eye(head, hd, fx - 84, ey, 56, skin, pose, -1, female=True)
    hd = finish_eye(head, hd, fx + 84, ey, 56, skin, pose, 1, female=True)
    nose(hd, fx, 545 + bob, 632 + bob, (166, 108, 74), female=True)
    m = Mouth(pose.mouth.openness, pose.mouth.width, pose.mouth.roundness,
              pose.mouth.teeth, pose.mouth.corner + EXPR[pose.expression][4] * .5)
    draw_mouth(head, fx, 706 + bob, 62, m)
    hd = ImageDraw.Draw(head)
    # bindi
    hd.ellipse([fx - 7, 428 + bob, fx + 7, 442 + bob], fill=(150, 24, 34, 255))
    # --- front hair: swept fringe, side locks, strands ---
    poly(hd, [(fx - 196, 470 + bob), (fx - 205, 300 + bob), (fx - 130, 178 + bob),
              (fx + 40, 150 + bob), (fx + 175, 205 + bob), (fx + 205, 340 + bob),
              (fx + 190, 500 + bob), (fx + 158, 430 + bob), (fx + 162, 345 + bob),
              (fx + 72, 318 + bob), (fx - 58, 332 + bob), (fx - 148, 362 + bob),
              (fx - 158, 450 + bob)], hair)
    tapered(hd, [(fx - 178, 430 + bob), (fx - 196, 640 + bob), (fx - 172, 830 + bob)], 62, 6, hair)
    tapered(hd, [(fx + 182, 440 + bob), (fx + 198, 620 + bob), (fx + 176, 790 + bob)], 58, 6, hair)
    for i in range(15):  # swept strand highlights inside hair mass only
        t = i / 14; x0 = fx - 165 + t * 330
        sway = math.sin(pose.phase * 1.6 + i) * 3
        tapered(hd, [(x0, 190 + bob + abs(t - .5) * 95),
                     (x0 + (t - .5) * 52 + sway, 262 + bob + abs(t - .5) * 60),
                     (x0 + (t - .5) * 72 + sway, 300 + bob + abs(t - .5) * 45)], 6, 2,
                hair_hi if i % 3 else (56, 44, 54, 255))
    line(hd, [(fx - 196, 360 + bob), (fx - 188, 540 + bob), (fx - 176, 700 + bob)],
         (190, 212, 240, 200), width=6)  # moonlight rim
    line(hd, [(fx + 198, 380 + bob), (fx + 192, 540 + bob)], (255, 178, 120, 150), width=5)
    # --- nurse cap with red stripe ---
    poly(hd, [(fx - 172, 272 + bob), (fx - 158, 128 + bob), (fx - 60, 82 + bob),
              (fx + 95, 88 + bob), (fx + 172, 158 + bob), (fx + 176, 272 + bob),
              (fx + 80, 228 + bob), (fx - 80, 228 + bob)], (248, 249, 251, 255),
         outline=(140, 152, 168, 255), width=4)
    shade(head, [(fx + 60, 88 + bob), (fx + 172, 158 + bob), (fx + 176, 272 + bob),
                 (fx + 80, 228 + bob), (fx + 60, 150 + bob)], (178, 192, 208), alpha=90, blur=10)
    hd = ImageDraw.Draw(head)
    poly(hd, [(fx - 172, 222 + bob), (fx - 80, 238 + bob), (fx + 80, 238 + bob),
              (fx + 176, 222 + bob), (fx + 176, 274 + bob), (fx + 80, 288 + bob),
              (fx - 80, 288 + bob), (fx - 172, 274 + bob)],
         (186, 32, 42, 255))  # red stripe band
    line(hd, [(fx - 120, 150 + bob), (fx - 40, 112 + bob), (fx + 60, 114 + bob)],
         (255, 255, 255, 220), width=7)
    if pose.head_tilt:
        head = head.rotate(pose.head_tilt, resample=Image.BICUBIC, center=(cx, 760 + bob))
    img.alpha_composite(head)
    return img

# ---------------------------------------------------------------- RAMESH
def ramesh(pose: Pose):
    img = layer(); d = ImageDraw.Draw(img)
    cx, bob = 600, pose.bob
    skin, skin_sh = (198, 140, 94, 255), (158, 104, 66)
    hair = (26, 22, 22, 255)
    khaki, khaki_sh = (140, 130, 84, 255), (104, 96, 58)
    ty = 800 + bob
    # torso khaki uniform, broad shoulders
    poly(d, [(cx - 370, 1500), (cx - 385, 1060 + bob), (cx - 335, ty + 80),
             (cx - 165, ty - 8), (cx + 165, ty - 8), (cx + 335, ty + 80),
             (cx + 385, 1060 + bob), (cx + 370, 1500)], khaki,
         outline=(72, 66, 40, 255), width=4)
    shade(img, [(cx + 150, ty), (cx + 335, ty + 80), (cx + 385, 1060 + bob),
                (cx + 370, 1500), (cx + 210, 1500)], khaki_sh, alpha=105, blur=18)
    shade(img, [(cx - 370, 1500), (cx - 385, 1060 + bob), (cx - 335, ty + 80),
                (cx - 240, ty + 30), (cx - 260, 1500)], (120, 140, 165), alpha=60, blur=16)
    d = ImageDraw.Draw(img)
    line(d, [(cx - 335, ty + 82), (cx - 240, ty + 22), (cx - 165, ty - 4)],
         (200, 220, 245, 210), width=7)
    # collar, placket, buttons
    poly(d, [(cx - 110, ty - 16), (cx + 110, ty - 16), (cx, ty + 150)], (172, 112, 72, 255))
    poly(d, [(cx - 175, ty - 22), (cx - 8, ty + 152), (cx - 92, ty + 196), (cx - 225, ty + 30)],
         khaki, outline=(72, 66, 40, 255), width=4)
    poly(d, [(cx + 175, ty - 22), (cx + 8, ty + 152), (cx + 92, ty + 196), (cx + 225, ty + 30)],
         khaki, outline=(72, 66, 40, 255), width=4)
    line(d, [(cx, ty + 152), (cx, 1500)], (86, 80, 48, 255), width=5)
    for i in range(4):
        y = ty + 250 + i * 135
        d.ellipse([cx - 14, y - 14, cx + 14, y + 14], fill=(84, 78, 46, 255),
                  outline=(52, 48, 28, 255), width=3)
    # epaulettes, chest pockets with flaps, name plate
    for s in (-1, 1):
        poly(d, [(cx + s * 185, ty + 6), (cx + s * 340, ty + 78), (cx + s * 322, ty + 128),
                 (cx + s * 178, ty + 58)], (122, 112, 68, 255), outline=(72, 66, 40, 255), width=4)
        d.ellipse([cx + s * 268 - 13, ty + 66, cx + s * 268 + 13, ty + 92],
                  fill=(190, 160, 84, 255), outline=(110, 88, 40, 255), width=3)
        px = cx + s * 215
        d.rounded_rectangle([px - 92, ty + 300, px + 92, ty + 478], radius=10,
                            outline=(86, 80, 48, 255), width=5)
        poly(d, [(px - 92, ty + 300), (px + 92, ty + 300), (px + 92, ty + 362),
                 (px, ty + 398), (px - 92, ty + 362)], (128, 118, 74, 255),
             outline=(86, 80, 48, 255), width=4)
    d.rounded_rectangle([cx + 128, ty + 222, cx + 302, ty + 268], radius=8,
                        fill=(52, 48, 44, 255), outline=(190, 160, 84, 255), width=3)
    for fx, fy in [(-290, 540), (285, 600), (-120, 620)]:
        line(d, [(cx + fx, ty + fy), (cx + fx + 20, ty + fy + 140)], (100, 92, 54, 160), width=5)
    # belt + keys at waist (left)
    d.rectangle([cx - 368, 1408 + bob, cx + 368, 1478 + bob], fill=(58, 42, 30, 255))
    d.rounded_rectangle([cx - 58, 1418 + bob, cx + 58, 1468 + bob], radius=8,
                        outline=(196, 164, 88, 255), width=7)
    kx, ky = cx - 300, 1470 + bob
    d.ellipse([kx - 34, ky - 34, kx + 34, ky + 34], outline=(205, 212, 220, 255), width=8)
    for i, ang in enumerate((-0.5, 0.05, 0.55)):
        ex, ey = kx + math.sin(ang) * 92, ky + 108
        line(d, [(kx + math.sin(ang) * 26, ky + 26), (ex, ey)], (205, 212, 220, 255), width=9)
        line(d, [(ex, ey), (ex + 26, ey + 4)], (205, 212, 220, 255), width=8)
        line(d, [(ex, ey - 24), (ex + 22, ey - 20)], (205, 212, 220, 255), width=8)
    # arms: left down, right holds torch (raises with pose)
    def arm(side, raise_amt, torch=False):
        sx, sy = cx + side * 340, ty + 100
        ex, ey = cx + side * 440, ty + 440 - raise_amt * 170
        hx, hy = cx + side * (385 - raise_amt * 55), ty + 720 - raise_amt * 540
        poly(d, [(sx - 74, sy), (sx + 80, sy + 30), (ex + 66, ey), (ex - 60, ey + 34)],
             khaki, outline=(72, 66, 40, 255), width=4)
        poly(d, [(ex - 54, ey + 8), (ex + 58, ey - 10), (hx + 46, hy), (hx - 44, hy + 18)],
             skin, outline=(128, 84, 52, 255), width=3)
        shade(img, [(ex + 10, ey), (ex + 58, ey - 10), (hx + 46, hy), (hx + 8, hy + 10)],
              skin_sh, alpha=85, blur=8)
        dd = ImageDraw.Draw(img)
        if torch and pose.torch:
            # volumetric cone first (behind hand, over scene edge)
            cone = Image.new("RGBA", (CW, CH), (0, 0, 0, 0)); cd = ImageDraw.Draw(cone)
            tx, tyy = hx + 150, hy - 30
            for i in range(14, 0, -1):
                a = int(9 + (14 - i) * 5)
                cd.polygon([(tx, tyy), (CW, tyy - 330 * i / 14), (CW, tyy + 380 * i / 14)],
                           fill=(255, 226, 160, a))
            cone = cone.filter(ImageFilter.GaussianBlur(16))
            img.alpha_composite(cone); dd = ImageDraw.Draw(img)
            # torch body gripped in fist
            poly(dd, [(hx - 34, hy + 58), (hx + 96, hy - 68), (hx + 140, hy - 24), (hx + 12, hy + 100)],
                 (40, 44, 52, 255), outline=(16, 18, 22, 255), width=4)
            poly(dd, [(hx + 78, hy - 86), (hx + 164, hy - 44), (hx + 132, hy + 30), (hx + 54, hy - 10)],
                 (62, 68, 78, 255), outline=(16, 18, 22, 255), width=4)
            dd.ellipse([hx + 100, hy - 68, hx + 162, hy + 10], fill=(255, 244, 196, 255),
                       outline=(90, 84, 60, 255), width=4)
            for i in range(4):  # fingers wrapping grip
                tapered(dd, [(hx - 18 + i * 24, hy + 52 - i * 20), (hx + 22 + i * 24, hy + 30 - i * 20)],
                        21, 15, skin)
        else:
            poly(dd, [(hx - 46, hy), (hx + 46, hy - 6), (hx + 40, hy + 82), (hx - 38, hy + 88)],
                 skin, outline=(128, 84, 52, 255), width=3)
            for i, t in enumerate((-1.5, -.5, .5, 1.5)):
                tapered(dd, [(hx + t * 21, hy + 74), (hx + t * 26, hy + 148 - abs(t) * 14)], 19, 8, skin)
            tapered(dd, [(hx - side * 44, hy + 34), (hx - side * 78, hy + 86)], 20, 9, skin)
        return dd
    d = arm(-1, 0.0)
    d = arm(1, max(pose.arm_raise, 0.55), torch=True)
    # --- head layer ---
    head = layer(); hd = ImageDraw.Draw(head)
    poly(hd, [(cx - 70, 630 + bob), (cx + 70, 630 + bob), (cx + 64, 845 + bob),
              (cx - 64, 845 + bob)], skin)
    shade(head, [(cx - 70, 630 + bob), (cx + 70, 630 + bob), (cx + 66, 755 + bob),
                 (cx - 66, 755 + bob)], skin_sh, alpha=115, blur=10)
    hd = ImageDraw.Draw(head)
    fx = cx + pose.head_turn * 26
    face = [(fx - 178, 330 + bob), (fx - 192, 520 + bob), (fx - 168, 680 + bob),
            (fx - 108, 782 + bob), (fx, 808 + bob), (fx + 108, 782 + bob),
            (fx + 168, 680 + bob), (fx + 192, 520 + bob), (fx + 178, 330 + bob),
            (fx + 95, 240 + bob), (fx - 95, 240 + bob)]
    poly(hd, face, skin, outline=(128, 84, 52, 255), width=4)
    shade(head, [(fx + 70, 260 + bob), (fx + 178, 330 + bob), (fx + 192, 520 + bob),
                 (fx + 168, 680 + bob), (fx + 108, 782 + bob), (fx + 40, 710 + bob),
                 (fx + 80, 480 + bob)], skin_sh, alpha=48, blur=26)
    shade(head, [(fx - 178, 330 + bob), (fx - 192, 520 + bob), (fx - 168, 680 + bob),
                 (fx - 118, 715 + bob), (fx - 138, 480 + bob)], (140, 165, 200), alpha=52, blur=14)
    hd = ImageDraw.Draw(head)
    for s in (-1, 1):
        poly(hd, [(fx + s * 184, 515 + bob), (fx + s * 224, 542 + bob),
                  (fx + s * 214, 630 + bob), (fx + s * 180, 645 + bob)], skin,
             outline=(128, 84, 52, 255), width=3)
        line(hd, [(fx + s * 200, 560 + bob), (fx + s * 202, 605 + bob)],
             (140, 92, 58, 200), width=4)
    # stubble along jaw
    rng = np.random.default_rng(23)
    for _ in range(170):
        t = rng.random(); ang = math.pi * (0.12 + 0.76 * t)
        x = fx + math.cos(ang) * rng.uniform(118, 172)
        y = 600 + bob + math.sin(ang) * rng.uniform(118, 196)
        if y > 648 + bob:
            hd.ellipse([x - 2.4, y - 2.4, x + 2.4, y + 2.4], fill=(52, 40, 34, 78))
    # cheek / nasolabial lines (age)
    for s in (-1, 1):
        line(hd, [(fx + s * 52, 632 + bob), (fx + s * 88, 688 + bob), (fx + s * 92, 726 + bob)],
             (150, 98, 62, 140), width=4)
    ey = 505 + bob
    hd = finish_eye(head, hd, fx - 88, ey, 54, skin, pose, -1, female=False)
    hd = finish_eye(head, hd, fx + 88, ey, 54, skin, pose, 1, female=False)
    nose(hd, fx, 540 + bob, 640 + bob, (146, 94, 58), female=False)
    # mouth first, moustache above it (never covering the lips)
    m = Mouth(pose.mouth.openness, pose.mouth.width, pose.mouth.roundness,
              pose.mouth.teeth, pose.mouth.corner + EXPR[pose.expression][4] * .5)
    draw_mouth(head, fx, 726 + bob, 60, m, lip=(138, 72, 62))
    hd = ImageDraw.Draw(head)
    for s in (-1, 1):  # thick tapered moustache with strand lines + grey
        poly(hd, [(fx + s * 6, 672 + bob), (fx + s * 66, 656 + bob), (fx + s * 128, 672 + bob),
                  (fx + s * 138, 700 + bob), (fx + s * 84, 706 + bob), (fx + s * 30, 700 + bob),
                  (fx + s * 6, 692 + bob)], hair, outline=(10, 8, 8, 255), width=3)
        for i in range(5):
            line(hd, [(fx + s * (18 + i * 22), 668 + bob), (fx + s * (34 + i * 24), 694 + bob)],
                 (120, 112, 108, 170) if i % 2 else (70, 62, 60, 200), width=3)
    # short hair, receding temples, grey strands
    poly(hd, [(fx - 200, 470 + bob), (fx - 208, 300 + bob), (fx - 140, 185 + bob),
              (fx + 30, 158 + bob), (fx + 180, 205 + bob), (fx + 206, 340 + bob),
              (fx + 196, 475 + bob), (fx + 172, 400 + bob), (fx + 166, 330 + bob),
              (fx + 96, 305 + bob), (fx - 30, 318 + bob), (fx - 128, 335 + bob),
              (fx - 168, 395 + bob)], hair)
    for i in range(13):
        t = i / 12; x0 = fx - 160 + t * 320
        tapered(hd, [(x0, 195 + bob + abs(t - .5) * 90),
                     (x0 + (t - .5) * 40, 282 + bob + abs(t - .5) * 40)],
                6, 2, (128, 120, 116, 200) if i % 4 == 0 else (66, 58, 56, 255))
    line(hd, [(fx - 204, 350 + bob), (fx - 198, 500 + bob)], (190, 212, 240, 190), width=6)
    line(hd, [(fx + 204, 370 + bob), (fx + 198, 500 + bob)], (255, 178, 120, 140), width=5)
    if pose.head_tilt:
        head = head.rotate(pose.head_tilt, resample=Image.BICUBIC, center=(cx, 760 + bob))
    img.alpha_composite(head)
    return img

# ---------------------------------------------------------------- GHOST
def ghost(pose: Pose):
    img = layer(); d = ImageDraw.Draw(img)
    cx, bob, sway = 600 + pose.sway, pose.bob, pose.sway
    pale, pale_sh = (214, 200, 184, 255), (164, 150, 138)
    saree, saree_sh, gold = (122, 20, 30, 255), (78, 10, 20), (196, 150, 64, 255)
    hair = (14, 11, 15, 255)
    # flowing saree silhouette with torn hem
    hem = [(cx + x, 1500 - abs(x) * .12 + (26 if i % 2 else -8))
           for i, x in enumerate(range(-330, 331, 66))]
    poly(d, [(cx - 120, 760 + bob), (cx + 120, 760 + bob), (cx + 235, 1080 + bob)] +
         hem[::-1] + [(cx - 235, 1080 + bob)], saree, outline=(48, 6, 12, 255), width=4)
    shade(img, [(cx + 60, 780 + bob), (cx + 235, 1080 + bob), (cx + 300, 1470),
                (cx + 120, 1500), (cx + 90, 1100 + bob)], saree_sh, alpha=120, blur=20)
    d = ImageDraw.Draw(img)
    # drape folds
    for i, fx0 in enumerate((-190, -120, -45, 40, 125, 200)):
        wob = math.sin(pose.phase * 1.3 + i * 1.7) * 14
        line(d, [(cx + fx0 * .45, 820 + bob), (cx + fx0 + wob, 1150 + bob),
                 (cx + fx0 * 1.35 + wob, 1480)], (66, 8, 16, 190), width=7)
        line(d, [(cx + fx0 * .45 + 16, 830 + bob), (cx + fx0 + 20 + wob, 1150 + bob)],
             (196, 70, 76, 110), width=4)
    # diagonal pallu with gold border
    poly(d, [(cx - 210, 900 + bob), (cx + 150, 770 + bob), (cx + 235, 900 + bob),
             (cx - 120, 1080 + bob)], (146, 26, 38, 255), outline=(60, 8, 14, 255), width=4)
    line(d, [(cx - 190, 930 + bob), (cx + 168, 798 + bob)], gold, width=12)
    line(d, [(cx - 178, 958 + bob), (cx + 180, 826 + bob)], (232, 190, 100, 255), width=4)
    # pale arms hanging, long fingers
    for s in (-1, 1):
        sx, sy = cx + s * 205, 830 + bob
        hx, hy = cx + s * 295, 1230 + bob + math.sin(pose.phase * 1.1 + s) * 10
        poly(d, [(sx - 58, sy), (sx + 62, sy + 18), (hx + 44, hy - 190), (hx - 40, hy - 170)],
             (104, 16, 26, 255), outline=(48, 6, 12, 255), width=4)  # blouse sleeve
        poly(d, [(hx - 38, hy - 190), (hx + 42, hy - 200), (hx + 34, hy), (hx - 30, hy + 8)],
             pale, outline=(140, 126, 112, 255), width=3)
        shade(img, [(hx + 6, hy - 195), (hx + 42, hy - 200), (hx + 34, hy), (hx + 4, hy + 4)],
              pale_sh, alpha=90, blur=8)
        dd = ImageDraw.Draw(img)
        poly(dd, [(hx - 36, hy), (hx + 36, hy - 4), (hx + 30, hy + 66), (hx - 28, hy + 70)],
             pale, outline=(140, 126, 112, 255), width=3)
        for t in (-1.5, -.5, .5, 1.5):
            tapered(dd, [(hx + t * 17, hy + 58), (hx + t * 21, hy + 58 + 104 - abs(t) * 16)],
                    15, 4, pale)
        d = dd
    # neck + face (mostly hair-covered)
    head = layer(); hd = ImageDraw.Draw(head)
    poly(hd, [(cx - 52, 620 + bob), (cx + 52, 620 + bob), (cx + 46, 800 + bob),
              (cx - 46, 800 + bob)], pale)
    shade(head, [(cx - 52, 620 + bob), (cx + 52, 620 + bob), (cx + 48, 720 + bob),
                 (cx - 48, 720 + bob)], pale_sh, alpha=120, blur=10)
    hd = ImageDraw.Draw(head)
    face = [(cx - 150, 330 + bob), (cx - 162, 520 + bob), (cx - 118, 690 + bob),
            (cx - 48, 778 + bob), (cx + 10, 792 + bob), (cx + 78, 752 + bob),
            (cx + 140, 650 + bob), (cx + 158, 500 + bob), (cx + 145, 330 + bob),
            (cx + 70, 245 + bob), (cx - 75, 245 + bob)]
    poly(hd, face, pale, outline=(140, 126, 112, 255), width=4)
    shade(head, [(cx + 40, 260 + bob), (cx + 145, 330 + bob), (cx + 158, 500 + bob),
                 (cx + 140, 650 + bob), (cx + 78, 752 + bob), (cx + 30, 680 + bob)],
          (150, 160, 185), alpha=70, blur=16)
    hd = ImageDraw.Draw(head)
    m = Mouth(pose.mouth.openness, pose.mouth.width, pose.mouth.roundness, 0, -0.6)
    # hair mass + curtain of strands covering most of the face
    poly(hd, [(cx - 215, 560 + bob), (cx - 225, 300 + bob), (cx - 130, 175 + bob),
              (cx + 60, 152 + bob), (cx + 195, 215 + bob), (cx + 222, 420 + bob),
              (cx + 205, 700 + bob), (cx + 150, 760 + bob), (cx + 158, 420 + bob),
              (cx + 80, 290 + bob), (cx - 70, 300 + bob), (cx - 155, 430 + bob),
              (cx - 160, 700 + bob), (cx - 205, 740 + bob)], hair)
    # solid curtain covering most of face, jagged hem
    jag = [(cx + x, 880 + bob + (70 if i % 2 else -20) + abs(x) * .35)
           for i, x in enumerate(range(185, -186, -37))]
    poly(hd, [(cx - 200, 300 + bob), (cx - 120, 205 + bob), (cx + 80, 195 + bob),
              (cx + 200, 300 + bob), (cx + 195, 640 + bob)] + jag +
         [(cx - 195, 640 + bob)], hair)
    # one hollow eye + whisper mouth showing through the curtain
    ex, ey = cx - 62, 520 + bob
    poly(hd, [(ex - 46, ey), (ex, ey - 27), (ex + 46, ey - 4), (ex, ey + 25)], (8, 6, 9, 255))
    hd.ellipse([ex - 9, ey - 10, ex + 9, ey + 12], fill=(226, 214, 198, 255))
    draw_mouth(head, cx + 6, 700 + bob, 46, m, lip=(110, 50, 56))
    hd = ImageDraw.Draw(head)
    rng = np.random.default_rng(7)
    for i in range(34):
        t = i / 33
        x0 = cx - 195 + t * 390
        # leave a gap over the visible eye / mouth slit
        if -118 < (x0 - cx) < -18:
            length = 300 + rng.uniform(-30, 40)
        elif -40 < (x0 - cx) < 55:
            length = 430 + rng.uniform(-30, 50)
        else:
            length = 560 + rng.uniform(-60, 130)
        wob = math.sin(pose.phase * 1.8 + i * .9) * (8 + abs(t - .5) * 22) + sway * .35
        tapered(hd, [(x0, 215 + bob + abs(t - .5) * 150),
                     (x0 + (t - .5) * 70 + wob * .5, 215 + bob + length * .55),
                     (x0 + (t - .5) * 105 + wob, 215 + bob + length)],
                rng.uniform(24, 36), 3.5,
                (34, 27, 34, 255) if i % 3 else hair)
    for i in range(18):  # rim-lit strand highlights
        t = i / 17; x0 = cx - 205 + t * 410
        wob = math.sin(pose.phase * 1.8 + i * 2.1) * 10
        tapered(hd, [(x0, 230 + bob + abs(t - .5) * 140),
                     (x0 + (t - .5) * 80 + wob, 620 + bob + abs(t - .5) * 160)],
                4.5, 1.2, (175, 198, 228, 170) if t < .5 else (255, 170, 115, 130))
    # sindoor streak at parting
    line(hd, [(cx - 6, 168 + bob), (cx + 2, 262 + bob)], (168, 26, 34, 230), width=9)
    if pose.head_tilt:
        head = head.rotate(pose.head_tilt, resample=Image.BICUBIC, center=(cx, 740 + bob))
    img.alpha_composite(head)
    return img

CHARACTERS = {"meera": meera, "ramesh": ramesh, "ghost": ghost}

def render(name, pose: Pose, height=1080, supersample=2):
    """Render character scaled to `height` px, supersampled for clean lines."""
    im = CHARACTERS[name](pose)
    w = int(CW * height / CH)
    return im.resize((w, height), Image.BICUBIC)
