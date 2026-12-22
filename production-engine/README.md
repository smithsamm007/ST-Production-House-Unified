# STPH Production Engine (local prototype)
- engine.py: 50-director registry (distinct styles), SQLite job queue, locked JARVIS scheduler (3/week, Mon/Wed/Fri), pipeline runner (panels manifest -> ffmpeg assembly -> QC), status report
- chat.py: per-Director threads, isolated memory, commands status/new episode/style change/approve/reject/schedule
- commerce.py: affiliate/brand campaigns, disclosure, promo script generator, revenue ledger
Run: python3 engine.py registry|enqueue|run|status ; python3 chat.py init|send <slot> <msg>|thread <slot> ; python3 commerce.py demo|ledger
Tests: python3 -m unittest discover -s tests -v
Local only: no publishing/push/cloud. Cloud mapping in ~/workspace/your_files/STPH-24x7-Production-Architecture-2026-12-21.md

- hermes.py: HERMES operations executive — fleet, locked 3/week Mon/Wed/Fri scheduler, worker heartbeat/health, failure retry/DLQ, quota ledger, daily ops report, gate escalations
Run HERMES: python3 hermes.py init|schedule|health|quota|report [path]|status
- providers.py + config/providers.json: image-to-video fallback chain (Muse primary -> Wan2.2 TI2V-5B -> LTX-2.3/2.5 synced-audio -> HunyuanVideo 1.5 -> CogVideoX1.5-5B -> Kandinsky 6 experimental/disabled -> SVD/Wan2.1-1.3B; local 2D rig CLOSED owner-rejected 2026-12-21, disabled). Health/quota/VRAM/territory/revenue-aware selector; speaking close-ups require lip-sync+audio provider.
Run: python3 providers.py speaking_closeup|environment
- Multi-model router (2026-12-21): config/multi_providers.json + providers.stage_chain/select_stage_provider/run_with_failover/QuotaLedger — EVERY stage (script/image/animation/voice/bgm/sfx/subtitles/qc_upscale) has 4-5 hosted free-tier + 3+ open-source options. Licence gate excludes non-commercial free tiers (Kling/Suno/Udio/ElevenLabs-free) from monetized episodes; quota/health/VRAM/Hindi/revenue/territory aware; failover + DLQ; per-Director style injected across providers. Report: ~/workspace/your_files/STPH-Multi-Model-Provider-Stack-2026-12-21.md. No signups/spending/weight downloads without owner approval.

- LOCKED JARVIS FORMAT (Owner, 2026-12-21): 3 episodes/week, publish Mon/Wed/Fri, 15-30 min each (target ~20 avg), +2 Shorts/Reels +1 brand/affiliate Reel per episode, multi-model provider stack, JARVIS-only (slots 02-50 reserved), zero-cost, owner approval before publish. Supersedes earlier 6/week, 30-50 min JARVIS plan. Decision note: ~/workspace/your_files/JARVIS-Locked-Format-2026-12-21.md

- Audit 2026-12-21: validation/state guards (reserved slots, episode-id, no job overwrite, chat approve transitions, commerce blocklist across all fields, failover reaches CPU fallback, HERMES fair rotation + single recovery, ECC height QC + tests discovered). Pipeline QC now technical_pass vs publishable=false for zoompan assembly. Tests: 40/40.

## JARVIS visual style: Indian Shinkai Horror (owner-locked 2026-12-21)
All JARVIS image/video/thumbnail prompts import `style_config.py` (JSON mirror: `config/style_config.json`).
Palette Midnight Blue #0A0A1F / Fog Grey / Diya Orange #FF6B00 / Blood Red #8B0000 / Moonlight Silver;
Indian locations primary/default (Mumbai, Delhi, Kolkata, Varanasi, Village, Hill); other countries allowed when script-driven, same midnight grammar; fog/rain/wet reflections;
grading dark cinematic teal+orange, high contrast, vignette 20%; BGM bansuri+tabla+drone+temple bell+rain, sparse, no repetitive beat.
Inspired-by grammar only — original art/characters/music. Story/voice/upload logic unchanged.
Test (no generation quota): `python main.py --test --style indian-shinkai-horror`

## Director activation plan (Owner, 2026-12-21)
Other Directors activate **one by one with a 1–3 week gap**, only after JARVIS proof (full episode at quality bar) and earning proof; Owner approves each activation. Order: AI NEWS → COSMOS → NEWTON → TECH MASTER → LAKME → SHERLOCK → CHRONOS → AADI → BUTTERFLY → remaining reserved slots in slot order. Each activation: brand/style lock, Owner-created YouTube/Instagram/Facebook accounts, OAuth approval, JARVIS-replica pipeline config, HERMES schedule stagger vs active Directors, commerce/affiliate enabled, proof episode + Owner approval before publish. No accounts/production for reserved Directors until their turn. Encoded in `engine.ACTIVATION_PLAN` + `activation_rank` per Director in `config/directors.json`. Note: ~/workspace/your_files/Director-Activation-Plan-2026-12-21.md

