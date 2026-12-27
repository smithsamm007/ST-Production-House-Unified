#!/usr/bin/env python3
"""Episode 1 hero shot-bank tracker: math, previz scenes, QC wiring.

No generation here. Owner generates Flow clips (manual connection),
sends them in chat; Dr.Doom QCs, banks, assembles. Flow output stays
proof/private until watermark/commercial licence gate clears.
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "config", "episode1_shot_bank.json")

def hero_clips(runtime_min, hero_share_percent, clip_seconds=4, retry_percent=0):
    clips = math.ceil(runtime_min * 60 * hero_share_percent / 100 / clip_seconds)
    return math.ceil(clips * (100 + retry_percent) / 100)

def flow_days(clips, clips_per_day=4):
    return math.ceil(clips / clips_per_day)

def load(path=CONFIG):
    with open(path) as f:
        return json.load(f)

def shot_economy(bank=None):
    """Measured redesign: screen seconds by class -> generated clips.

    Hero is fixed by the beat classification (40 lip-sync punchlines),
    not by a runtime-share assumption. Non-hero generated counts assume
    bench clip lengths in assumptions; 4s-only bench = 300 generated.
    """
    bank = bank or load()
    eco = bank["shot_economy"]
    bench = bank["assumptions"]["bench_clip_seconds_assumed"]
    gen = {"hero_speaking": eco["screen_seconds"]["hero_speaking"] // bank["assumptions"]["clip_seconds"]}
    for cls, secs in bench.items():
        gen[cls] = math.ceil(eco["screen_seconds"][cls] / secs)
    gen["total"] = sum(gen.values())
    gen["non_hero_bench"] = gen["total"] - gen["hero_speaking"]
    return gen

def summary(bank=None):
    bank = bank or load()
    a = bank["assumptions"]
    gen = shot_economy(bank)
    target = gen["hero_speaking"]
    with_retries = math.ceil(target * (100 + a["retry_allowance_percent"]) / 100)
    banked = [s for s in bank["shots"] if s["status"] == "banked"]
    planned = [s for s in bank["shots"] if s["status"] != "banked"]
    banked_hero = [s for s in banked if s.get("class") == "hero_speaking"]
    planned_hero = [s for s in planned if s.get("class") == "hero_speaking"]
    return {
        "target_hero_clips": target,
        "target_with_retries": with_retries,
        "flow_only_days": flow_days(target, a["flow_clips_per_day"]),
        "flow_only_days_with_retries": flow_days(with_retries, a["flow_clips_per_day"]),
        "banked": len(banked),
        "banked_hero": len(banked_hero),
        "planned_next": len(planned),
        "planned_hero": len(planned_hero),
        "remaining_hero_after_planned": target - len(banked_hero) - len(planned_hero),
        "generated_clips_total": gen["total"],
        "generated_non_hero_bench": gen["non_hero_bench"],
        "weekly_need_3eps": target * 3,
        "flow_weekly_max": a["flow_clips_per_day"] * 7,
        "scenes": len(bank["scenes"]),
    }

def validate(bank=None):
    bank = bank or load()
    s = summary(bank)
    errors = []
    for key in ("target_hero_clips", "target_with_retries", "flow_only_days",
                "flow_only_days_with_retries"):
        if bank[key] != s[key]:
            errors.append(f"{key}: config {bank[key]} != computed {s[key]}")
    eco = bank["shot_economy"]
    if sum(eco["screen_seconds"].values()) != eco["runtime_seconds"]:
        errors.append("shot economy screen seconds must sum to runtime")
    if eco["generated_clips"] != {**shot_economy(bank)}:
        errors.append(f"generated_clips config != computed {shot_economy(bank)}")
    if s["weekly_need_3eps"] <= s["flow_weekly_max"]:
        errors.append("cadence check broken: Flow-only must be impossible")
    ids = [x["id"] for x in bank["shots"]]
    if ids != sorted(set(ids)):
        errors.append("shot ids must be unique and ordered")
    if "never remove watermark" not in bank["licence_gate"]:
        errors.append("licence gate must forbid watermark removal")
    return errors

if __name__ == "__main__":
    errs = validate()
    print(json.dumps(summary(), indent=1))
    print("shot bank:", "VALID" if not errs else errs)
    sys.exit(1 if errs else 0)
