#!/usr/bin/env python3
"""STPH production-engine CLI. Test style without using generation quota:
    python main.py --test --style indian-shinkai-horror
"""
import argparse, json, sys
import style_config, director_runtime

def main(argv=None):
    p = argparse.ArgumentParser(description="ST Production House production engine")
    p.add_argument("--test", action="store_true", help="print style summary + sample prompts, no generation")
    p.add_argument("--style", default=style_config.STYLE_ID)
    p.add_argument("--jarvis-status", action="store_true", help="JARVIS Director+team readiness JSON")
    p.add_argument("--daily-plan", action="store_true", help="22-27 Dec 2026 build plan JSON")
    a = p.parse_args(argv)
    if a.style != style_config.STYLE_ID:
        print(f"unknown style {a.style!r}; available: {style_config.STYLE_ID}", file=sys.stderr)
        return 2
    if a.jarvis_status:
        print(json.dumps(director_runtime.status_report(), indent=1)); return 0
    if a.daily_plan:
        print(json.dumps(director_runtime.daily_plan(), indent=1)); return 0
    if a.test:
        print(json.dumps(style_config.style_summary(), indent=1))
        for name, fn in style_config.SAMPLE_PROMPTS.items():
            print(f"\n[{name}]\n{fn()}")
        print(f"\n[BGM]\n{style_config.BGM_PROMPT}")
        print(f"\n[Thumbnail]\n{style_config.thumbnail_prompt('Nightfall Ward 7')}")
        print("\nOK: style test passed, no generation quota used.")
        return 0
    p.print_help()
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
