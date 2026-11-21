# Loudness and Technical QC

> Status: implemented in code, with a documentation correction. This file was
> cited by PR #263 but was not present on `main`; the measured-QC behaviour ships
> in `src/media/loudnessNormalization.js` and the rehearsal documentation. This
> page records the current contract and points at the authoritative sources — it
> does not add new claims.

## Where the contract lives

| Concern | Source of truth |
|---|---|
| Delivery loudness target, peak limits, corrective loop | `src/media/loudnessNormalization.js` |
| Measured parsing of `ffmpeg` loudnorm/ebur128 output | `src/media/mediaInspectionRunner.js` (`parseLoudnormOutput`) |
| Measurement plumbing into the episode completeness gate | `src/media/episodeCompleteness.js` |
| Executed measurement evidence and its honest limits | `docs/media/REAL_MEDIA_REHEARSAL.md` |
| Loudness unit tests | `tests/loudnessNormalization.test.js`, `tests/episodeCompleteness.test.js` |

## Bounded constants (as shipped)

| Constant | Value | Meaning |
|---|---|---|
| `DELIVERY_TARGET_LUFS` | `-14.0` | Integrated loudness delivery target |
| `QC_MAX_TRUE_PEAK_DBTP` | `-1.0` | Hard ceiling; never relaxed to make a render pass |
| `DELIVERY_TRUE_PEAK_HEADROOM_DBTP` | `-2.5` | Peak target used for the first normalization attempt |
| `MAX_CORRECTIVE_NORMALIZATION_ATTEMPTS` | `3` | Bounded corrective re-render loop |
| `MIN_CORRECTIVE_HEADROOM_DBTP` | `-5.5` | Floor for the stepped peak ceiling |
| `CORRECTIVE_HEADROOM_STEP_DB` | `1.0` | Step size per attempt |

Peak and loudness are jointly reachable only by reducing crest factor, so the
corrective pass normalizes dynamically and iterates the peak ceiling from each
encoded file's own measured true peak. When the target cannot be reached inside
the attempt bound, the run fails with the measured numbers instead of relaxing
a limit.

## Measurement honesty

- Measurements are taken from the **encoded, muxed deliverable**, never from the
  intermediate WAV, and never substituted with constants.
- Unmeasurable audio fails closed with a stable code; a render is never reported
  as conformant on the strength of an assumed value.
- Numbers are only evidence when a retained artifact can be opened and read.
  `artifacts/**` is git-ignored, so a figure quoted without an artifact name is
  a local measurement, not inspectable evidence.
- `docs/media/REAL_MEDIA_REHEARSAL.md` records that **no CI run has yet retained
  a passing artifact**; the measurements there are explicitly labelled
  author-local and NOT artifact-backed.

## Related

- `docs/media/MEDIA_INSPECTION_RUNNER.md` — inspection contract
- `docs/media/FFMPEG_ASSEMBLY_EXECUTOR.md` — assembly and where QC gates run
- Slice history: S-M41-01 (completeness gate), S-M43-01 (measured technical QC),
  S-M44-01 (retained rehearsal evidence)
