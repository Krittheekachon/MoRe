# Knee Flexion ROM: audit, representation and rollout — 2026-12-28

## Medical definition and scope

Current knee measurements use **0° = full extension**, increasing with flexion. The supplied landmarks are HIP–KNEE–ANKLE (left 23/25/27, right 24/26/28). `jointAngle` remains the generic geometric included angle needed by torso and legacy definitions. `measurementAngle` converts a versioned knee definition using `180 - includedAngle`. Image coordinates are scaled by actual capture width/height before the dot product; world coordinates use all three axes. Missing/low-confidence/non-finite/zero-length vectors and invalid image sizes return no measurement. No pose model or IMU change.

Unsigned three-point geometry **does not distinguish hyperextension from flexion**. Negative inputs are rejected; there is no signed hyperextension output or inferred anatomical sign. Physical-camera accuracy, oblique projection error and clinical interpretation still require medical/device validation.

## Audit and implementation locations

| Area | Original representation / change |
| --- | --- |
| `src/lib/pose/cycle.ts`, `engines/angle-return.ts` | Included angle increased during extension. Current opt-in knee definitions measure flexion, depart downward and keep minimum flexion as the extension endpoint. Legacy definitions retain their original behavior. |
| `pose/types.ts`, `pose/knee-angle.ts`, `pose/exercises/` and `camera-test-adapter.ts` | Added explicit runtime convention, centralized geometry/range/history conversion and new active versions. Retained immutable legacy definitions. |
| `pose/exercises/knee-preparation.ts`, `pose/landmark-labels.ts`, `components/app/knee-camera.tsx` | Knee preparation/current/debug/labels use medical measurement. Torso calls remain geometric included angles. Simulation uses bound ranges; departure debug shows `<=`. Patient labels remain hidden and the gray/green guide is unchanged. |
| `src/lib/audio/knee-audio.ts` | Return-direction and encouragement boundaries are mirrored for decreasing flexion; old audio fixtures still supported. |
| `src/lib/plan-criteria.ts`, `plan-criteria-service.ts`, `training-service.ts`, `training-types.ts`, `components/app/doctor-plan-criteria.tsx` | UI, API and current override rows use flexion directly. Legacy rows are converted read-only by `base_definition_version`; new immutable rows are tagged v2. Validation orders extension target below departure and starting flexion. No UI double conversion. |
| `src/lib/pose/approved-criteria.ts`, `recording-service.ts` | Bind new metric/checkpoint versions, normalize historical doctor overrides, validate medical cycles and persist medical values. `angular_excursion_deg` uses the existing column for start-to-extension-endpoint excursion on new v2 results. Reject mixed-version saves and protect legacy partial sets. |
| `src/lib/results-service.ts`, `patient-progress.ts` | Identify legacy records by exercise code + metric code + full landmark triple + definition version + reference axis. Convert known v1 results once when reading; v2 values pass through. Unknown knee definitions are withheld from medical graphs and reported in session/history warnings; stored values and historical correctness remain unchanged. Non-knee metrics are not converted. |
| `components/app/results-views.tsx`, `doctor-patient-session-detail.tsx` | History, tables, summaries and charts consume normalized medical DTOs. Name extension-endpoint values explicitly; add start-to-endpoint excursion, full-extension zero baseline, convention explanation and unknown-definition warning. MAX means the maximum of the recorded endpoint values, not better extension and not maximum flexion across all frames. |
| `prisma/seed.mjs`, `src/lib/demo-seed.ts`, `scripts/sync-camera-criteria.mjs` | Provision additive v2 metrics and new criteria rows without rewriting old checkpoints/results. Current mock provisioning uses v2 metrics / criteria v9. |
| `scripts/test-knee-flexion*.mjs`, smoothing/readiness/audio/version regression scripts, `.github/workflows/ci-cd.yml` | New geometry/engine/history/persistence checks and medical regression expectations. Pure knee tests added to CI; DB test is explicitly isolated. |

## Equivalent thresholds, not a new clinical prescription

