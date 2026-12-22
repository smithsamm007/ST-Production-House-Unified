"""Image-to-video provider fallback chain for JARVIS/STPH.

Selector is health/quota aware: callers pass provider health state
(healthy / quota_exhausted / failed / disabled) and constraints
(shot type, available VRAM, territory, revenue). Speaking close-ups
require a lip-sync/audio-capable provider; environment shots accept
any I2V provider. Local 2D rig route is CLOSED: owner rejected rig
test clip 2026-12-21 ('very very bad'); rig provider disabled in config
and must not be selected for episodes unless owner reopens it.
"""
import json
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import style_config as STYLE

CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "providers.json")
SHOT_TYPES = {"speaking_closeup", "environment", "action", "insert", "reaction"}
UNHEALTHY = {"quota_exhausted", "failed", "disabled", "unavailable", "not_installed", "not_signed_up"}


def load_registry(path=CONFIG):
    with open(path) as f:
        return json.load(f)


def _eligible(p, shot_type, health, vram_gb, territory, revenue_usd, allow_experimental):
    if not p.get("enabled") and not (allow_experimental and p.get("experimental")):
        return False, "disabled"
    if p.get("experimental") and not allow_experimental:
        return False, "experimental_not_allowed"
    state = (health or {}).get(p["id"], {})
    status = state.get("status", "healthy") if isinstance(state, dict) else str(state)
    if status in UNHEALTHY:
        return False, f"health:{status}"
    if isinstance(state, dict) and state.get("quota_remaining") is not None and state["quota_remaining"] <= 0:
        return False, "quota_exhausted"
    if territory and territory.upper() in [t.upper() for t in p.get("excluded_territories", [])]:
        return False, f"licence_territory_excluded:{territory}"
    if p["id"].startswith("ltx") and revenue_usd is not None and revenue_usd >= 10_000_000:
        return False, "licence_revenue_threshold"
    if vram_gb is not None and p.get("vram_gb_min", 0) > vram_gb:
        return False, "insufficient_vram"
    if shot_type == "speaking_closeup":
        if not (p.get("lip_sync") and p.get("audio")):
            return False, "needs_lip_sync_audio"
    elif shot_type not in p.get("shot_types", []):
        return False, "shot_type_unsupported"
    return True, "ok"


def fallback_chain(shot_type="environment", health=None, vram_gb=None,
                   territory="IN", revenue_usd=0, allow_experimental=False, registry=None):
    """Ordered eligible providers for a shot, best first. Rig disabled/closed."""
    if shot_type not in SHOT_TYPES:
        raise ValueError(f"unknown shot_type {shot_type!r}; expected {sorted(SHOT_TYPES)}")
    reg = registry or load_registry()
    ranked = []
    for p in sorted(reg["providers"], key=lambda x: x["priority"]):
        ok, reason = _eligible(p, shot_type, health, vram_gb, territory, revenue_usd, allow_experimental)
        ranked.append({**p, "eligible": ok, "reason": reason})
    # Speaking close-ups: true lip-sync models only; rig route closed.
    return ranked


def select_provider(shot_type="environment", health=None, vram_gb=None,
                    territory="IN", revenue_usd=0, allow_experimental=False, registry=None):
    """First eligible provider, or None when quota/GPU unavailable (honest DLQ)."""
    for p in fallback_chain(shot_type, health, vram_gb, territory, revenue_usd, allow_experimental, registry):
        if p["eligible"]:
            return p
    return None


if __name__ == "__main__":
    import sys
    shot = sys.argv[1] if len(sys.argv) > 1 else "environment"
    health = {"muse-media": {"status": "quota_exhausted"}}  # observed 2026-12-20
    for p in fallback_chain(shot, health=health):
        print(f"{p['priority']}. {p['id']}: eligible={p['eligible']} ({p['reason']}) "
              f"licence={p['licence']} vram>={p['vram_gb_min']}GB audio={p['audio']} lip_sync={p['lip_sync']}")
    chosen = select_provider(shot, health=health)
    print("SELECTED:", chosen["id"] if chosen else None)

# ---- Multi-model router: every stage, 4-5 hosted free + 3 open-source ----
MULTI_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "multi_providers.json")
STAGES = {"script", "image", "animation", "voice", "bgm", "sfx", "subtitles", "qc_upscale", "packaging"}
TEST_STATUSES = {"test_candidate", "candidate"}

def load_multi(path=MULTI_CONFIG):
    with open(path) as f:
        return json.load(f)

