#!/usr/bin/env python3
"""STPH production-engine CLI. Test style without using generation quota:
    python main.py --test --style indian-shinkai-horror
"""
import argparse, json, sys
import style_config

def main(argv=None):
    p = argparse.ArgumentParser(description="ST Production House production engine")
    p.add_argument("--test", action="store_true", help="print style summary + sample prompts, no generation")
    p.add_argument("--style", default=style_config.STYLE_ID)
    a = p.parse_args(argv)
    if a.style != style_config.STYLE_ID:
        print(f"unknown style {a.style!r}; available: {style_config.STYLE_ID}", file=sys.stderr)
        return 2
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
