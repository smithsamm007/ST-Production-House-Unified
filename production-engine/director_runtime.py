#!/usr/bin/env python3
"""JARVIS complete AI Director runtime — ST Production House.

Unifies the already-built parts into one verifiable Director+team state:
HERMES (researcher/manager/publishing, 4-hour rule), ECC (engineering/QC),
19 replica departments, 9 worker roles, per-Director chat, commerce,
provider routing/licence gates, quality 60->90 targets, Episode 1 package,
Shorts bank, deploy/OAuth prep, and the 22-27 Dec 2026 daily build plan.

Honest evidence states only: configured / locally verified / live-verified /
owner-gated. Nothing here publishes, spends, signs up, or holds secrets.
"""
import datetime, json, os, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
CONFIG = ROOT / "config"

DEPARTMENT_DUTIES = {
    "story": "season/episode story arcs, cliffhangers, creature-universe continuity",
    "script": "Hindi/Hinglish script, <=4s dialogue lines for hero clips, scene bible",
    "research": "HERMES research briefs: niche, trends, fact-check queue",
    "character_design": "locked character reference sheets (Meera/Ramesh/ghost), continuity",
    "background_art": "Indian Shinkai Horror keyframes, locked locations",
    "animation": "Flow hero + Muse/HF open-source volume, shot chaining, camera grammar",
    "voice_casting": "narrator/Meera/Ramesh/ghost casting bible, emotion direction",
    "music_bgm": "sparse bansuri/tabla/drone/bell/rain, no repetitive beat",
    "sound_sfx": "bell/payal/ECG/creak/silence-before-scare cue sheet",
    "subtitles": "Hinglish burned-in + caption files per platform",
    "editing_assembly": "render optimiser assembly, 1080p + vertical, loudness",
    "thumbnail_packaging": "thumbnail A/B formulas, titles/descriptions/tags drafts",
    "quality_control": "QC scorecard >=90 gate, reject slideshow/doom-BGM/robotic/sync drift",
    "publishing": "HERMES private->owner approval->publish, captions, pinned comments",
    "social_community": "comment moderation + reply drafts, community posts (drafts)",
    "analytics": "metrics None until OAuth, never fabricated",
    "commerce_affiliate_brand": "affiliate/brand intake, #ad disclosure, claim scan, ledger",
    "legal_ip_rights": "licence gates, originality, watermark never removed",
    "finance_revenue": "per-Director revenue ledger, zero-cost policy, quota costs",
}
WORKER_DUTIES = {
    "script": "draft/revise script stages", "panels": "keyframe generation queue",
    "animation": "image-to-video jobs with failover", "voice": "TTS/dialogue jobs",
    "score": "BGM/SFX generation", "assembly": "ffmpeg render optimiser jobs",
    "qc": "scorecard + technical QC", "publish": "draft publish packages only",
    "render": "GitHub Actions/HF overflow renders",
}
EPISODE_STAGES = ["research", "script", "reference_sheets", "keyframes",
                  "animation", "voice", "score", "assembly", "qc",
                  "owner_approval", "private_upload", "publish", "receipt"]
OWNER_GATES = ["spending", "signups", "oauth", "first_main_episode_publish",
               "brand_deal_acceptance", "director_activation",
               "delete_content_or_account", "legal_ip_dispute"]
DAILY_PLAN = [
    ("2026-12-22", "Runtime/team verification, ECC/HERMES daily reports, merge queue"),
    ("2026-12-23", "Episode 1 shot-bank plan + character reference sheets locked"),
    ("2026-12-24", "Voice casting bible + BGM/SFX cue rehearsal, Shorts bank QC"),
    ("2026-12-25", "Deploy rehearsal prep: HF Spaces/GitHub Actions/Cloudflare/Neon (no publish)"),
    ("2026-12-26", "Social OAuth prep + publish-package dry run (drafts only), QC scorecard"),
    ("2026-12-27", "Muse AI-video probe: ONE hero speaking close-up, self-QC, owner verdict"),
]


