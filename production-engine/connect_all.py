#!/usr/bin/env python3
"""STPH + JARVIS connect-all tool.

Reads config/workers.json and answers, honestly:
  - what is connected for ST Production House
  - what is connected for JARVIS (D-01)
  - what remains, how each item connects, the exact Owner step,
    the order to do them in, and roughly how many minutes each takes.

Rules: status comes only from the dated evidence in workers.json;
this tool never upgrades a status, never prints secrets, and never
treats a configured/blocked item as connected. Local health checks
(ffmpeg, config validity, heartbeat loop) report local facts only.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import workers  # noqa: E402

# How each remaining item connects. method one of:
# connector-oauth | secure-card | manual-browser | local-config |
# owner-approval | impossible-zero-cost
CONNECTION_PLAN = {
    "jarvis-animation": ("manual-browser", "Owner generates Flow shots 5-9 (8s pack v3; shots 5-8 only if Settings shows 12 credits/clip), sends clips in chat; Muse QC/banks", 15),
    "jarvis-voice": ("manual-browser", "Owner: Firefly Hindi Meera test; or approve Chatterbox/faster-whisper test", 10),
    "jarvis-score": ("local-config", "Approve open BGM candidate download/test (ACE-Step bench); ffmpeg synth until then", 5),
    "jarvis-publish": ("connector-oauth", "Connect Instagram brand + Facebook consent + WoopSocial YouTube (below), then private->approval->publish", 20),
    "hermes-core": ("owner-approval", "Approve recurring heartbeat schedule (named cron) or cloud deploy rehearsal", 2),
    "ecc-core": ("owner-approval", "Same schedule approval as HERMES; ECC rides the same loop", 1),
    "finance-accounts": ("local-config", "Nothing to connect: ledger coded; first entry when first revenue/brand deal lands", 0),
    "marketing-brand": ("local-config", "Nothing to connect: Playbook coded; Owner supplies first product batch after Ep1 proof", 0),
    "legal-ip": ("owner-approval", "Owner Ben 10 / D-03 IP decision before any D-03 work", 2),
    "hr-agent-admin": ("local-config", "Nothing to connect: 50-slot registry coded; activation stays Owner-gated per Director", 0),
    "security-governance": ("manual-browser", "Owner: claim STPH owner account + enable TOTP MFA", 15),
    "cloudflare": ("connector-oauth", "Tap Cloudflare connect link (only if Workers deploy wanted); R2 stays skipped", 3),
    "google-flow": ("manual-browser", "Already manual-connected: generate shots 5-9 (8s), confirm 10 vs 12 credits/clip in Settings first", 15),
    "adobe-firefly": ("manual-browser", "Logout/login to invalidate pasted token, then Hindi Meera test + free count check", 10),
    "kling": ("manual-browser", "Test-only; no action needed", 0),
    "dreamina": ("impossible-zero-cost", "Unavailable in India; disabled in router", 0),
    "oracle-cloud": ("impossible-zero-cost", "Signup failed; replaced by HF Spaces + GitHub Actions + Cloudflare Workers", 0),
    "youtube": ("connector-oauth", "Free WoopSocial signup, connect YouTube channel inside it; fallback manual Studio upload", 10),
    "instagram-midnighthorror": ("connector-oauth", "Meta Accounts Center link @midnighthorrorstudios (brand, not personal)", 5),
    "facebook-page": ("connector-oauth", "Accept Meta Business professional-consent card; Muse re-verifies Page", 1),
    "snapchat": ("manual-browser", "Deferred: create brand account only when JARVIS publishing is live", 10),
    "bilibili": ("manual-browser", "Deferred: create brand account only when JARVIS publishing is live", 10),
    "muse-media-video": ("impossible-zero-cost", "Weekly limit exhausted 2026-12-27, no reset date; one probe only on reset signal", 0),
    "woopsocial": ("connector-oauth", "Free signup + connect link + YouTube/IG channel OAuth inside", 10),
    "postiz": ("connector-oauth", "Only if WoopSocial route fails; verify free terms first", 10),
    "google-drive": ("connector-oauth", "Tap Google Drive connect link, choose STPH Google account", 2),
    "gmail": ("connector-oauth", "Optional: tap Gmail connect link", 2),
    "google-calendar": ("connector-oauth", "Optional: tap Calendar connect link for HERMES schedule sync", 2),
}

# Owner-tap order: publish path first, then storage/ops, then deferred.
OWNER_ORDER = [
    "facebook-page", "instagram-midnighthorror", "woopsocial", "youtube",
    "jarvis-publish", "google-drive", "cloudflare", "security-governance",
    "google-flow", "jarvis-animation", "adobe-firefly", "jarvis-voice",
    "hermes-core", "ecc-core", "legal-ip", "jarvis-score",
    "gmail", "google-calendar", "postiz", "snapchat", "bilibili",
]

SECRET_MARKERS = ("token", "secret", "password", "api_key", "apikey", "bearer")


def _entry(e, scope):
    plan = CONNECTION_PLAN.get(e["id"])
    return {
        "id": e["id"], "scope": scope, "status": e["status"],
        "connection": e.get("connection", ""), "evidence": e.get("evidence", ""),
        "method": plan[0] if plan else None,
        "owner_step": plan[1] if plan else e.get("next_step", ""),
        "minutes": plan[2] if plan else None,
    }


def build_report(cfg=None):
    cfg = cfg or workers.load()
    jarvis = [_entry(e, "JARVIS") for e in cfg["jarvis_workers"]]
    st = ([_entry(e, "ST") for e in cfg["central_departments"]]
          + [_entry(e, "ST") for e in cfg["external_accounts"]])
    remaining = [e for e in jarvis + st if e["status"] in ("configured", "blocked")]
    manual = [e for e in jarvis + st if e["status"] == "manual"]
    order = {id_: i for i, id_ in enumerate(OWNER_ORDER)}
    remaining.sort(key=lambda e: order.get(e["id"], 999))
    counts = {}
    for e in jarvis + st:
        counts[e["status"]] = counts.get(e["status"], 0) + 1
    return {
        "updated": cfg.get("updated"),
        "counts": counts,
        "total": len(jarvis) + len(st),
        "st_connected": [e for e in st if e["status"] == "connected"],
        "jarvis_connected": [e for e in jarvis if e["status"] == "connected"],
        "manual": manual,
        "remaining": remaining,
        "validation_errors": workers.validate(cfg),
    }


def health_checks():
    checks = {}
    checks["ffmpeg"] = shutil.which("ffmpeg") is not None
    if checks["ffmpeg"]:
        out = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True)
        checks["ffmpeg_version"] = out.stdout.splitlines()[0] if out.stdout else ""
    for name in sorted(os.listdir(os.path.join(HERE, "config"))):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(HERE, "config", name)) as f:
                json.load(f)
            checks[f"config:{name}"] = True
        except Exception as exc:  # noqa: BLE001
            checks[f"config:{name}"] = f"ERROR {exc}"
    try:
        import hermes
        roles = ["script", "panels", "animation", "voice", "score",
                 "assembly", "qc", "publish", "render"]
        with tempfile.TemporaryDirectory() as td:
            old_db = hermes.DB
            hermes.DB = os.path.join(td, "queue.db")
            try:
                for r in roles:
                    hermes.heartbeat(f"jarvis-{r}", role=r)
                healthy = sum(1 for w in hermes.health_check()["workers"] if w["healthy"])
            finally:
                hermes.DB = old_db
        checks["hermes_heartbeat_loop"] = (
            f"{healthy}/{len(roles)} healthy (supervised test, not a live daemon)")
    except Exception as exc:  # noqa: BLE001
        checks["hermes_heartbeat_loop"] = f"ERROR {exc}"
    return checks


def render(rep, checks=None):
    lines = [f"STPH + JARVIS connect-all (registry updated {rep['updated']})",
             f"Total {rep['total']}: " + ", ".join(
                 f"{k} {v}" for k, v in sorted(rep["counts"].items())), ""]
    lines.append("ST PRODUCTION HOUSE — CONNECTED")
    lines += [f"  [x] {e['id']} — {e['evidence']}" for e in rep["st_connected"]]
    lines.append("JARVIS — CONNECTED")
    lines += [f"  [x] {e['id']} — {e['evidence']}" for e in rep["jarvis_connected"]]
    lines.append("MANUAL (Owner generates, Muse QC/banks)")
    lines += [f"  [~] {e['id']} ({e['scope']}) — {e['owner_step']}" for e in rep["manual"]]
    lines.append("REMAINING — how to connect, in Owner order")
    for i, e in enumerate(rep["remaining"], 1):
        lines.append(f"  {i}. {e['id']} [{e['status']}/{e['method']}, ~{e['minutes']} min] {e['owner_step']}")
    if checks:
        lines.append("LOCAL HEALTH CHECKS")
        lines += [f"  {k}: {v}" for k, v in checks.items()]
    if rep["validation_errors"]:
        lines.append("VALIDATION ERRORS: " + "; ".join(rep["validation_errors"]))
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--health", action="store_true", help="run local health checks")
    args = ap.parse_args(argv)
    rep = build_report()
    checks = health_checks() if args.health else None
    if args.json:
        print(json.dumps({"report": rep, "health": checks}, indent=2))
    else:
        print(render(rep, checks))
    return 1 if rep["validation_errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