| Knee phase | Legacy included angle | Current medical flexion |
| --- | --- | --- |
| Start | 60–115° | 65–120° |
| Departure | >=125° | <=55° |
| Correct extension endpoint | 155–180° | 0–25° |
| Return | 60–118° | 62–120° |
| Torso–thigh | 80–130° | unchanged 80–130° included torso angle |

For custom knee ranges `[a,b]`, the equivalent range is `[180-b,180-a]`. The temporal gates, confidence, stability, interruptions, completed-repetition counting and correctness are preserved. `peakAngle` / `peak_angle_deg` keep their existing field names for compatibility: for current extension definitions they mean **minimum flexion reached during extension**, not maximum flexion. Excursion is `startAngle - peakAngle`, not a full continuously sampled ROM envelope.

## Database and historical policy

No schema migration or column is added. Existing metadata makes the distinction explicit:

- `seated-leg-raise`: old metric definition v1 / criteria v1–2; current definition v2 / criteria v3.
- `demo-knee-extension`: old metric definition v1 / criteria v1–8; current definition v2 / criteria v9.
- Existing plan overrides: `base_definition_version=1` stays stored in included angles and converts on read. New overrides use v2 medical angles.
- Existing results and correctness are immutable. Read-only source DB audit found 103 v1 knee metric results (97 demo, 6 seated-leg-raise) identifiable by the above metadata; it did not modify rows or expose patient identities.
- Unknown knee definitions are not guessed. The raw records remain in the database; the UI warns and excludes their numeric values from medical graphs.
- Partially saved legacy sets are protected by a 409 instead of appending differently defined values. Clinicians/operators must choose an explicit transition for these sets; this change does not cancel, reset or delete them.

**The original database has not been seeded or migrated by this task.** Before enabling new real-patient recording, review/approve adding the new catalog definitions to the target database and take the normal backup. The repository's catalog seed now adds the v2 metrics / v3 criteria; without provisioning them the existing fail-closed camera criteria guard returns unavailable. Do not backfill numeric history or re-label legacy rows as v2. Deploy/restart web code and provision catalog together; old open camera tabs must reload before new recording.

## Verification

- `node scripts/test-knee-flexion.mjs`: 1,045 checks; exact 0/30/60/90/120/135° vectors, both legs, reflection, multiple capture aspect ratios and world-3d; bad/incomplete landmarks; knee-versus-torso separation; directional repetition equivalence, correct/incorrect/boundary endpoints, interruption, history versioning and legacy doctor overrides.
- `node scripts/test-knee-flexion-db.mjs`: 20 checks on a newly created, disposable `more_rom_test_*` database on the dedicated loopback sandbox PostgreSQL (port 5540). Covers real service save/re-evaluation/summary, v2 storage/excursion, idempotent retries, invalid/mixed payloads, old partial-set protection, historical conversion, unknown definitions, progress DTOs, immutable doctor plan versioning, seed idempotency and unchanged legacy rows. Test database removed after verification; no original-database writes. Requires the local sandbox credential file, which is ignored and never printed.
- Existing suites: engines 18, feedback 79, tracking 31, smoothing 48, readiness 369, chain continuity 1,440, preparation 87, countdown 110, audio 117; IMU protocol 9 passes unchanged.
- Chromium actual-component presentation fixture: 59 checks, 48 viewport/theme/font cases across phone, tablet portrait/landscape and desktop. Doctor editor showed medical 0–20° directly; patient history showed saved 15° / 35°; legacy 165° appeared as 15°; unknown data warned; chart SVG included a 0° baseline. Screenshots inspected. Temporary fixture route removed.
- TypeScript and focused ESLint passed. Production build result is recorded in `docs/checklist.md` after completion.

These are software/synthetic tests, not physical-camera or clinical accuracy validation. The existing pg concurrent-query deprecation warning appeared during Prisma service tests; it did not fail them. No Superpowers workflow was used.

## Items requiring clinical/operator confirmation

1. Signed hyperextension definition, calibration and measurement plane if negative ROM is required.
2. Actual-device/human-motion validation and interpretation of projected 2D versus anatomical ROM.
3. Whether new clinical target ranges are desired; this implementation only converts the existing physical thresholds.
4. The rollout date, new catalog provisioning and treatment of partially saved legacy sets before enabling patient use.
