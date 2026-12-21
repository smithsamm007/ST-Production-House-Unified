#!/usr/bin/env python3
"""Fast render path for STPH/JARVIS keyframe-animation episodes.

Why this exists (profiled 2026-12-21, proof-v10/build_v10.py, 72 frames
sampled across the first 60 s, cProfile):
  * PIL ``Image.resize`` (LANCZOS) = 26.8 s of 58.8 s sampled wall time.
    The old loop resized BOTH a blurred background layer and the foreground
    to 1920x1080 on every frame (2 full-frame LANCZOS resizes/frame).
  * numpy float grade + grain + clip (astype/clip/integers) ~= 10 s.
  * composite/paste (masked bg/fg blend, fog) ~= 7.6 s.
  * subtitle redrawn every frame (incl. re-loading the TTF every frame),
    full-frame alpha-composite for the mouth pulse, rawvideo pipe at
    ~149 MB/s into x264.  Single-threaded Python was the bottleneck,
    not x264.

This module moves every per-frame operation into ffmpeg's C filters and
renders shots as independent, cacheable segments:

  * camera move  : scale(eval=frame) + crop(x/y per frame) -- smooth
                   zoom/pan without zoompan's integer-step jitter and
                   without any Python per frame;
  * grade/grain/vignette/flicker/fades : colorchannelmixer / noise /
                   vignette / eq(eval=frame) / fade filters;
  * single decode  : `-loop 1` image inputs re-decode the still EVERY
                   frame (measured 10.4 s vs 1.7 s per 4 s of 1080p);
                   the loop filter + overlay=eof_action=repeat decode once.
                   RGB filters (colorchannelmixer/colorbalance/curves)
                   measured ~49 ms/frame; grade uses YUV-native eq instead.
  * fog + subtitle : rendered ONCE per shot/profile as PNG overlays
                   (PIL, cached on disk), composited by ffmpeg overlay.
                   The subtitle look (rounded box, stroke, wrapping)
                   matches build_v10 exactly because it is the same
                   drawing code, just executed once per shot not per frame;
  * parallelism  : segments render concurrently (subprocesses); x264
                   threads are budgeted per worker to avoid oversubscribing
                   a small/shared CPU quota;
  * caching      : each segment is keyed by a hash of (image bytes, shot
                   parameters, profile, module version).  Re-rendering an
                   episode after changing one shot/subtitle only re-renders
                   that segment; concat + audio mux are stream-copy / one
                   AAC encode;
  * profiles     : preview (854x480 ultrafast) for QC/approval loops,
                   draft (1280x720), final (1920x1080, crf 20 veryfast --
                   same encoder settings as proof-v10).

Honest limitations (unchanged quality gates):
  * This is still keyframe/still animation, NOT true animated acting or
    phoneme lip-sync.  The old mouth-pulse ellipse is not reproduced in
    the fast path; speaking close-ups that need it must be rendered by a
    dedicated segment renderer and dropped into the same segment cache.
  * The blurred-background/rounded-mask composite of build_v10 is replaced
    by a single full-frame crop + vignette (edges are sharper/brighter).
  * Output is never "publishable" by itself: owner approval, lip-sync,
    voice and subtitle QC gates in engine.py still apply.
  * Zero-cost/local only: no network, no signups, no publishing.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import dataclasses
import hashlib
import json
import os
import subprocess
import sys
import textwrap
import threading
import time

VERSION = "2"  # bump to invalidate segment cache when filter logic changes
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


# ---------------------------------------------------------------- profiles
@dataclasses.dataclass(frozen=True)
class RenderProfile:
    name: str
    width: int
    height: int
    fps: int = 24
    preset: str = "veryfast"
    crf: int = 20
    scale_flags: str = "bicubic"  # lanczos costs ~2x for little gain post-crop
    grain: int = 3
    workers: int = 2

    def __post_init__(self):
        if self.width % 2 or self.height % 2:
            raise ValueError("width/height must be even for yuv420p")
        if not (1 <= self.fps <= 60):
            raise ValueError("fps out of range")
        if not (0 <= self.crf <= 51):
            raise ValueError("crf out of range")


PROFILES = {
    # QC/approval loop: ~1/5 the pixels of final, ultrafast preset.
    "preview": RenderProfile("preview", 854, 480, preset="ultrafast", crf=28, scale_flags="bilinear"),
    "draft": RenderProfile("draft", 1280, 720, preset="veryfast", crf=23, scale_flags="bilinear"),
    # Same size/encoder settings as proof-v10 (1920x1080, veryfast, crf 20).
    "final": RenderProfile("final", 1920, 1080, preset="veryfast", crf=20),
    "final_quality": RenderProfile("final_quality", 1920, 1080,
                                   preset="medium", crf=18,
                                   scale_flags="lanczos"),
}


def cpu_budget():
    """Usable CPUs, respecting affinity (shared-cell quotas still apply
    externally; workers/threads are kept conservative for that reason)."""
    try:
        return max(1, len(os.sched_getaffinity(0)))
    except (AttributeError, OSError):
        return os.cpu_count() or 1


# ------------------------------------------------------------------- shots
@dataclasses.dataclass(frozen=True)
class CameraMove:
    zoom_start: float = 1.05
    zoom_end: float = 1.20
    cx_start: float = 0.5   # focal centre, fraction of frame width
    cx_end: float = 0.5
    cy_start: float = 0.5
    cy_end: float = 0.5
    rotation_end_deg: float = 0.0
    ease: str = "smooth"    # smooth | linear | punch (fast in, settle)
    breathing: bool = False  # subtle +/-0.6% zoom oscillation (close-ups)

    def __post_init__(self):
        if self.zoom_start < 1.0 or self.zoom_end < 1.0:
            raise ValueError("zoom must be >= 1.0 (crop cannot invent pixels)")
        if self.ease not in ("smooth", "linear", "punch"):
            raise ValueError(f"unknown ease {self.ease!r}")


@dataclasses.dataclass(frozen=True)
class Shot:
    image: str
    duration: float
    subtitle: str = ""
    title: bool = False
    camera: CameraMove = dataclasses.field(default_factory=CameraMove)
    flicker: bool = False
    fade_in: float = 0.0
    fade_out: float = 0.0

    def __post_init__(self):
        if self.duration <= 0:
            raise ValueError("shot duration must be > 0")


# ------------------------------------------------------- ffmpeg expressions
def _ease_expr(ease: str, dur: float) -> str:
    u = f"(t/{dur:.4f})"
    if ease == "linear":
        return u
    if ease == "punch":  # 1-exp(-6u), matches build_v10 insert_punch
        return f"(1-exp(-6*{u}))"
    return f"({u}*{u}*(3-2*{u}))"  # smoothstep, matches build_v10 ease()


def _lerp(a: float, b: float, e: str) -> str:
    if a == b:
        return f"{a:.5f}"
    return f"({a:.5f}+{b - a:.5f}*{e})"


def camera_filter(shot: Shot, profile: RenderProfile) -> str:
    """scale(eval=frame)+crop: per-frame zoom/pan in C, no zoompan jitter.

    The still is scaled to cover the output frame times zoom(t), then a
    fixed-size crop window follows the focal centre (cx, cy).  Commas
    inside expressions are backslash-escaped for the filtergraph parser.
    """
    cam, dur = shot.camera, shot.duration
    e = _ease_expr(cam.ease, dur)
    zoom = _lerp(cam.zoom_start, cam.zoom_end, e)
    if cam.breathing:
        zoom = f"({zoom}*(1+0.006*sin(2*PI*t/3.2)))"
    cx = _lerp(cam.cx_start, cam.cx_end, e)
    cy = _lerp(cam.cy_start, cam.cy_end, e)
    W, H = profile.width, profile.height
    cover = f"max({W}/iw\\,{H}/ih)"
    parts = [
        f"scale=w='ceil(iw*{cover}*{zoom}/2)*2'"
        f":h='ceil(ih*{cover}*{zoom}/2)*2'"
        f":eval=frame:flags={profile.scale_flags}",
        f"crop={W}:{H}"
        f":x='clip({cx}*in_w-{W // 2}\\,0\\,in_w-{W})'"
        f":y='clip({cy}*in_h-{H // 2}\\,0\\,in_h-{H})'",
    ]
    if cam.rotation_end_deg:
        rad = cam.rotation_end_deg * 3.141592653589793 / 180.0
        parts.append(f"rotate=a='{rad:.6f}*{e}':ow=iw:oh=ih:c=black")
    return ",".join(parts)


def grade_filters(shot: Shot, profile: RenderProfile) -> str:
    """Grade as YUV filters: contrast/saturation (approx. build_v10 R/B
    gain + muted style grading), luma grain, flicker, fades.  Vignette is
    baked into the static overlay PNG (see static_overlay_png)."""
    # eq is YUV-native and ~free; colorchannelmixer/colorbalance force an
    # RGB round-trip measured at ~49 ms/frame at 1080p -- do not re-add.
    parts = ["eq=contrast=1.05:saturation=0.95"]
    if profile.grain:
        parts.append(f"noise=c0s={profile.grain}:c0f=t")  # luma only, see above
    if shot.flicker:  # build_v10: every 11th block of 7 frames, -7% bright
        parts.append("eq=brightness='if(eq(mod(floor(n/7)\\,11)\\,0)\\,-0.03\\,0)'"
                     ":eval=frame")
    if shot.fade_in:
        parts.append(f"fade=t=in:st=0:d={shot.fade_in:.3f}")
    if shot.fade_out:
        st = max(0.0, shot.duration - shot.fade_out)
        parts.append(f"fade=t=out:st={st:.3f}:d={shot.fade_out:.3f}")
    return ",".join(parts)


# ------------------------------------------------- one-off PNG overlays
def _overlay_dir(cache_dir: str) -> str:
    d = os.path.join(cache_dir, "overlays")
    os.makedirs(d, exist_ok=True)
    return d


def static_overlay_png(shot: Shot, profile: RenderProfile, cache_dir: str) -> str:
    """Vignette + subtitle as ONE static overlay, rendered once per shot.

    build_v10 composited a vignette and redrew the subtitle on every frame;
    ffmpeg's vignette filter alone measured ~27 ms/frame at 1080p.  A single
    cached RGBA overlay (same ellipse/blur/alpha maths, same subtitle
    drawing) composited with overlay=eof_action=repeat replaces both.
    """
    key = hashlib.sha256(json.dumps(
        [shot.subtitle, shot.title, profile.width, profile.height, VERSION],
        sort_keys=True).encode()).hexdigest()[:20]
    path = os.path.join(_overlay_dir(cache_dir), f"static-{key}.png")
    if os.path.exists(path):
        return path
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    W, H = profile.width, profile.height
    s = W / 1920.0
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).ellipse([-W * 0.25, -H * 0.35, W * 1.25, H * 1.35], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(max(1, int(180 * s)))) \
             .point(lambda v: int(90 + v * 0.65))
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    arr[..., 3] = np.clip(255 - np.asarray(vig).astype(int), 0, 255).astype(np.uint8)
    im = Image.fromarray(arr, "RGBA")
    if shot.subtitle:
        d = ImageDraw.Draw(im, "RGBA")
        f = ImageFont.truetype(FONT, max(10, int((44 if shot.title else 46) * s)))
        lines = [shot.subtitle] if shot.title else textwrap.wrap(shot.subtitle, width=52)
        lh = int(58 * s)
        y = H - len(lines) * lh - int(46 * s)
        d.rounded_rectangle([W // 2 - int(820 * s), y - int(14 * s),
                             W // 2 + int(820 * s), H - int(24 * s)],
                            radius=max(2, int(18 * s)), fill=(0, 0, 0, 105))
        for ln in lines:
            tw = d.textlength(ln, font=f)
            d.text(((W - tw) / 2, y), ln, font=f, fill=(255, 255, 255),
                   stroke_width=max(1, int(3 * s)), stroke_fill=(0, 0, 0))
            y += lh
    tmp = path + f".tmp{os.getpid()}-{threading.get_ident()}"
    im.save(tmp, "PNG")
    os.replace(tmp, path)
    return path


def fog_png(profile: RenderProfile, cache_dir: str) -> str:
    """Drifting fog band, generated once per profile (seeded, as build_v10)."""
    path = os.path.join(_overlay_dir(cache_dir),
                        f"fog-{profile.width}x{profile.height}-v{VERSION}.png")
    if os.path.exists(path):
        return path
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    W, H = profile.width, profile.height
    s = W / 1920.0
    rng = np.random.default_rng(11)
    fog = Image.new("RGBA", (W + int(600 * s), int(300 * s)), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fog)
    for _ in range(110):
        x = int(rng.integers(-200 * s, W + 400 * s))
        y = int(rng.integers(80 * s, 280 * s))
        r = int(rng.integers(90 * s, 340 * s))
        fd.ellipse([x - r, y - r // 3, x + r, y + r // 3],
                   fill=(185, 205, 235, 16))
    fog = fog.filter(ImageFilter.GaussianBlur(max(1, int(30 * s))))
    tmp = path + f".tmp{os.getpid()}-{threading.get_ident()}"
    fog.save(tmp, "PNG")
    os.replace(tmp, path)
    return path


# ------------------------------------------------------------------ cache
def _file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def segment_key(shot: Shot, profile: RenderProfile) -> str:
    payload = {
        "version": VERSION,
        "image_sha256": _file_sha256(shot.image),
        "shot": dataclasses.asdict(shot),
        "profile": dataclasses.asdict(profile),
    }
    # image path itself must not bust the cache if the file moves
    payload["shot"].pop("image")
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:24]


def segment_command(shot, profile, out_path, cache_dir, threads=1):
    """ffmpeg argv for one video-only segment (audio muxed once at the end,
    so audio changes never invalidate video segments).

    Inputs are decoded ONCE: the still is repeated by the loop filter and
    overlays by overlay=eof_action=repeat.  The naive `-loop 1` image
    input re-decodes the WebP/PNG on every frame -- measured 10.4 s vs
    1.7 s for 4 s of 1080p camera move, the single biggest cost found.
    """
    dur = shot.duration
    fog = fog_png(profile, cache_dir)
    static = static_overlay_png(shot, profile, cache_dir)
    inputs = ["-i", shot.image, "-i", fog, "-i", static]
    s = profile.width / 1920.0
    graph = (
        f"[0:v]loop=loop=-1:size=1:start=0,fps={profile.fps},"
        f"trim=duration={dur:.4f},setpts=N/({profile.fps}*TB),"
        f"{camera_filter(shot, profile)},{grade_filters(shot, profile)}[base];"
        f"[base][1:v]overlay=x='-mod(t*{38 * s:.2f}\\,{600 * s:.1f})'"
        f":y={profile.height - int(270 * s)}:eof_action=repeat:format=auto[withfog];"
        f"[withfog][2:v]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[v]")
    return ["ffmpeg", "-y", "-v", "error", *inputs,
            "-filter_complex", graph, "-map", "[v]",
            "-frames:v", str(int(round(dur * profile.fps))),
            "-c:v", "libx264", "-preset", profile.preset,
            "-crf", str(profile.crf), "-pix_fmt", "yuv420p",
            "-threads", str(max(1, threads)),
            "-video_track_timescale", str(profile.fps * 1000),
            out_path]


def render_segment(shot, profile, cache_dir, threads=1):
    """Render (or reuse) one cached segment. Returns (path, cache_hit, secs)."""
    os.makedirs(cache_dir, exist_ok=True)
    key = segment_key(shot, profile)
    path = os.path.join(cache_dir, f"seg-{key}.mp4")
    if os.path.exists(path) and os.path.getsize(path) > 10240:
        return path, True, 0.0
    tmp = os.path.join(cache_dir, f".tmp-{key}-{os.getpid()}.mp4")
    t0 = time.perf_counter()
    try:
        subprocess.run(segment_command(shot, profile, tmp, cache_dir, threads),
                       check=True, capture_output=True, text=True)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    return path, False, time.perf_counter() - t0


# ------------------------------------------------------------------ render
def probe(path):
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries",
         "format=duration,size", "-show_entries",
         "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames",
         "-of", "json", path], text=True)
    return json.loads(out)


def render(shots, out_path, profile=PROFILES["final"], cache_dir=None,
           audio=None, workers=None):
    """Render shots -> out_path. Segments in parallel + cached; concat is
    stream-copy; audio (if given) is muxed/encoded exactly once."""
    if not shots:
        raise ValueError("no shots")
    cache_dir = cache_dir or os.path.join(
        os.path.dirname(os.path.abspath(out_path)), "render-cache")
    workers = workers or profile.workers
    workers = max(1, min(workers, len(shots), cpu_budget()))
    # parallel segments already use the cores; extra x264 threads only
    # oversubscribe a shared CPU quota
    threads = 1 if workers > 1 else min(4, cpu_budget())
    fog_png(profile, cache_dir)
    for sh in shots:
        static_overlay_png(sh, profile, cache_dir)
    t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        results = list(ex.map(
            lambda sh: render_segment(sh, profile, cache_dir, threads), shots))
    seg_secs = time.perf_counter() - t0

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    concat = os.path.join(cache_dir, f"concat-{os.getpid()}.txt")
    with open(concat, "w") as fh:
        for path, _, _ in results:
            fh.write(f"file '{os.path.abspath(path)}'\n")
    t1 = time.perf_counter()
    try:
        if audio:
            cmd = ["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0",
                   "-i", concat, "-i", audio, "-map", "0:v", "-map", "1:a",
                   "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                   "-t", f"{sum(sh.duration for sh in shots):.4f}",
                   "-avoid_negative_ts", "make_zero", out_path]
        else:
            cmd = ["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0",
                   "-i", concat, "-c", "copy",
                   "-avoid_negative_ts", "make_zero", out_path]
        subprocess.run(cmd, check=True, capture_output=True, text=True)
    finally:
        if os.path.exists(concat):
            os.remove(concat)
    total = time.perf_counter() - t0
    return {
        "out": out_path, "profile": profile.name,
        "width": profile.width, "height": profile.height, "fps": profile.fps,
        "shots": len(shots),
        "duration_s": round(sum(sh.duration for sh in shots), 3),
        "workers": workers, "x264_threads_per_worker": threads,
        "cache_hits": sum(1 for _, hit, _ in results if hit),
        "cache_misses": sum(1 for _, hit, _ in results if not hit),
        "segment_wall_s": round(seg_secs, 2),
        "mux_s": round(time.perf_counter() - t1, 2),
        "total_wall_s": round(total, 2),
        "segments": [{"path": p, "cache_hit": h, "render_s": round(s, 2)}
                     for p, h, s in results],
        "probe": probe(out_path),
        "publishable": False,
        "note": "keyframe animation fast path; owner/lip-sync/voice QC gates still apply",
    }


def extract_qc_frames(video, times, out_dir, prefix="f"):
    os.makedirs(out_dir, exist_ok=True)
    paths = []
    for t in times:
        p = os.path.join(out_dir, f"{prefix}{t:g}.jpg")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}",
                        "-i", video, "-frames:v", "1", "-q:v", "3", p],
                       check=True, capture_output=True, text=True)
        paths.append(p)
    return paths


def shots_from_manifest(path):
    with open(path) as fh:
        data = json.load(fh)
    shots = []
    for item in data["shots"]:
        cam = CameraMove(**item.pop("camera", {}))
        shots.append(Shot(camera=cam, **item))
    return shots, data.get("audio")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--manifest", required=True,
                    help='JSON {"shots":[{image,duration,subtitle,camera:{...}}],"audio":path}')
    ap.add_argument("--profile", default="final", choices=sorted(PROFILES))
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache-dir")
    ap.add_argument("--workers", type=int)
    args = ap.parse_args(argv)
    shots, audio = shots_from_manifest(args.manifest)
    report = render(shots, args.out, PROFILES[args.profile],
                    cache_dir=args.cache_dir, audio=audio, workers=args.workers)
    print(json.dumps(report, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
