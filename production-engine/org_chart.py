#!/usr/bin/env python3
"""Canonical STPH org chart (Owner poster 2026-12-27) + gap audit.

Recording the chart activates nobody: JARVIS-only, D-02..D-04 and the
remaining 46 stay registered/reserved, Ben 10 IP gate stands, and the
locked activation order (AI NEWS first) stands until the Owner
explicitly locks the chart order over it.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "config", "org_chart.json")
DIRECTORS = os.path.join(HERE, "config", "directors.json")

# Chart 16 -> engine registry 19 (superset; nothing dropped).
DEPARTMENT_MAP = {
    "Research": ["research"],
    "Creative Development": ["story"],
    "Script & Screenwriting": ["script"],
    "Characters & Universe": ["character_design"],
    "Storyboarding": ["background_art"],
    "Visual Production": ["background_art", "animation"],
    "Animation & Cinematography": ["animation"],
    "Voice & Performance": ["voice_casting"],
    "Music & Sound": ["music_bgm", "sound_sfx"],
    "Editing & Post-Production": ["editing_assembly"],
    "Localization": ["subtitles"],
    "Packaging & Metadata": ["thumbnail_packaging"],
    "Quality Control": ["quality_control"],
    "Publishing & Distribution": ["publishing", "social_community"],
    "Analytics & Growth": ["analytics"],
    "Commercial Development": ["commerce_affiliate_brand", "legal_ip_rights", "finance_revenue"],
}

# Evidence grades: verified / local / demo / planned / missing / owner_gated
GAP_AUDIT = [
    ("Owner / Founder", "verified", "Owner gates enforced in config + practice; MFA/owner-account claim pending (Owner step)"),
    ("Chief of Staff", "verified", "Dr.Doom operating; morning briefing running"),
    ("Ads & Affiliate (Owner-direct)", "local", "commerce.py intake/disclosure/ledger + Playbook; revenue INR 0, no live deal"),
    ("HERMES", "demo", "hermes.py roles/4h rule/quota/DLQ tested; 0 live daemons"),
    ("ECC", "demo", "ecc.py + qc_scorecard.py tested; no live monitoring"),
    ("Finance & Accounts", "local", "revenue ledger in commerce.py; no bank/tax setup (Owner)"),
    ("Marketing & Brand Relations", "local", "Brand/Affiliate Playbook; no audience yet"),
    ("Legal, Compliance & IP", "local", "licence gates in providers; Ben 10 IP decision Owner-gated"),
    ("HR & Agent Administration", "demo", "50-slot registry + replica teams; no live agents"),
    ("Research & Innovation", "verified", "Master Reel Report 153 items (2027-01-01) + Research Bible"),
    ("Security & Governance", "local", "audit fixes merged; Vault/DB live rehearsal pending"),
    ("Freebuff Coding Agent", "missing", "named on chart only; not connected, no signup without Owner approval"),
    ("GitHub Memory", "verified", "smithsamm007/ST-Production-House-Unified, main 214f82d after PR #350, 0 open PRs (27 Dec check)"),
    ("Coding Team Maintenance", "demo", "Chief of Staff + agents; engine tests local"),
    ("D-01 JARVIS Horror Stories", "local", "ready-to-produce; Ep1 package ready, not produced/published"),
    ("D-02 Unsolved Mysteries/SHERLOCK", "planned", "registered/reserved only; no accounts/production"),
    ("D-03 What If Ben 10", "owner_gated", "registered/reserved; Cartoon Network IP decision required first"),
    ("D-04 Animated Stories", "planned", "registered/reserved only"),
    ("+46 Directors", "demo", "registry slots reserved with styles/formats; activation gated"),
    ("Per-Director 16 departments", "demo", "engine carries 19-department superset per slot, tested"),
    ("YouTube", "owner_gated", "channel exists; OAuth + handle/phone verify Owner steps"),
    ("Instagram", "owner_gated", "@midnighthorrorstudios exists; OAuth Owner step"),
    ("Facebook", "owner_gated", "Page exists per screenshots; URL unknown, OAuth Owner step"),
    ("Snapchat", "missing", "account not created (Owner signup)"),
    ("Bilibili", "missing", "account not created (Owner signup)"),
    ("Engineering Foundation (ECC)", "demo", "local engine; cloud deploy planned zero-cost"),
    ("Operational Intelligence (HERMES)", "demo", "scheduler/queue local; 0 live workers"),
    ("STPH Cloud Infrastructure", "local", "Neon Postgres ready; Workers/HF/Actions planned, R2 skipped"),
    ("Business Operations", "planned", "revenue INR 0 until proof + audience + first product batch"),
    ("Owner Console", "local", "chat + 9 AM briefing; no dedicated UI"),
]

def load(path=CONFIG):
    with open(path) as f:
        return json.load(f)

def validate(chart=None, directors=None):
    chart = chart or load()
    if directors is None:
        with open(DIRECTORS) as f:
            directors = json.load(f)
    errors = []
    slots = chart["director_fleet"]["chart_slots"]
    if [s["slot"] for s in slots] != ["D-01", "D-02", "D-03", "D-04"]:
        errors.append("chart slots must be D-01..D-04")
    if slots[0]["status"] != "active" or slots[0]["internal"] != "JARVIS":
        errors.append("only D-01 JARVIS may be active")
    for s in slots[1:]:
        if s["status"] != "registered_reserved":
            errors.append(f"{s['slot']} must stay registered_reserved")
    if "ip_gate" not in slots[2]:
        errors.append("D-03 Ben 10 must carry ip_gate")
    if chart["director_fleet"]["capacity"] != 50 or chart["director_fleet"]["remaining_slots"] != 46:
        errors.append("fleet must be 4 chart slots + 46 = 50")
    if len(chart["hierarchy"]["central_departments"]) != 6:
        errors.append("central departments must be 6")
    if len(chart["per_director_departments_16"]) != 16:
        errors.append("per-Director departments must be 16")
    if len(chart["publishing_network"]) != 5:
        errors.append("publishing network must be 5 platforms")
    if chart["hierarchy"]["ads_affiliate"]["control"] != "owner_direct":
        errors.append("Ads & Affiliate must be owner_direct")
    if chart["lock_status"] != "owner_posted_direction_pending_explicit_lock":
        errors.append("chart must not claim lock without Owner words")
    # Registry cross-check: exactly one active Director and it is JARVIS.
    active = [d for d in directors["directors"] if d["status"] == "active"]
    if len(active) != 1 or active[0]["internal_name"] != "JARVIS":
        errors.append("registry must have exactly one active Director: JARVIS")
    if len(directors["directors"]) != 50:
        errors.append("registry must hold 50 Directors")
    # Department map covers chart 16 and only registry departments.
    registry_depts = set(directors["directors"][0].get("departments", []))
    if not registry_depts:
        errors.append("registry departments missing (stale directors.json?)")
        return errors
    if set(DEPARTMENT_MAP) != set(chart["per_director_departments_16"]):
        errors.append("DEPARTMENT_MAP must cover exactly the chart 16")
    mapped = {d for v in DEPARTMENT_MAP.values() for d in v}
    if not mapped <= registry_depts:
        errors.append(f"mapped departments not in registry: {mapped - registry_depts}")
    if registry_depts - mapped:
        errors.append(f"registry departments unmapped from chart: {registry_depts - mapped}")
    return errors

def gap_audit():
    return [{"box": b, "state": s, "note": n} for b, s, n in GAP_AUDIT]

if __name__ == "__main__":
    errs = validate()
    print("org chart:", "VALID" if not errs else errs)
    for row in gap_audit():
        print(f"[{row['state']}] {row['box']} — {row['note']}")
    sys.exit(1 if errs else 0)