def stage_chain(stage, health=None, vram_gb=None, monetized=True, hindi=False,
                territory="IN", revenue_usd=0, registry=None,
                allow_test_candidates=False):
    """Ordered eligible providers for a stage. Licence gate: monetized
    episodes exclude commercial_ok=False (Kling/Suno/ElevenLabs-free etc).
    Quota/health/VRAM/Hindi/revenue/territory aware. Director style is
    injected by caller via director_style_prompt(), never by provider."""
    if stage not in STAGES:
        raise ValueError(f"unknown stage {stage!r}; expected {sorted(STAGES)}")
    territory = territory or "IN"; revenue_usd = revenue_usd or 0
    reg = registry or load_multi()
    out = []
    for p in sorted(reg["stages"][stage], key=lambda x: x["priority"]):
        ok, reason = True, "ok"
        state = (health or {}).get(p["id"], {})
        status = state.get("status", "healthy") if isinstance(state, dict) else str(state)
        if p.get("account_status") in ("connected_credits_exhausted",
                                       "unavailable_india", "signup_failed"):
            ok, reason = False, f"account:{p['account_status']}"
        elif not p.get("enabled", True):
            ok, reason = False, "disabled"
        elif p.get("status") in TEST_STATUSES and not allow_test_candidates:
            # Test candidates (HyperFrames/WhisperX/Chatterbox Hindi,
            # 2026-12-22) are never live routing until proof gates pass;
            # explicit allow_test_candidates=True is for tests only.
            ok, reason = False, "test_candidate_proof_gates_pending"
        elif status in UNHEALTHY:
            ok, reason = False, f"health:{status}"
        elif isinstance(state, dict) and state.get("quota_remaining") is not None and state["quota_remaining"] <= 0:
            ok, reason = False, "quota_exhausted"
        elif (isinstance(state, dict) and state.get("quota_remaining") is not None
              and state["quota_remaining"] < p.get("quota_cost_per_use", 1)):
            # e.g. Flow 6 credits left cannot afford a 12-credit clip
            ok, reason = False, "quota_insufficient_for_use"
        elif monetized and not p.get("commercial_ok"):
            ok, reason = False, "licence_noncommercial_free_tier"
        elif hindi and stage in ("voice", "subtitles", "script") and not p.get("hindi"):
            ok, reason = False, "no_hindi"
        elif vram_gb is not None and p.get("vram_gb_min", 0) > vram_gb and p["kind"] == "open_source":
            ok, reason = False, "insufficient_vram"
        elif p["id"].startswith("ltx") and revenue_usd >= 10_000_000:
            ok, reason = False, "licence_revenue_threshold"
        elif p["id"] == "hunyuanvideo-1.5" and territory.upper() in ("EU", "UK", "GB", "KR"):
            ok, reason = False, "licence_territory_excluded"
        elif "stable-audio" in p["id"] and revenue_usd >= 1_000_000:
            ok, reason = False, "licence_revenue_threshold"
        out.append({**p, "eligible": ok, "reason": reason})
    return out

def select_stage_provider(stage, **kw):
    for p in stage_chain(stage, **kw):
        if p["eligible"]:
            return p
    return None

def director_style_prompt(director, base_prompt):
    """Preserve per-Director style across any provider failover.
    Accepts registry shape (visual_style nested) or flat shape."""
    vs = director.get("visual_style") or {}
    art = director.get("art_style") or vs.get("art_style", "")
    pal = director.get("palette") or vs.get("palette", "")
    cam = director.get("camera") or vs.get("camera_grammar", "")
    extra = f" | grading: {STYLE.GRADING['look']}, vignette 20%" if director.get("internal_name")=="JARVIS" or (vs.get("style_id")==STYLE.STYLE_ID) else ""
    return (f"[{director.get('public_brand','')} | style: {art}{extra} | "
            f"palette: {pal} | camera: {cam}] {base_prompt}")

def candidate_status(registry=None):
    """Lightweight availability check for test candidates. No installs,
    no model/weight downloads: only PATH/module presence on this machine."""
    import importlib.util
    import shutil
    reg = registry or load_multi()
    checks = {
        "hyperframes": bool(shutil.which("hyperframes") or shutil.which("npx")),
        "whisperx": importlib.util.find_spec("whisperx") is not None,
        "chatterbox": importlib.util.find_spec("chatterbox") is not None,
    }
    out = {}
    for stage, providers in reg["stages"].items():
        for p in providers:
            if p.get("status") in TEST_STATUSES:
                out[p["id"]] = {"stage": stage, "status": p["status"],
                                "installed_or_on_path": checks.get(p["id"], False),
                                "proof_gates": p.get("proof_gates", [])}
    return out


