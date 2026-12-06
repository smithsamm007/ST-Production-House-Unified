# Character Identity Reference Sets & Persistent World/Story Continuity (Gaps G6 & G7 / M3)

## Overview
Implements Blueprint §19.3, §19.8 (M3), and §19.10 (G6 & G7) by linking verified `character_continuity_record_v1` definitions (`src/characters/characterContinuity.js`) and versioned fictional world bibles directly to visual scene requests and M3 cross-scene consistency checks.

## Persistence (`sql/052_character_world_continuity.sql`)
- `director_world_continuity`: Versioned, SHA-256 content-hashed universe bible and canonical story rules per `(owner_id, director_id, world_key, version)`.
- `director_character_references`: Binds a verified character version to a real reference asset digest (`turnaround_sheet`, `key_pose`, `expression_sheet`, `outfit_reference`), appearance/wardrobe anchors, and palette tokens.
- `scene_continuity_bindings`: Links a production run scene (`scene_id`, `scene_plan_ref`, `visual_request_id`) to exact world bible and character reference hashes (`binding_sha256`).
- All three tables enforce `FORCE ROW LEVEL SECURITY` scoped by `forge_director_role_for_agent(director_id)`.

## M3 Continuity Verification Laws
1. **Cross-Director Isolation:** Mixing a world bible, character record, reference descriptor, or visual request across Directors fails closed with `CONTINUITY_DIRECTOR_ISOLATION_VIOLATION`.
2. **Honest Reference & Frame Status:** Scene bindings never claim `VERIFIED` on creation — they begin `UNVERIFIED` until all bound reference assets are `VERIFIED` and post-render frame comparisons verify zero appearance drift (`M3_FRAME_COMPARISON_PENDING` otherwise).
3. **Drift Detection:** Mutating a character's reference asset hash across scenes in the same production run fails closed with `M3_CHARACTER_REFERENCE_DRIFT`.

## API Endpoints (`/api/continuity`, Owner-Authenticated + CSRF)
- `GET/POST /api/continuity/worlds`
- `GET/POST /api/continuity/character-references`
- `POST /api/continuity/scene-bindings`
- `POST /api/continuity/evaluate-m3`
