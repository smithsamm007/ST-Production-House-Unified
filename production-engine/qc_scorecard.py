#!/usr/bin/env python3
"""QC scorecard automation for STPH / Midnight Horror (zero-cost, local ffmpeg).

Scores a rendered episode on: lip-sync readiness, continuity, BGM,
subtitles, audio levels, black frames. Pure scoring functions are unit
tested without ffmpeg; `probe_video` shells out to ffprobe/ffmpeg when a
real file is given. This is a gate aid, NOT a substitute for owner QC:
lip-sync/continuity/BGM scores are proxies (script markers, panel hashes,
silence/loudness dynamics) and are labelled as such in the report.
"""
import argparse, hashlib, json, os, re, subprocess, sys

WEIGHTS = {"lip_sync": 0.25, "continuity": 0.20, "bgm": 0.15,
           "subtitles": 0.15, "audio_levels": 0.15, "black_frames": 0.10}
PASS, WARN = 80, 60  # overall gate thresholds (0-100)


def _clamp(x): return max(0.0, min(100.0, float(x)))


# ---------- subtitles ----------
_TS = re.compile(r"(\d+):(\d\d):(\d\d)[.,](\d{3})")

def _ts(s):
    m = _TS.search(s); 
    return int(m.group(1))*3600+int(m.group(2))*60+int(m.group(3))+int(m.group(4))/1000 if m else None

def parse_subtitles(text):
    """Parse SRT / WebVTT / ASS Dialogue lines -> [(start,end,text)]."""
    cues = []
    if "Dialogue:" in text:  # ASS (field order from Format: line)
        fmt = ["Layer","Start","End","Style","Name","MarginL","MarginR","MarginV","Effect","Text"]
        for line in text.splitlines():
            if line.startswith("Format:") and "Start" in line:
                fmt = [f.strip() for f in line[7:].split(",")]
            if line.startswith("Dialogue:"):
                p = line[9:].strip().split(",", len(fmt)-1)
                if len(p) == len(fmt):
                    p = [p[fmt.index(k)] if k in fmt else "" for k in
                         ["Layer","Start","End","Style","Name","MarginL","MarginR","MarginV","Effect","Text"]]
                    s, e = _ts(p[1].strip()+".000" if "." not in p[1] else p[1]), _ts(p[2].strip()+".000" if "." not in p[2] else p[2])
                    # ASS times are H:MM:SS.cc -> normalise centiseconds
                    def ass(t):
                        m = re.match(r"(\d+):(\d\d):(\d\d)\.(\d\d)", t.strip())
                        return int(m.group(1))*3600+int(m.group(2))*60+int(m.group(3))+int(m.group(4))/100 if m else None
                    s, e = ass(p[1]), ass(p[2])
                    if s is not None and e is not None:
                        cues.append((s, e, re.sub(r"\{[^}]*\}", "", p[9]).strip()))
        return sorted(cues)
    blocks = re.split(r"\n\s*\n", text.replace("\r\n", "\n"))
    for b in blocks:
        lines = [l for l in b.splitlines() if l.strip()]
        for i, l in enumerate(lines):
            if "-->" in l:
                a, _, z = l.partition("-->")
                s, e = _ts(a), _ts(z)
                txt = " ".join(lines[i+1:]).strip()
                if s is not None and e is not None and txt:
                    cues.append((s, e, re.sub(r"<[^>]+>", "", txt)))
                break
    return sorted(cues)


def score_subtitles(cues, duration=None):
    if not cues:
        return 0.0, ["no subtitle cues found"]
    issues, fast, overlaps, long_lines = [], 0, 0, 0
    covered = 0.0
    for i, (s, e, t) in enumerate(cues):
        dur = max(e - s, 0.01); covered += dur
        if len(t) / dur > 20: fast += 1          # >20 chars/sec unreadable
        if len(t) > 84: long_lines += 1          # >2 lines of 42
        if i and s < cues[i-1][1]: overlaps += 1
        if e <= s: issues.append(f"cue {i} end<=start")
    score = 100 - 40*fast/len(cues) - 30*overlaps/len(cues) - 20*long_lines/len(cues)
    if duration:
        cov = covered / duration
        if cov < 0.35: score -= 25; issues.append(f"low subtitle coverage {cov:.0%}")
        elif cov > 0.98: score -= 10; issues.append("subtitles cover ~100% (no breathing room)")
    if fast: issues.append(f"{fast} cues >20 chars/sec")
    if overlaps: issues.append(f"{overlaps} overlapping cues")
    if long_lines: issues.append(f"{long_lines} cues >84 chars")
    return _clamp(score), issues


