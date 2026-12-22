# STPH No-Single-Model-Dependency Policy
Date: 2026-12-22
Owner directive: “Make it non depending to any 1 modle” — for the whole ST Production House, not only JARVIS.

## Rule
No Director, episode, stage, or revenue path may depend on any single model/provider. If one model dies, changes price/terms, exhausts quota, adds watermark, blocks India, or drops quality, HERMES reroutes and production continues at a declared quality level. No silent quality collapse, no paid rescue without owner approval.

## Architecture
- Provider abstraction per stage: script, image/keyframe, animation/lip-sync, Hindi voice, BGM, SFX, subtitles/QC, packaging/Shorts, thumbnail, research.
- Minimum bench per stage: 4–5 free-tier/hosted candidates + 3 open-source/local candidates where feasible; at least 3 licence-safe candidates before a stage is called resilient.
- Router inputs: quality score, quota remaining, health/429, latency, hardware, territory, revenue/licence, watermark, Hindi support, continuity score, cost (must be zero).
- Quota ledger + 80% alert + affordability gate; DLQ/retry with provider switch, not same-provider loop.
- Portable assets: scripts, character/style bibles, reference sheets, prompts, seeds, voice casting notes, subtitle files and QC scorecards stored model-neutral in GitHub/Drive/local + Neon metadata. No prompt/asset trapped inside one vendor UI.
- Kill-switch test: simulate removal of the top provider per stage (Flow, Muse video, Chatterbox, HyperFrames, WhisperX, etc.) and prove a fallback path is selected or the stage honestly reports blocked.
- Concentration cap: no provider should supply >50% of hero shots for an episode once alternatives pass QC; until then label dependency risk plainly.
- Licence gate: non-commercial/watermark free tiers are proof/test only, never monetised dependency.
- Exit plan per provider: replacement candidate, migration steps, asset export, quality delta, owner gate if terms/spending change.

## Current honest state
Config/router/failover exist and are tested; live proof is uneven. Flow is current hero proof at 60% owner score, Muse video probe pending 27 Dec, MiniMax H3 gated, Wan/LTX/Hunyuan need GPU proof, Chatterbox/HyperFrames/WhisperX being test-added. Therefore STPH is model-agnostic by design, not yet fully resilient in live production.

## Acceptance tests to encode
1. Every production stage has >=3 candidates and >=1 open-source/local candidate or an explicit gap flag.
2. Removing top provider per stage still yields a selected fallback or explicit blocked state.
3. Monetised routing excludes non-commercial/watermark providers.
4. Zero-cost routing excludes paid providers.
5. Director isolation: one Director's provider failure/quota does not consume another Director's bench.
6. HERMES report names dependency concentration and next replacement test.
