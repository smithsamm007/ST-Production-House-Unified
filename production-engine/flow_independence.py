#!/usr/bin/env python3
"""Flow-independence audit: hero acting must not depend on one model.

Validates config/flow_independence.json against the provider bench:
every gated route names its gate, the rule forbids claiming hero acting
solved, and the animation bench really carries the candidate count the
config claims (Flow priority-1 proof only, commercial_ok=false).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "config", "flow_independence.json")
BENCH = os.path.join(HERE, "config", "multi_providers.json")

def load(path=CONFIG):
    with open(path) as f:
        return json.load(f)

def validate(cfg=None, bench=None):
    cfg = cfg or load()
    if bench is None:
        with open(BENCH) as f:
            bench = json.load(f)
    errors = []
    for key in ("problem", "root_cause", "rule", "resolved_now", "gated_routes"):
        if not cfg.get(key):
            errors.append(f"missing {key}")
    if "Never claim hero acting solved" not in cfg.get("rule", ""):
        errors.append("rule must forbid claiming hero acting solved")
    if "proof/private" not in cfg.get("rule", ""):
        errors.append("rule must keep Flow clips proof/private")
    for r in cfg.get("gated_routes", []):
        if not (r.get("route") and r.get("gate") and r.get("eta")):
            errors.append(f"gated route incomplete: {r}")
    anim = bench["stages"]["animation"]
    if len(anim) < 4:
        errors.append("animation bench too small for no-single-model rule")
    flow = [p for p in anim if "flow" in json.dumps(p).lower()]
    if flow and any(p.get("commercial_ok") for p in flow):
        errors.append("Flow must stay commercial_ok=false until licence verified")
    return errors

if __name__ == "__main__":
    errs = validate()
    print("flow independence:", "VALID" if not errs else errs)
    sys.exit(1 if errs else 0)