def _load(name):
    return json.loads((CONFIG / name).read_text())


def jarvis():
    return next(d for d in _load("directors.json")["directors"] if d["slot"] == 1)


def team():
    d = jarvis()
    return {
        "director": {"slot": 1, "internal_name": d["internal_name"],
                     "public_brand": d["public_brand"], "status": d["status"],
                     "format": d.get("format"), "schedule": d.get("schedule_slot")},
        "departments": [{"name": n, "duty": DEPARTMENT_DUTIES[n]}
                        for n in d["departments"]],
        "workers": [{"role": r, "duty": WORKER_DUTIES[r]} for r in d["worker_roles"]],
        "isolation": d.get("isolation"),
        "hermes": d.get("hermes"),
    }


def readiness():
    """Evidence-graded readiness. Never claims live/earning/complete."""
    accounts = {a["id"]: a for a in _load("accounts.json")["accounts"]}
    quality = _load("quality_targets.json")
    checks = {
        "registry_50_jarvis_active": len(_load("directors.json")["directors"]) == 50,
        "departments_19": len(jarvis()["departments"]) == 19,
        "workers_9": len(jarvis()["worker_roles"]) == 9,
        "flow_hero_proof_pass": accounts["google-flow-veo"]["status"] == "connected_proof_pass",
        "flow_licence_gated": "commercial_ok=false" in accounts["google-flow-veo"]["licence_gate"],
        "hf_connected": accounts["huggingface"]["status"].startswith("connected"),
        "neon_ready": accounts["neon-postgres"]["status"].startswith("connected"),
        "dreamina_disabled_india": accounts["dreamina-seedance-free"]["status"] == "unavailable_india",
        "quality_target_90": quality["target_percent"] == 90 and quality["owner_baseline_percent"] == 60,
        "no_secrets_in_accounts": all(
            not any(k in json.dumps(a).lower() for k in ("password", "otp", "bearer "))
            for a in accounts.values()),
    }
    return {"checks": checks, "passed": sum(checks.values()), "total": len(checks),
            "state": "ready_to_produce_not_complete",
            "complete_jarvis_criteria": [
                "one approved 15-30min Episode 1 at quality bar",
                "3 episodes in one week Mon/Wed/Fri + Shorts/brand Reels",
                "private upload -> owner approval -> published with receipt"],
            "owner_gates": OWNER_GATES}


def daily_plan(today=None):
    today = today or datetime.date.today().isoformat()
    return [{"date": d, "focus": f,
             "status": "today" if d == today else ("past" if d < today else "upcoming")}
            for d, f in DAILY_PLAN]


def status_report(today=None):
    import hermes, ecc  # local modules, no network
    t, r = team(), readiness()
    return {
        "date": today or datetime.date.today().isoformat(),
        "director": t["director"], "departments": len(t["departments"]),
        "workers": len(t["workers"]),
        "hermes_roles": list(hermes.HERMES_ROLES),
        "hermes_auto_decidable": hermes.AUTO_DECIDABLE,
        "hermes_never_auto": hermes.NEVER_AUTO_DECIDE,
        "hermes_wait_hours": hermes.APPROVAL_WAIT_HOURS,
        "platform_destinations": len(hermes.platform_matrix()),
        "ecc_qc_reject_rules": ecc.QC_THRESHOLDS["reject_rules"],
        "episode_stages": EPISODE_STAGES,
        "readiness": r, "daily_plan": daily_plan(today),
        "revenue_inr": 0, "published": False,
        "note": "Local/configured + HF/Neon live-verified connectors; no 24x7, "
                "publishing, or earning claim until live rehearsal + owner gates.",
    }


if __name__ == "__main__":
    import sys
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "team":
        print(json.dumps(team(), indent=1))
    elif cmd == "plan":
        print(json.dumps(daily_plan(), indent=1))
    else:
        print(json.dumps(status_report(), indent=1))
