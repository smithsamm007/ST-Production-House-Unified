#!/usr/bin/env python3
"""Benchmark render_optimizer against the proof-v10 PIL pipeline.

Renders the first 60 s of Nightfall Ward 7 (same shots/subtitles/camera
moves/audio as proof-v10/build_v10.py, truncated at 60 s) with the fast
path at the `final` profile (1920x1080, crf 20, veryfast -- identical
encoder settings to build_v10) and, if given --before, compares QC frames
at identical timestamps (mean abs pixel diff + PSNR via ffmpeg).

The baseline itself is build_v10.py with only output path / duration /
frame count changed to 60 s; it is NOT re-run here (it takes ~10-20 min).
Pass its wall time with --before-seconds to get the speedup ratio.

Usage:
  python3 benchmark_render.py --root ~/workspace/stph \
      --out /tmp/stph-render-bench/after-60s.mp4 \
      --cache-dir /tmp/stph-render-bench/cache \
      --before /tmp/stph-render-bench/before-60s.mp4 --before-seconds 600
"""
import argparse
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import render_optimizer as ro

# (start, end, image-key, camera, subtitle, title, flicker) -- build_v10 TL,
# camera tuples translated from its camera_params() modes.
def v10_shots(root, seconds=60.0):
    S = os.path.join(root, "proof-v9/shots")
    P = os.path.join(root, "proof-v7/panels")
    img = {
        "wide": f"{P}/p01.webp", "door": f"{P}/p05.webp",
        "corridor": f"{P}/p02.webp",
        "profile": f"{S}/media-generation-professional-cinematic-anime-f-0-8fe2cc2d-9109-40eb-a981-db259adc6898.webp",
        "ots": f"{S}/media-generation-professional-cinematic-anime-f-0-ee95372c-8be3-4275-952b-08dac74b9a00.webp",
        "bed": f"{P}/p06.webp", "ecg": f"{P}/p07.webp",
        "register": f"{P}/p08.webp",
    }
    C = ro.CameraMove
    tl = [
        (0.0, 4.0, "wide", C(1.02, 1.12, 0.5, 0.5, 0.48, 0.48),
         "MIDNIGHT HORROR STUDIOS", True, False),
        (4.0, 9.98, "wide", C(1.12, 1.28),
         "Har hospital mein ek ward hota hai... jahan koi nahi jata.", False, False),
        (9.98, 20.24, "door", C(1.05, 1.25, 0.62, 0.62, 0.55, 0.55),
         "Ward number saat. Bees saal se band. Taala laga hai... lekin ghanti aaj bhi bajti hai.", False, False),
        (20.24, 26.35, "profile", C(1.18, 1.18, 0.42, 0.52, 0.46, 0.46, breathing=True),
         "Meera: Sir... andar se ghanti baji. Teen baar.", False, False),
        (26.35, 32.57, "ots", C(1.05, 1.19, 0.42, 0.42, 0.52, 0.52, breathing=True),
         "Ramesh: Meera... ghanti baje, to jawab mat dena. Yehi niyam hai.", False, True),
        (32.57, 40.0, "register", C(1.25, 1.45, 0.55, 0.55, 0.55, 0.55),
         "Jo jawab deta hai... uska naam register mein likh jata hai.", False, False),
        (40.0, 48.2, "bed", C(1.30, 1.15, 0.45, 0.45),
         "Meera: Bed khaali hai... lekin chaadar garam hai. Jaise koi abhi utha ho.", False, False),
        (48.2, 53.95, "ecg", C(1.15, 1.50, 0.55, 0.55, 0.45, 0.45, ease="punch"),
         "Ramesh: Monitor dekho... dhadkan hai. Mareez nahi hai!", False, False),
        (53.95, 62.7, "corridor", C(1.20, 1.20, 0.40, 0.60),
         "Bees saal pehle, ek mareez ka naam discharge mein kabhi likha hi nahi gaya.", False, False),
    ]
    shots = []
    for start, end, key, cam, sub, title, flicker in tl:
        if start >= seconds:
            break
        shots.append(ro.Shot(
            image=img[key], duration=min(end, seconds) - start, subtitle=sub,
            title=title, camera=cam, flicker=flicker,
            fade_in=1.2 if start == 0 else 0.0))
    return shots


def frame_diff(before, after, times, workdir):
    """Mean abs diff per QC timestamp (same frames both renders)."""
    import numpy as np
    from PIL import Image
    fb = ro.extract_qc_frames(before, times, os.path.join(workdir, "qc-before"))
    fa = ro.extract_qc_frames(after, times, os.path.join(workdir, "qc-after"))
    rows = []
    for t, pb, pa in zip(times, fb, fa):
        a = np.asarray(Image.open(pb).convert("RGB")).astype(np.int16)
        b = np.asarray(Image.open(pa).convert("RGB")).astype(np.int16)
        rows.append({"t": t, "mean_abs_diff": round(float(np.abs(a - b).mean()), 2),
                     "before": pb, "after": pa})
    return rows


def psnr(before, after):
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", after, "-i", before,
                        "-lavfi", "psnr", "-f", "null", "-"],
                       capture_output=True, text=True)
    lines = [ln.strip() for ln in r.stderr.splitlines() if "PSNR" in ln]
    return lines[-1] if lines else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.expanduser("~/workspace/stph"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache-dir", required=True)
    ap.add_argument("--profile", default="final", choices=sorted(ro.PROFILES))
    ap.add_argument("--seconds", type=float, default=60.0)
    ap.add_argument("--before")
    ap.add_argument("--before-seconds", type=float)
    ap.add_argument("--workers", type=int)
    args = ap.parse_args()
    shots = v10_shots(args.root, args.seconds)
    audio = os.path.join(args.root, "proof-v8/final_mix.wav")
    report = ro.render(shots, args.out, ro.PROFILES[args.profile],
                       cache_dir=args.cache_dir, audio=audio,
                       workers=args.workers)
    if args.before_seconds:
        report["before_wall_s"] = args.before_seconds
        report["speedup_x"] = round(args.before_seconds / report["total_wall_s"], 2)
    if args.before:
        times = [2, 6, 15, 23, 29, 36, 44, 51, 58]
        report["qc_frames"] = frame_diff(
            args.before, args.out, times,
            os.path.dirname(os.path.abspath(args.out)))
        report["psnr_line"] = psnr(args.before, args.out)
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