# ---------- script: lip-sync + continuity proxies ----------
SPEAKERS = ("NARRATOR", "MEERA", "RAMESH", "GHOST")
LOCK_TOKENS = {  # continuity locks from Episode 1 package / V9 sheet
    "meera": ["braid", "red hair tie", "nurse uniform", "stethoscope"],
    "ramesh": ["khaki uniform", "moustache", "torch", "keys"],
    "ghost": ["red saree", "hair covering", "bare feet"],
}

def score_script(text):
    """Lip-sync proxy: speaking close-ups flagged + line length speakable
    (~2.2 words/sec Hindi delivery). Continuity proxy: lock tokens present,
    no bright-daylight / doom-beat violations."""
    issues = []
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    dialogue = [l for l in lines if re.match(r"(\*\*)?(NARRATOR|MEERA|RAMESH|GHOST)(\*\*)?\s*:", l, re.I)]
    if not dialogue:
        return 0.0, 0.0, ["no SPEAKER: dialogue lines found"]
    closeups = len(re.findall(r"close-?up|lip-?sync|ECU", text, re.I))
    ratio = closeups / max(len(dialogue), 1)
    lip = 100 if ratio >= 0.25 else 40 + 240*ratio  # >=1 flagged CU per 4 lines = full
    if ratio < 0.25: issues.append(f"only {closeups} lip-sync/close-up flags for {len(dialogue)} dialogue lines")
    long_lines = sum(1 for l in dialogue if len(l.split()) > 45)
    if long_lines: lip -= 30*long_lines/len(dialogue); issues.append(f"{long_lines} dialogue lines >45 words (breath/lip-sync risk)")
    low = text.lower(); cont, present = 0.0, 0
    for who, toks in LOCK_TOKENS.items():
        if who in low:
            present += 1
            hit = sum(1 for t in toks if t in low)
            cont += 100*hit/len(toks)
            if hit < len(toks): issues.append(f"{who} continuity tokens {hit}/{len(toks)}")
    cont = cont/present if present else 0.0
    for bad, why in [("bright daylight", "style lock: no bright daylight"),
                     ("doom doom", "BGM lock: no repetitive doom beat"),
                     ("doom-doom", "BGM lock: no repetitive doom beat")]:
        # a ban mention ("no doom-doom") is compliance, not violation
        for m in re.finditer(re.escape(bad), low):
            ctx = low[max(0, m.start()-60):m.start()]
            if not re.search(r"\b(no|never|ban|avoid|reject|hard reject)\b", ctx):
                cont -= 20; issues.append(f"violation: {why}"); break
    return _clamp(lip), _clamp(cont), issues


def panel_hashes(paths):
    out = {}
    for p in paths:
        if os.path.exists(p):
            with open(p, "rb") as fh: out[p] = hashlib.sha256(fh.read()).hexdigest()[:16]
    return out

def score_panel_reuse(hashes):
    """Duplicate keyframe files = slideshow/continuity risk."""
    if not hashes: return 50.0, ["no panels supplied; reuse unchecked"]
    vals = list(hashes.values()); dup = len(vals) - len(set(vals))
    return _clamp(100 - 25*dup), ([f"{dup} duplicate panel file(s)"] if dup else [])


# ---------- audio / BGM / black frames (from ffmpeg stats) ----------
def score_audio(mean_db=None, max_db=None, silence_ratio=None):
    if mean_db is None: return 0.0, ["no audio stats"]
    issues, score = [], 100.0
    if max_db is not None and max_db > -1.0: score -= 40; issues.append(f"clipping risk: max {max_db} dB")
    if mean_db < -32: score -= 30; issues.append(f"too quiet: mean {mean_db} dB")
    elif mean_db > -12: score -= 25; issues.append(f"too loud/hot: mean {mean_db} dB")
    if silence_ratio is not None and silence_ratio > 0.35:
        score -= 20; issues.append(f"silence {silence_ratio:.0%} of runtime")
    return _clamp(score), issues

def score_bgm(silence_ratio=None, loudness_range=None):
    """Proxy only: sparse score = audible dynamics + real silences before
    scares; flat loudness + no silence suggests repetitive beat bed."""
    if silence_ratio is None and loudness_range is None:
        return 50.0, ["BGM unchecked (no dynamics data) — human listen required"]
    issues, score = [], 100.0
    if silence_ratio is not None and silence_ratio < 0.02:
        score -= 35; issues.append("almost no silence — BGM bed may be continuous/repetitive")
    if loudness_range is not None and loudness_range < 4:
        score -= 35; issues.append(f"flat loudness range {loudness_range} LU — repetitive-beat risk")
    return _clamp(score), issues

