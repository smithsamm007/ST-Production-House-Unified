# ⛔ RIG ROUTE CLOSED — OWNER REJECTED 2026-12-21

Owner verdict on rig test clip: "very very bad". Do NOT use rigs for
episodes, do NOT promote rig quality, do NOT send rig clips as
professional animation. Provider `local-2d-rig` disabled in config.
Code retained only as rejected experiment history unless owner reopens.
True AI animated video (lip-sync/expression/emotional voice) is the path.

---

# JARVIS Drawn Character Rigs (Midnight Horror)

Layered 2D rigs replacing the rejected childish PIL prototype
(`~/workspace/stph/proof-rig/`). Zero cost, local, original art.
Style: Indian Shinkai Horror (midnight blue #0A0A1F, diya orange #FF6B00,
blood red #8B0000, fog grey, moonlight silver; Indian locations at
midnight; sparse bansuri/bell/rain score, no repetitive beat).
Reference grammar only (Indian illustrated story panels, red-saree figure,
diya light, magic red smoke, dramatic storm sky, cuts every few seconds)
— no copied art, characters, or story.

## Modules
- `characters.py` — Meera (braid + red tie, white uniform, cap with red
  stripe, stethoscope), Ramesh (khaki uniform, moustache, torch + keys),
  Ghost (red saree, gold-border pallu, hair-covered face). Layered
  back-hair → body → arms → neck → head (tilts as unit) → props.
  Adult proportions, cel shading, moonlight/diya rim light, tapered
  line work, expressions (neutral/fear/warn/shock/grim), parametric mouth.
- `lipsync.py` — envelope + phoneme-ish lip-sync: RMS + zero-crossing +
  spectral centroid/band energy → closed/MBP, teeth/S, round/O-U,
  wide/E-I, open/A mouths; held on twos, attack/release jaw smoothing.
  Blink scheduling + speech-driven head nod/tilt/turn.
- `vfx.py` — red magic smoke, diya embers, dust, blood moon + storm
  gradient, lightning.
- `render_test_clip.py` — 1080p test clip reusing proof-v6 Hindi voices
  (lines 02/03/08/09/11) and proof-v7 painted panels; sub-shot cuts
  every ~2-3 s (wide → close-up), expression changes mid-line, listener
  reactions, ghost approach, run shot, subtitles, sparse score.
- `test_rigs.py` — smoke tests (mouth/blink/expression pixel change,
  viseme variety per voice line).

## Run
```
cd ~/workspace/stph/production-engine
python3 rigs/test_rigs.py
python3 rigs/render_test_clip.py   # -> ~/workspace/stph/proof-rig-v2/
```

## Honest limits
This is drawn 2D rig animation (true per-frame character motion, mouth
sync, expression), not AI-video/photoreal animation and not yet at
broadcast anime quality: hands are simplified, body motion is
bust-level (no full walk cycle / leg animation), head turn is a
feature-shift fake, and backgrounds are painted panels with camera pan
rather than fully animated environments. It is a large step above the
childish prototype (adult proportions, shading, rim light, viseme
lip-sync) but owner approval of the test clip decides whether it meets
the bar or the project waits for AI-video capacity (~27 Dec probe).
