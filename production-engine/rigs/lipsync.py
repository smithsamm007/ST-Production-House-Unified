#!/usr/bin/env python3
"""Envelope + phoneme-ish lip-sync engine (upgrade over amplitude-only).

Per video frame we measure RMS amplitude, zero-crossing rate and spectral
centroid / band energies of the voice. Those map to a parametric Mouth
(openness, width, roundness, teeth):
  silence / M-B-P closure -> lips shut      (low RMS)
  S/Z/T/D fricatives      -> teeth shown, narrow, small opening (high ZCR+centroid)
  O/U vowels              -> round lips      (low centroid, mid RMS)
  A vowels                -> wide open jaw   (high RMS, mid centroid)
  E/I vowels              -> wide, teeth      (high centroid, mid RMS)
Values are smoothed with attack/release so the jaw morphs instead of
popping, and held ~2 frames like hand-drawn 2D animation on twos.
Also provides blink scheduling and speech-driven head motion.
"""
import math, subprocess
import numpy as np
from .characters import Mouth

SR = 44100

def load_voice(path):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path,
        "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)

class LipSync:
    def __init__(self, path, fps=24):
        self.fps = fps
        x = load_voice(path)
        self.samples = x
        self.duration = len(x) / SR
        n = int(np.ceil(len(x) / (SR / fps)))
        rms = np.zeros(n); zcr = np.zeros(n); cent = np.zeros(n); hi = np.zeros(n)
        win = np.hanning(1024)
        for i in range(n):
            seg = x[int(i * SR / fps):int((i + 1) * SR / fps)]
            if len(seg) < 64:
                continue
            rms[i] = np.sqrt(np.mean(seg ** 2))
            zcr[i] = np.mean(np.abs(np.diff(np.sign(seg)))) / 2
            s = seg[:1024] * win[:len(seg[:1024])]
            mag = np.abs(np.fft.rfft(s, 2048))
            freqs = np.fft.rfftfreq(2048, 1 / SR)
            tot = mag.sum() or 1
            cent[i] = (freqs * mag).sum() / tot
            hi[i] = mag[freqs > 4000].sum() / tot
        p = np.percentile(rms[rms > 0], 95) if np.any(rms > 0) else 1
        self.amp = np.clip(np.convolve(rms / (p or 1), np.ones(3) / 3, mode="same"), 0, 1)
        self.zcr, self.cent, self.hi = zcr, cent, hi
        self._mouths = [self._classify(i) for i in range(n)]
        self._smooth()

    def _classify(self, i):
        a, z, c, h = self.amp[i], self.zcr[i], self.cent[i], self.hi[i]
        if a < 0.07:
            return Mouth(0.0, 0.5, 0.0, 0.0)
        if z > 0.16 and h > 0.22:            # fricative S/Z/sh
            return Mouth(0.22 + a * 0.2, 0.85, 0.0, 1.0)
        if c < 900 and a > 0.18:             # O/U rounded
            return Mouth(0.35 + a * 0.45, 0.28, 0.9, 0.0)
        if c > 2100:                         # E/I wide
            return Mouth(0.3 + a * 0.5, 0.95, 0.0, 0.7)
        return Mouth(min(1.0, 0.25 + a * 0.85), 0.55 + a * 0.25, 0.1, 0.25)  # A open

    def _smooth(self):
        # hold on twos, then attack/release smoothing (jaw physics)
        held = [self._mouths[(i // 2) * 2] for i in range(len(self._mouths))]
        out, cur = [], Mouth()
        for m in held:
            k = 0.62 if m.openness > cur.openness else 0.42
            cur = Mouth(*(getattr(cur, f) + (getattr(m, f) - getattr(cur, f)) * k
                          for f in ("openness", "width", "roundness", "teeth")))
            out.append(cur)
        self._mouths = out

    def mouth_at(self, t):
        i = int(t * self.fps)
        if 0 <= i < len(self._mouths):
            return self._mouths[i]
        return Mouth()

    def amp_at(self, t):
        i = int(t * self.fps)
        return float(self.amp[i]) if 0 <= i < len(self.amp) else 0.0

    def viseme_counts(self):
        from collections import Counter
        names = []
        for m in self._mouths:
            if m.openness < 0.06: names.append("closed/MBP")
            elif m.teeth > 0.8: names.append("teeth/S")
            elif m.roundness > 0.6: names.append("round/O-U")
            elif m.width > 0.85: names.append("wide/E-I")
            else: names.append("open/A")
        return dict(Counter(names))

def blink_at(t, seed=0.0):
    """Natural blink: ~every 3.4s, 120ms, faster when frightened via seed rate."""
    period = 3.4
    ph = (t + seed) % period
    if ph < 0.12:
        return math.sin(ph / 0.12 * math.pi)
    return 0.0

def head_motion(t, amp, base_tilt=0.0, intensity=1.0):
    """Speech nod + slow drift; returns (tilt_deg, bob_px, turn)."""
    nod = amp * 2.2 * intensity * math.sin(t * 9.0)
    tilt = base_tilt + 1.6 * math.sin(t * 0.9) * intensity + nod * 0.4
    bob = 5 * math.sin(t * 2.0) + amp * 9 * intensity
    turn = 0.35 * math.sin(t * 0.55) * intensity
    return tilt, bob, turn