def score_black_frames(black_seconds=0.0, duration=None, longest=0.0):
    if not duration: return 50.0, ["duration unknown; black frames unchecked"]
    ratio = black_seconds/duration; issues, score = [], 100.0
    if ratio > 0.02: score -= min(60, ratio*1000); issues.append(f"black {black_seconds:.1f}s ({ratio:.1%})")
    if longest > 2.0: score -= 25; issues.append(f"longest black stretch {longest:.1f}s")
    return _clamp(score), issues


def overall(scores):
    total = sum(WEIGHTS[k]*scores.get(k, 0) for k in WEIGHTS)
    gate = "PASS" if total >= PASS else ("WARN" if total >= WARN else "FAIL")
    # hard fails: any single dimension at 0 blocks publish regardless
    if any(scores.get(k, 0) == 0 for k in WEIGHTS): gate = "FAIL"
    return round(total, 1), gate


# ---------- ffmpeg probing ----------
def _run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=600)

def probe_video(path):
    info = {"path": path}
    r = _run(["ffprobe", "-v", "error", "-show_entries",
              "format=duration:stream=codec_type,width,height,r_frame_rate",
              "-of", "json", path])
    try:
        d = json.loads(r.stdout); info["duration"] = float(d["format"]["duration"])
        info["streams"] = d.get("streams", [])
    except Exception:
        info["duration"] = None
    # blackdetect + volumedetect + silencedetect in one pass
    r = _run(["ffmpeg", "-i", path, "-vf", "blackdetect=d=0.5:pix_th=0.10",
              "-af", "volumedetect,silencedetect=noise=-45dB:d=1.5",
              "-f", "null", "-"])
    err = r.stderr
    blacks = [(float(a), float(b)) for a, b in
              re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", err)]
    info["black_seconds"] = round(sum(b-a for a, b in blacks), 2)
    info["black_longest"] = round(max((b-a for a, b in blacks), default=0.0), 2)
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", err)
    x = re.search(r"max_volume:\s*(-?[\d.]+) dB", err)
    info["mean_db"] = float(m.group(1)) if m else None
    info["max_db"] = float(x.group(1)) if x else None
    sil = [float(v) for v in re.findall(r"silence_duration:\s*([\d.]+)", err)]
    info["silence_seconds"] = round(sum(sil), 2)
    if info["duration"]:
        info["silence_ratio"] = round(info["silence_seconds"]/info["duration"], 4)
    return info


def build_report(video=None, subs_text=None, script_text=None, panels=()):
    scores, issues = {}, {}
    probe = probe_video(video) if video else {}
    dur = probe.get("duration")
    if script_text:
        lip, cont, iss = score_script(script_text)
        scores["lip_sync"], scores["continuity"] = lip, cont; issues["script"] = iss
    else:
        scores["lip_sync"] = scores["continuity"] = 0.0
        issues["script"] = ["no script supplied"]
    if panels:
        s, iss = score_panel_reuse(panel_hashes(panels))
        scores["continuity"] = round((scores["continuity"]+s)/2, 1); issues["panels"] = iss
    cues = parse_subtitles(subs_text) if subs_text else []
    scores["subtitles"], issues["subtitles"] = score_subtitles(cues, dur)
    scores["audio_levels"], issues["audio"] = score_audio(
        probe.get("mean_db"), probe.get("max_db"), probe.get("silence_ratio"))
    scores["bgm"], issues["bgm"] = score_bgm(probe.get("silence_ratio"))
    scores["black_frames"], issues["black_frames"] = score_black_frames(
        probe.get("black_seconds", 0.0), dur, probe.get("black_longest", 0.0))
    total, gate = overall(scores)
    return {"scores": {k: round(v, 1) for k, v in scores.items()},
            "weights": WEIGHTS, "overall": total, "gate": gate,
            "issues": {k: v for k, v in issues.items() if v},
            "probe": probe, "subtitle_cues": len(cues),
            "note": "lip-sync/continuity/BGM are proxies; owner human QC still required before publish."}


def main(argv=None):
    ap = argparse.ArgumentParser(description="STPH QC scorecard")
    ap.add_argument("--video"); ap.add_argument("--subs"); ap.add_argument("--script")
    ap.add_argument("--panels", nargs="*", default=[]); ap.add_argument("--out")
    a = ap.parse_args(argv)
    def read(p):
        if not p: return None
        with open(p, encoding="utf-8", errors="ignore") as fh: return fh.read()
    rep = build_report(a.video, read(a.subs), read(a.script), a.panels)
    txt = json.dumps(rep, indent=1)
    if a.out:
        with open(a.out, "w") as fh: fh.write(txt)
    print(txt)
    return 0 if rep["gate"] != "FAIL" else 1

if __name__ == "__main__":
    sys.exit(main())