## HERMES roles (Owner directive 2026-12-21)
HERMES is **Researcher + Manager for every Director** and **Publishing Platform Manager for all platforms** (YouTube/Shorts, Instagram, Facebook, Snapchat, Bilibili; 50 Directors x 6 = 300 destinations in `hermes.platform_matrix()`).
- Researcher: niche research, trends, story idea bank, competitor/audience insights, fact-check queue (`hermes.research_brief(slot, topic)`)
- Manager: fleet, schedule stagger, queue/retry/DLQ, worker heartbeat/recovery, quota ledger, activation checklist, daily report
- Publishing: upload scheduling private->owner approval->publish, titles/descriptions/tags, captions/subtitles (Hindi/Hinglish templates per niche), thumbnails, pinned comments, comment moderation + reply drafts, community posts, analytics (metrics None until OAuth — never fabricated), brand/affiliate disclosure, revenue ledger
- Per-Director assignment encoded in `config/directors.json` (`hermes` field); config mirror `config/hermes.json`
- Owner gates: publish, public comment reply, brand deal, Director activation, OAuth, spending. Drafts only — no OAuth/publishing/signups/spending by HERMES.
- **4-hour rule (Owner, 2026-12-21):** approval requests wait 4 hours; no Owner response -> HERMES decides within pre-approved scope only (schedule, captions, comment moderation/replies, research, queue/retry, thumbnail/title choice, Shorts timing), logged with reason, Owner notified, reversible where possible. Hard limits never auto-decide (spending, signups, OAuth, first main-episode publish, brand deal acceptance, Director activation, deleting content/accounts, legal/IP disputes) — those wait Owner regardless.
Run: `python3 hermes.py roles|platforms|research <slot> <topic>|package <episode> <title>|moderate <comment>|approvals|process-approvals`

## Connected accounts (2026-12-21)
Owner signups connected by config (`config/accounts.json`, no credentials/tokens in repo; `secret_ref` vault placeholders only): Google Flow hero (proof PASS owner-confirmed lip sync, 50 credits/day, 12/clip, 38 left 2026-12-21; licence gate watermark India free + commercial unclear = proof/private until terms verified), Firefly credits exhausted (1 realistic clip, no dialogue), Kling test-only (66 total, 60/clip, 6 left, 2h wait, no commercial free), Dreamina unavailable India (disabled), Neon Postgres Singapore project ready, Cloudflare account with R2 skipped (card required; storage GitHub/Drive/local + Neon metadata), Oracle signup failed (deploy = HF Spaces CPU + GitHub Actions + Cloudflare Workers), Hugging Face connected (username SamSmiith007, display Mid Night Studio). HERMES exposes these via `connected_accounts()` for quota/research/publishing management; `providers.seeded_quota_ledger()` seeds observed balances.

## JARVIS complete AI Director runtime (2026-12-21 night build)
- `director_runtime.py`: unifies JARVIS Director + 19 departments + 9 workers + HERMES (researcher/manager/publishing, 4-hour rule) + ECC QC + providers/licence gates + quality 60->90 + Episode 1 stages + 22-27 Dec daily plan. Evidence-graded readiness: ready-to-produce, NOT complete/live/earning until Episode 1 proof + proof week + publish receipt.
- Run: `python3 main.py --jarvis-status` | `python3 main.py --daily-plan` | `python3 director_runtime.py team|plan|status`
- HF (SamSmiith007) + Neon connectors live-verified 2026-12-21 via secure vault; Flow hero proof PASS (watermark/commercial gate); deploy = HF Spaces + GitHub Actions + Cloudflare Workers + Neon; social OAuth prep only, no publish.

## Test candidates (Owner-approved 2026-12-22, NOT live)
- HyperFrames (`packaging` stage): Apache-2.0 HTML->MP4 for Shorts/titles/end-cards/brand Reels only; template `templates/hyperframes/nightfall-ward7-endcard.html`. Not character animation/lip-sync.
- WhisperX (`subtitles` + `qc_upscale`): word timestamps/diarization candidate; Hindi accuracy + exact checkpoint licences unproved, monetised routing blocked.
- Chatterbox Hindi (`voice`): MIT Hindi voice candidate; emotion/continuity/speed unproved, original synthetic references only, no real/celebrity cloning, AI-voice disclosure required.
- Router gate: `status=test_candidate` providers are never selected by default (`test_candidate_proof_gates_pending`); explicit `allow_test_candidates=True` is test-only. Fish Speech/AudioCraft remain excluded from monetised routing. No installs/model downloads/spending in this increment.
