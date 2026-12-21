#!/usr/bin/env python3
"""JARVIS Midnight Horror - professional rig test clip (15-30s, 1080p).

Reuses proof-v6 Hindi voices (lines 02/03/08/09/11), proof-v7 painted
panels as graded backgrounds, layered drawn rigs with envelope+phoneme
lip-sync, sparse bansuri/bell/rain score (no repetitive beat), subtitles.
Zero cost, local only. Output: ~/workspace/stph/proof-rig-v2/
"""
import math, os, subprocess, sys, textwrap, time, wave
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

sys.path.insert(0, os.path.expanduser("~/workspace/stph/production-engine"))
from rigs.characters import Mouth, Pose, render
from rigs.lipsync import LipSync, blink_at, head_motion
from rigs import vfx

T0 = time.time()
ROOT = os.path.expanduser("~/workspace/stph")
OUT = f"{ROOT}/proof-rig-v2"; os.makedirs(f"{OUT}/qc", exist_ok=True)
PANELS, VOICES = f"{ROOT}/proof-v7/panels", f"{ROOT}/proof-v6/voices"
W, H, FPS, SR = 1920, 1080, 24, 44100
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(s): return ImageFont.truetype(FONT, s)

LINES = {2: "Meera: Sir... andar se ghanti baji. Teen baar.",
         3: "Ramesh: Meera... ghanti baje, to jawab mat dena. Yehi niyam hai.",
         8: "Meera: File mein... mera naam hai. Admission aaj. Discharge... kabhi nahi!",
         9: "Ramesh: Meera, bhaago!",
         11: "Meeraaa... jawab do..."}
LS = {i: LipSync(f"{VOICES}/line{i:02d}.mp3", FPS) for i in LINES}
for i, ls in LS.items():
    print(f"line{i:02d} {ls.duration:.2f}s visemes {ls.viseme_counts()}")

# shot: (kind, panel, line, gap_before, tail_after)
SHOTS = [("cold", "p01", None, 0.0, 1.7),
         ("meera", "p02", 2, 0.4, 0.45),
         ("ramesh", "p04", 3, 0.45, 0.5),
         ("shock", "p08", 8, 0.8, 0.45),
         ("both", "p10", 9, 0.35, 0.45),
         ("ghost", "p11", 11, 0.9, 0.7),
         ("end", "p12", None, 0.45, 1.5)]
starts, timeline, t = {}, [], 0.0
for kind, panel, line, gap, tail in SHOTS:
    t += gap; s0 = t
    if line is not None:
        starts[line] = t; t += LS[line].duration
    t += tail
    timeline.append((s0, t, kind, panel, line))
TOTAL = t
print(f"TOTAL {TOTAL:.2f}s starts { {k: round(v,2) for k,v in starts.items()} }")
assert 15 <= TOTAL <= 30

# ---- graded backgrounds: midnight blue/teal, vignette, fog ----
def bg(panel, darken=0.66):
    im = Image.open(f"{PANELS}/{panel}.webp").convert("RGB").resize((W + 96, H + 54), Image.LANCZOS)
    im = im.filter(ImageFilter.GaussianBlur(1.6))
    im = ImageEnhance.Brightness(im).enhance(darken)
    im = ImageEnhance.Color(im).enhance(1.08)
    arr = np.asarray(im).astype(np.float32)
    arr[..., 0] *= 0.92; arr[..., 1] *= 1.02; arr[..., 2] *= 1.14  # teal-midnight grade
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
BGS = {p: bg(p, 0.8 if p in ("p01", "p11", "p12") else 0.62) for _, p, *_ in
       [(s[2], s[3]) for s in timeline]}
_vig = Image.new("L", (W + 96, H + 54), 0)
ImageDraw.Draw(_vig).ellipse([-(W + 96) * .28, -(H + 54) * .32, (W + 96) * 1.28, (H + 54) * 1.32], fill=255)
_vig = _vig.filter(ImageFilter.GaussianBlur(180))
for _p in BGS:
    BGS[_p] = Image.composite(BGS[_p], Image.new("RGB", BGS[_p].size, (4, 4, 14)), _vig)
