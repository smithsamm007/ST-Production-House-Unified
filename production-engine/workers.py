"""AI worker connection registry: who is connected, manual, configured, blocked.

Honest-status rules: 'connected' needs dated live evidence in config;
'manual' = Owner generates in browser, Muse prompt-pack/QC/bank/assemble;
'configured' = code/config exists, no live proof; 'blocked' = named blocker.
No secrets here; licence/quota gates live in multi_providers.json.
"""
import json, os
ROOT = os.path.dirname(os.path.abspath(__file__))
STATUSES = {"connected", "manual", "configured", "blocked"}

def load():
    with open(os.path.join(ROOT, "config", "workers.json")) as f:
        return json.load(f)

def all_entries(cfg=None):
    cfg = cfg or load()
    return cfg["jarvis_workers"] + cfg["central_departments"] + cfg["external_accounts"]

def validate(cfg=None):
    cfg = cfg or load()
    errors = []
    ids = [e["id"] for e in all_entries(cfg)]
    if len(ids) != len(set(ids)):
        errors.append("duplicate worker ids")
    for e in all_entries(cfg):
        if e["status"] not in STATUSES:
            errors.append(f"{e['id']}: bad status {e['status']}")
        if not e.get("evidence"):
            errors.append(f"{e['id']}: no evidence")
        if e["status"] != "connected" and not e.get("next_step"):
            errors.append(f"{e['id']}: non-connected needs next_step")
        if not e.get("connection"):
            errors.append(f"{e['id']}: no connection kind")
    roles = [w["role"] for w in cfg["jarvis_workers"]]
    for r in ["script","panels","animation","voice","score","assembly","qc","publish","render"]:
        if r not in roles:
            errors.append(f"missing JARVIS worker role {r}")
    return errors

def summary(cfg=None):
    out = {s: 0 for s in sorted(STATUSES)}
    for e in all_entries(cfg):
        out[e["status"]] += 1
    out["total"] = sum(out.values())
    return out

if __name__ == "__main__":
    print("errors:", validate())
    print(summary())