def dependency_report(registry=None, monetized=True, hindi=True):
    """No-single-model-dependency report (Owner directive 2026-12-22,
    whole STPH). Per stage: bench size, open-source count, licence-safe
    count, selected provider, and kill-switch result (top selected
    provider removed -> fallback selected or honest blocked). Test
    candidates never count as licence-safe live bench. Design-level
    evidence only; live resilience still needs per-provider proof."""
    reg = registry or load_multi()
    report = {}
    for stage in sorted(reg["stages"]):
        providers = reg["stages"][stage]
        licence_safe = [p for p in providers if p.get("commercial_ok")
                        and p.get("status") not in TEST_STATUSES
                        and p.get("enabled", True)]
        chain = stage_chain(stage, monetized=monetized, hindi=hindi, registry=reg)
        selected = next((p["id"] for p in chain if p["eligible"]), None)
        fallback, blocked = None, selected is None
        if selected:
            health = {selected: {"status": "failed"}}
            fb = select_stage_provider(stage, health=health, monetized=monetized,
                                       hindi=hindi, registry=reg)
            fallback = fb["id"] if fb else None
            blocked = fallback is None
        gaps = []
        if len(providers) < 3:
            gaps.append("fewer_than_3_candidates")
        if not any(p["kind"] == "open_source" for p in providers):
            gaps.append("no_open_source_candidate")
        if len(licence_safe) < 3:
            gaps.append("fewer_than_3_licence_safe_live_candidates")
        if blocked:
            gaps.append("kill_switch_blocked_no_fallback")
        report[stage] = {
            "candidates": len(providers),
            "open_source": sum(1 for p in providers if p["kind"] == "open_source"),
            "licence_safe_live": len(licence_safe),
            "test_candidates": [p["id"] for p in providers
                                if p.get("status") in TEST_STATUSES],
            "selected": selected,
            "kill_switch_fallback": fallback,
            "blocked": blocked,
            "concentration_cap_hero_percent": 50,
            "gaps": gaps,
            "resilient_by_design": not gaps,
        }
    return report


class QuotaLedger:
    """In-memory quota ledger (HERMES persists to SQLite quota_ledger)."""
    def __init__(self, caps=None):
        self.caps = caps or {}
        if any(v is not None and v < 0 for v in self.caps.values()):
            raise ValueError("quota caps must be non-negative")
        self.used = {}
        self.dlq = []
    def remaining(self, pid):
        return None if pid not in self.caps else self.caps[pid] - self.used.get(pid, 0)
    def health(self):
        return {pid: {"quota_remaining": self.remaining(pid)} for pid in self.caps}
    def record(self, pid, amount=1):
        if amount < 0: raise ValueError("quota record amount must be non-negative")
        self.used[pid] = self.used.get(pid, 0) + amount
        if pid in self.caps and self.caps[pid] is not None:
            self.used[pid] = min(self.used[pid], self.caps[pid])
    def alert_80(self):
        return [pid for pid, cap in self.caps.items() if cap and self.used.get(pid, 0) >= 0.8 * cap]

def run_with_failover(stage, attempt_fn, ledger=None, max_attempts=None, **kw):
    """Try eligible providers in order; attempt_fn(provider)->result.
    Quota/rate errors fail over; exhaust -> DLQ entry, raise RuntimeError."""
    health = dict(kw.pop("health", {}) or {})
    if ledger:
        for pid, h in ledger.health().items():
            health.setdefault(pid, h)
    errors = []
    eligible = [x for x in stage_chain(stage, health=health, **kw) if x["eligible"]]
    # Default: try the WHOLE chain so the CPU/OSS last fallback is reached
    # (a 4-attempt cap DLQ'd animation before local-2d-rig).
    for p in (eligible if max_attempts is None else eligible[:max_attempts]):
        try:
            result = attempt_fn(p)
            if ledger:
                # Record real credit cost (Flow 12/clip, Kling 60/clip),
                # not 1 per use, or the ledger overstates remaining quota.
                ledger.record(p["id"], p.get("quota_cost_per_use", 1))
            return {"provider": p["id"], "result": result, "attempts": errors}
        except Exception as e:  # quota/429/5xx/timeout -> next provider
            errors.append({"provider": p["id"], "error": str(e)[:200]})
    entry = {"stage": stage, "errors": errors, "reason": "all_providers_failed_or_gated"}
    if ledger:
        ledger.dlq.append(entry)
    raise RuntimeError(f"DLQ {stage}: {errors}")


# ---- Connected accounts (owner signups 2026-12-21, config only) ----
ACCOUNTS_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                               "config", "accounts.json")

def load_accounts(path=ACCOUNTS_CONFIG):
    """Signup registry: statuses/quotas/licence gates/vault placeholders.
    Never contains credentials, tokens or connection strings."""
    with open(path) as f:
        return json.load(f)

def account_status(account_id, registry=None):
    reg = registry or load_accounts()
    for a in reg["accounts"]:
        if a["id"] == account_id:
            return a
    raise KeyError(f"account {account_id} not connected/registered")

def seeded_quota_ledger(date="2026-12-21"):
    """QuotaLedger seeded with observed balances. Flow is 50 credits/DAY:
    38 left on 2026-12-21 after the 12-credit proof clip, resetting to
    the full 50 on any later date. Firefly 0 and Kling 6 left are
    non-daily balances with no observed reset, kept until re-observed."""
    ledger = QuotaLedger({"google-flow-veo": 50, "adobe-firefly-free": 0,
                          "kling-free": 66})
    ledger.used = {"kling-free": 60}
    if str(date) <= "2026-12-21":
        ledger.used["google-flow-veo"] = 12
    return ledger