rng = np.random.default_rng(5)
fog = Image.new("RGBA", (W, 300), (0, 0, 0, 0)); fd = ImageDraw.Draw(fog)
for _ in range(110):
    x, y, r = rng.integers(-200, W), rng.integers(70, 280), rng.integers(90, 340)
    fd.ellipse([x - r, y - r // 3, x + r, y + r // 3], fill=(185, 200, 228, 15))
fog = fog.filter(ImageFilter.GaussianBlur(30))

_CACHE = {}
def _cached(name, pose, height):
    m = pose.mouth
    key = (name, height, round(m.openness * 6) / 6, round(m.width * 4) / 4, round(m.roundness * 3) / 3,
           round(m.teeth * 3) / 3, round(pose.blink * 3) / 3, pose.expression,
           round(pose.head_tilt / 2) * 2, round(pose.head_turn * 3) / 3, round(pose.look_x * 3) / 3,
           round(pose.look_y * 3) / 3, round(pose.arm_raise * 5) / 5, int(pose.bob // 7),
           int(pose.sway // 10), int(pose.phase * 2) % 6)
    if key not in _CACHE:
        if len(_CACHE) > 420: _CACHE.clear()
        _CACHE[key] = render(name, pose, height=height)
    return _CACHE[key]

def place(frame, name, pose, cx, height, base=H + 24, dim=1.0):
    im = _cached(name, pose, height)
    if dim < 1.0:
        im = ImageEnhance.Brightness(im).enhance(dim)
    # soft contact shadow
    sh = Image.new("RGBA", (im.width, 90), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([30, 18, im.width - 30, 82], fill=(0, 0, 0, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(16))
    frame.paste(sh, (int(cx - im.width / 2), H - 78), sh)
    frame.paste(im, (int(cx - im.width / 2), int(base - height)), im)

def subtitle(d, text):
    f = font(47); lines = textwrap.wrap(text, 56)
    bh = 66 * len(lines) + 30
    d.rectangle([0, H - bh, W, H], fill=(0, 0, 0, 205))
    y = H - bh + 16
    for ln in lines:
        w = d.textlength(ln, font=f)
        d.text(((W - w) / 2, y), ln, font=f, fill=(255, 255, 255),
               stroke_width=2, stroke_fill=(0, 0, 0)); y += 66

def center(d, text, y, size, fill=(255, 255, 255)):
    f = font(size); w = d.textlength(text, font=f)
    d.text(((W - w) / 2, y), text, font=f, fill=fill, stroke_width=3, stroke_fill=(0, 0, 0))

_GRAIN = [rng.integers(-7, 8, (H, W, 1), dtype=np.int16) for _ in range(8)]
proc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
    "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an", "-c:v", "libx264",
    "-vf", "noise=alls=5:allf=t", "-preset", "ultrafast", "-crf", "20", "-pix_fmt", "yuv420p", f"{OUT}/video_nosound.mp4"],
    stdin=subprocess.PIPE)
nframes = int(TOTAL * FPS)
for fr in range(nframes):
    tsec = fr / FPS
    seg = next((s for s in timeline if s[0] <= tsec < s[1]), timeline[-1])
    s0, s1, kind, panel, line = seg
    local, prog = tsec - s0, (tsec - s0) / max(0.01, s1 - s0)
    push = 1.0 + 0.06 * prog                       # character-scale push-in
    bgim = BGS[panel]
    dx = int(48 + 30 * math.sin(tsec * .22) + 22 * prog)   # slow pan, no resize
    dy = int(27 + 12 * math.sin(tsec * .35))
    frame = bgim.crop((dx, dy, dx + W, dy + H)).copy()
    if kind in ("cold", "ghost") and (fr // 3) % 19 == 0:
        frame = ImageEnhance.Brightness(frame).enhance(0.8)   # light flicker
    amp = LS[line].amp_at(tsec - starts[line]) if line is not None else 0.0
    mouth = LS[line].mouth_at(tsec - starts[line]) if line is not None else Mouth()
    tilt, bob, turn = head_motion(tsec, amp, intensity=1.15 if kind == "shock" else 1.0)
    shake = int(4 * math.sin(tsec * 34)) if kind == "shock" and amp > .25 else 0
    if kind == "cold":
        center(ImageDraw.Draw(frame), "MIDNIGHT HORROR STUDIOS", 92, 54)
        center(ImageDraw.Draw(frame), "NIGHTFALL WARD 7", 168, 40, (255, 214, 160))
    elif kind == "meera":
        close = local > 1.9   # cut to close-up mid-line
        place(frame, "ramesh", Pose(expression="grim", blink=blink_at(tsec, 1.7),
              look_x=-.7, bob=5 * math.sin(tsec * 1.8), phase=tsec), 1500, 960, dim=.7)
        place(frame, "meera", Pose(mouth=mouth, expression="fear" if not close else "shock",
              blink=blink_at(tsec), head_tilt=tilt + 2 + 2 * math.sin(tsec * 2.6),
              head_turn=turn + .3 * math.sin(tsec * 1.4), look_x=.55, look_y=-.2,
              arm_raise=.45 + .35 * amp + .12 * math.sin(tsec * 5.2), bob=bob, phase=tsec),
              (700 if close else 620) + shake + int(14 * math.sin(tsec * 2.2)),
              int((1280 if close else 1150) * push))
    elif kind == "ramesh":
        close = local > 2.2
        place(frame, "meera", Pose(expression="fear", blink=blink_at(tsec, .9),
              look_x=.7, bob=5 * math.sin(tsec * 2.1), phase=tsec), 420, 960, dim=.7)
        place(frame, "ramesh", Pose(mouth=mouth, expression="warn" if not close else "grim",
              blink=blink_at(tsec, 2.2), head_tilt=tilt - 1.5 + 1.6 * math.sin(tsec * 2.9),
              head_turn=turn - .25 * math.sin(tsec * 1.6), look_x=-.55,
              arm_raise=.82 + .16 * amp + .07 * math.sin(tsec * 4.6), bob=bob, phase=tsec),
              (1220 if close else 1280) + int(12 * math.sin(tsec * 2.0)),
              int((1280 if close else 1150) * push))
    elif kind == "shock":
        close = local > 2.7
        place(frame, "meera", Pose(mouth=mouth, expression="fear" if local < 1.4 else "shock",
              blink=blink_at(tsec, .4), head_tilt=tilt + 3.5 + 2.4 * math.sin(tsec * 3.4),
              head_turn=turn * .6 + .3 * math.sin(tsec * 2.1), look_x=-.15, look_y=.25,
              arm_raise=.75 + .25 * amp + .1 * math.sin(tsec * 6.0), bob=bob, phase=tsec),
              (960 if close else 840) + shake, int((1420 if close else 1260) * push))
        d = ImageDraw.Draw(frame, "RGBA")  # sweat drops
        for k in range(4):
            sx, sy = 640 + k * 150, 240 + ((fr * 11 + k * 90) % 300)
            d.ellipse([sx - 8, sy - 13, sx + 8, sy + 15], fill=(195, 228, 255, 215))
    elif kind == "both":
        run = abs(math.sin(tsec * 9.5)) * 30
        dash = int(190 * prog)   # both run toward camera-right
        place(frame, "ramesh", Pose(mouth=mouth, expression="shock", blink=blink_at(tsec, 1.1),
              head_tilt=-3 + 2 * math.sin(tsec * 9.5), look_x=.6, arm_raise=1.0,
              bob=-run, phase=tsec), 560 + dash, int(1120 + 90 * prog))
        place(frame, "meera", Pose(mouth=Mouth(.85, .8, 0, .5), expression="shock",
              blink=blink_at(tsec, .2), head_tilt=4 + 2 * math.cos(tsec * 9.5), look_x=.5,
              arm_raise=.7 + .2 * math.sin(tsec * 9.5),
              bob=-abs(math.cos(tsec * 9.5)) * 30, phase=tsec), 1220 + dash, int(1120 + 90 * prog))
    elif kind == "ghost":
        place(frame, "ghost", Pose(mouth=mouth, head_tilt=5 + 4 * math.sin(tsec * .8),
              sway=34 * math.sin(tsec * 1.25), bob=12 * math.sin(tsec * 1.6),
              phase=tsec), 960 + int(40 * math.sin(tsec * .9)),
              int(1080 + 330 * prog), base=H + 10)   # ghost approaches camera
    elif kind == "end":
        place(frame, "meera", Pose(expression="grim", blink=blink_at(tsec), bob=4 * math.sin(tsec * 2),
              phase=tsec), 520, 940, dim=.85)
        place(frame, "ramesh", Pose(expression="grim", blink=blink_at(tsec, 1.4),
              bob=4 * math.cos(tsec * 2), phase=tsec), 1400, 940, dim=.85)
        d = ImageDraw.Draw(frame)
        center(d, "EPISODE 1", 104, 62); center(d, "NIGHTFALL WARD 7", 186, 92)
        center(d, "Ghanti baje... to jawab mat dena.", 312, 46, (255, 214, 160))
    # VFX: dramatic sky/moon, red magic smoke, diya embers, dust, lightning
    if kind in ("cold", "ghost", "end"):
        vfx.dramatic_sky(frame, tsec)
    if kind == "ghost":
        vfx.red_smoke(frame, tsec, cx=960, strength=1.25); vfx.lightning(frame, tsec)
    elif kind == "cold":
        vfx.red_smoke(frame, tsec, cx=960, strength=.55)
    elif kind == "shock":
        vfx.red_smoke(frame, tsec, cx=1500, strength=.4)
    vfx.diya_embers(frame, tsec); vfx.dust(frame, tsec)
    # fog, vignette, grain
    fx = int((tsec * 42) % W)
    frame.paste(fog, (fx - W, H - 300), fog); frame.paste(fog, (fx, H - 300), fog)
    if kind == "ghost":
        frame.paste(fog, (int(-fx * .6), H - 430), fog)
    if line is not None and starts[line] <= tsec <= starts[line] + LS[line].duration + .25:
        subtitle(ImageDraw.Draw(frame, "RGBA"), LINES[line])
    if tsec < .7 or tsec > TOTAL - 1.0:
        a = tsec / .7 if tsec < .7 else max(0, (TOTAL - tsec) / 1.0)
        frame = ImageEnhance.Brightness(frame).enhance(min(1, a))
    proc.stdin.write(frame.tobytes())  # film grain via ffmpeg noise filter
    if fr % 120 == 0:
        print(f"frame {fr}/{nframes} {time.time()-T0:.0f}s", flush=True)
proc.stdin.close(); proc.wait()
print(f"video done {time.time()-T0:.1f}s")

# ---- audio: sparse score, no beat; ducked drone, bansuri-ish, bell, rain ----
N = int(TOTAL * SR); mix = np.zeros(N)
def add(sig, at, vol=1.0):
    s = int(at * SR); e = min(N, s + len(sig))
    if 0 <= s < N: mix[s:e] += sig[:e - s] * vol
def tone(f, dd, vol=1.0, decay=3.0):
    x = np.arange(int(dd * SR)) / SR
    return vol * np.sin(2 * np.pi * f * x) * np.exp(-decay * x)
def bansuri(f, dd=2.4):
    x = np.arange(int(dd * SR)) / SR
    vib = 1 + 0.006 * np.sin(2 * np.pi * 5.2 * x) * np.minimum(1, x * 2)
    env = (1 - np.exp(-9 * x)) * np.exp(-1.15 * x)
    return env * (np.sin(2 * np.pi * f * vib * x) * .55 +
                  np.sin(4 * np.pi * f * vib * x) * .14 +
                  np.random.default_rng(3).normal(0, .012, len(x)))  # breath
def bell(dd=2.8): return tone(1568, dd, .36, 2.0) + tone(2093, dd, .2, 2.8) + tone(3136, dd, .1, 3.8)
def sting(dd=1.7):
    x = np.arange(int(dd * SR)) / SR; env = np.exp(-2.4 * x) * (1 - np.exp(-70 * x))
    return env * (np.sin(2 * np.pi * 110 * x) + np.sin(2 * np.pi * 116.5 * x) +
                  np.sin(2 * np.pi * 466 * x) * .3) * .42
def payal():
    out = np.zeros(int(1.3 * SR))
    for k in range(7):
        s = int(k * .17 * SR); seg = tone(4200 + 300 * (k % 3), .18, .09, 18)
        out[s:s + len(seg)] += seg
    return out
x = np.arange(N) / SR
drone = (np.sin(2 * np.pi * 55 * x) * .45 + np.sin(2 * np.pi * 82.4 * x) * .26 +
         np.sin(2 * np.pi * 110 * x) * .16) * .09
env = np.ones(N)
for i in LINES: env[int(starts[i] * SR):int((starts[i] + LS[i].duration) * SR)] *= .32
for i in (8, 11): env[int((starts[i] - 1.0) * SR):int((starts[i] + .15) * SR)] = 0.0
env[:int(.6 * SR)] = 0; env[int((TOTAL - 1.6) * SR):] *= np.linspace(1, 0, N - int((TOTAL - 1.6) * SR))
env = np.convolve(env, np.ones(4410) / 4410, mode="same")
mix += drone * env
rain = np.convolve(np.random.default_rng(9).normal(0, 1, N), np.ones(240) / 240, mode="same")
mix += rain * .028 * env
for at, f in [(1.0, 293.7), (starts[3] - .9, 261.6), (starts[8] - 1.6, 220.0),
              (starts[11] - 1.7, 196.0), (TOTAL - 2.2, 293.7)]:
    add(bansuri(f), at, .5)
add(bell(), .65, .8); add(bell(), starts[2] - .8, .65)
add(payal(), starts[8] - 1.3, .8); add(sting(), starts[8] + LS[8].duration - 1.15, .85)
add(payal(), starts[11] - 1.5, .9); add(bell(), TOTAL - 1.9, .7)
for i in LINES:
    v = LS[i].samples * 1.18
    if i == 11:  # ghost echo
        e = np.zeros(len(v) + SR); e[:len(v)] += v
        e[int(.35 * SR):int(.35 * SR) + len(v)] += v * .42
        e[int(.7 * SR):int(.7 * SR) + len(v)] += v * .22; v = e * .95
    add(v, starts[i])
mix = np.tanh(mix * 1.05) * .9
with wave.open(f"{OUT}/final_mix.wav", "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f"{OUT}/video_nosound.mp4",
    "-i", f"{OUT}/final_mix.wav", "-map", "0:v", "-map", "1:a", "-c:v", "copy",
    "-c:a", "aac", "-b:a", "160k", "-t", f"{TOTAL:.3f}",
    f"{OUT}/nightfall-ward-7-rig-v2-test.mp4"], check=True)
print(f"done {TOTAL:.2f}s total render {time.time()-T0:.1f}s -> {OUT}/nightfall-ward-7-rig-v2-test.mp4")
