# Patient-specific angle criteria (updated 2026-12-28)

Doctors/therapists may tune angle ranges per patient plan item. Only angle ranges are overrideable; landmarks, visibility, smoothing, stability, chain guards and MediaPipe/worker behaviour remain engineering code.

## Medical convention vs engine

Current measurement, engine, evaluation, API, storage and UI all use **knee flexion: 0° = straight**, increasing with flexion. `seated-leg-raise` uses definition v2 / criteria v3; current mock uses definition v2 / criteria v9. Torso–thigh remains a separate included angle. Signed hyperextension is unsupported. Legacy overrides with `base_definition_version=1` are converted read-only (`180-angle`, reversing range endpoints) before application; v2 rows are already medical. New saves create immutable v2 rows; original rows remain unchanged. Unknown versions are rejected. See [Knee ROM audit and rollout](knee-flexion-rom.md).

## Storage

- `plan_exercise_criteria` (unique `plan_exercise_id`, base definition/criteria version, author, time, note).
- `plan_exercise_criteria_ranges` (PK `plan_criteria_id, source, side, phase`; phases `start|departure|peak|return|torso`; departure uses `min_value`; `source` currently `image-2d` so future IMU/world profiles never mix definitions).
- Nullable `repetitions.plan_criteria_id` records which override set a saved repetition used.

Rows are immutable and created with a new `plan_exercises`/`rehabilitation_plans` version. No row means the exercise base definition. Existing base criteria, checkpoints, seed and historical results are untouched.

## Resolution

`resolveExerciseCriteria(... planExerciseId)` loads the base definition/checkpoints and applies the side's `plan_exercise_criteria_ranges` overrides to `start`, `correctPeak`, `returned`, `departureMin` and `preparation.torsoThigh`, setting `planCriteriaId`. The recording service validates metric/checkpoint identity, skips base min/max equality only for overridden phases, validates criteria invariants, and stores `plan_criteria_id` on each new repetition. Partial-set resume rejects a different plan criteria set.

## Validation

Server-side (`src/lib/plan-criteria-service.ts`): angles 0–180; range width ≥5°; `peak.min < peak.max < departureMin < start.min < start.max`; return range overlaps start; start/return minimum minus `stabilityEdgeTolerance` stays above `departureMin`; torso min < max. Only the active patient plan's exercises and supported exercises (`seated-leg-raise`) can be edited. The legacy field name `departureMin` means a maximum permitted flexion at departure in current extension exercises (`angle <= departureMin`).

## Doctor UI and effectivity

On `/doctor/patients/[id]/plan` (and the plan block on the profile page), a collapsible “เกณฑ์การวัดมุมเฉพาะผู้ป่วยรายนี้” section lists plan items that have camera criteria. Fields show flexion degrees for the knee phases and the measured torso–thigh angle; there is a side switch for bilateral items, “คืนค่าเริ่มต้น” and server-side validation feedback. Saving creates a new plan version. If today's `rehabilitation_days` row already exists, the new plan/criteria start tomorrow (00:00 Asia/Bangkok); otherwise immediately. Old daily snapshots and saved results keep their original criteria.

## MediaPipe / IMU implications

Changing a threshold changes what is counted as correct or when a repetition starts; it does not improve MediaPipe accuracy. Image-2D angles remain sensitive to side-on camera view, framing and lighting, and must not be treated as goniometry. Ranges near the measurement noise band (±3° quality gate) are rejected by the 5° minimum width and ordering checks. Future IMU thresholds need their own `source` profile and calibration because IMU segment angles use a different definition; never reuse an image-2D range unchanged.

## Verification

Synthetic/service verification only: migration applied; end-to-end service check created a plan override, resolved overridden criteria and confirmed the recording service used them (`start 70–110`, `peak 150–175`, `planCriteriaId` set); browser check logged in as a synthetic doctor, opened the editor, saved flexion values and verified converted DB ranges and status. No physical camera or clinical validation is claimed. Existing integration/recording suites were not fully run in this pass.
