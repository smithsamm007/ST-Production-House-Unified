#!/usr/bin/env python3
"""Magic / atmosphere VFX for Midnight Horror rig scenes.

Grammar (owner reference, original execution): Indian illustrated story
panels, red-saree figure, diya light, magic red smoke, moonlit garden,
dust, dramatic storm sky. Implemented as original particle systems:
red smoke wisps, diya embers, dust motes, blood moon + storm gradient,
lightning flash. All deterministic per-frame (seeded by frame index).
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

def _sprite(r, color):
    s = Image.new("RGBA", (r * 2, r * 2), (0, 0, 0, 0))
    ImageDraw.Draw(s).ellipse([0, 0, r * 2, r * 2], fill=color)
    return s.filter(ImageFilter.GaussianBlur(r * 0.45))

_SMOKE = []
for _r in (46, 72, 104):
    _base = _sprite(_r, (168, 34, 44, 255))
    _SMOKE.append([_base.copy() for _ in range(5)])
    for _k in range(5):
        _SMOKE[-1][_k].putalpha(_base.split()[3].point(lambda v, k=_k: v * (k + 1) // 14))
_EMBER = _sprite(9, (255, 150, 60, 200))
_DUST = _sprite(5, (220, 228, 245, 90))

def red_smoke(frame, t, cx=960, base=1080, strength=1.0):
    """Curling red magic smoke rising around a figure (ghost / title)."""
    W, H = frame.size
    n = int(26 * strength)
    for i in range(n):
        ph = (t * 0.14 + i / n) % 1.0
        x = cx + math.sin(ph * 9 + i * 2.4) * (90 + ph * 330) + (i % 5 - 2) * 46
        y = base - ph * (H * 0.92)
        lvl = int(4.99 * math.sin(ph * math.pi) * min(1.0, strength))
        if lvl <= 0:
            continue
        s = _SMOKE[i % 3][lvl]
        frame.paste(s, (int(x - s.width / 2), int(y - s.height / 2)), s)

def diya_embers(frame, t, count=22):
    """Warm diya-light embers drifting up through the frame."""
    W, H = frame.size
    for i in range(count):
        ph = (t * (0.05 + (i % 7) * 0.008) + i * 0.618) % 1.0
        x = (i * 379) % W + math.sin(t * 1.7 + i * 2.1) * 36
        y = H - ph * H
        tw = 0.55 + 0.45 * math.sin(t * 6 + i * 3.7)
        s = _EMBER.copy()
        s.putalpha(s.split()[3].point(lambda v: int(v * tw * math.sin(ph * math.pi))))
        frame.paste(s, (int(x), int(y)), s)

def dust(frame, t, count=16):
    W, H = frame.size
    for i in range(count):
        x = ((i * 541) + int(t * (14 + i % 5 * 6))) % W
        y = (i * 293) % int(H * 0.8) + int(24 * math.sin(t * 0.9 + i))
        frame.paste(_DUST, (x, y), _DUST)

def dramatic_sky(frame, t, moon=True):
    """Storm gradient at top + blood-orange moon with halo."""
    W, H = frame.size
    grad = Image.new("RGBA", (1, 340))
    for y in range(340):
        a = int(120 * (1 - y / 340) ** 1.6)
        grad.putpixel((0, y), (10, 10, 31, a))
    frame.paste(grad.resize((W, 340)), (0, 0), grad.resize((W, 340)))
    if moon:
        mx, my, r = W - 300, 168, 74
        halo = _sprite(150, (255, 140, 70, 60))
        frame.paste(halo, (mx - 150, my - 150), halo)
        d = ImageDraw.Draw(frame, "RGBA")
        d.ellipse([mx - r, my - r, mx + r, my + r], fill=(232, 122, 62, 235))
        d.ellipse([mx - r + 26, my - r + 18, mx + r - 30, my + r - 44], fill=(246, 158, 92, 160))
        for i in range(5):  # cloud wisps crossing moon
            cy = my - 50 + i * 26 + int(8 * math.sin(t * .4 + i))
            cx = mx + int(60 * math.sin(t * .22 + i * 1.9))
            d.ellipse([cx - 150, cy - 13, cx + 150, cy + 13], fill=(16, 16, 40, 110))

def lightning(frame, t):
    """Brief storm flash at irregular intervals."""
    ph = t % 7.3
    if ph < 0.09 or (0.16 < ph < 0.22):
        white = Image.new("RGB", frame.size, (205, 218, 245))
        frame.paste(Image.blend(frame.convert("RGB"), white, 0.34), (0, 0))
