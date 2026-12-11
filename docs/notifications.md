# Internal staff notifications

Approved 2026-12-11: persist first-login notifications and per-account read receipts in `notifications` and `notification_reads`. DBML is authoritative; migration `20261211090000_patient_notifications` adds both tables without changing existing patient/plan data.

After successful patient credential verification, `/api/auth/login` creates `patient_first_login` using a unique `(patient_id, event_type)` key. Repeated or concurrent logins cannot create duplicates. Failed login and developer/staff login do not create patient notifications. Existing accounts have no historical login record: their next successful login after rollout is the first observed login and creates one notification. No historical login timestamp is inferred.

The bell uses `GET /api/doctor/notifications`, with the latest 50 events, total unread count, and `throughId` snapshot. DTO includes only patient ID, current name/HN, event time, safe display text and plan URL. No national ID, lookup, ciphertext or authentication secrets are returned. Date display uses Asia/Bangkok.

`POST /api/doctor/notifications` accepts exactly one positive integer `id` or `throughId`. An ID marks one visible-scope event read; a snapshot marks events up to that ID, leaving newer events unread. Mutations require the existing same-origin JSON protection. Read receipts are idempotent and belong to the server-authenticated staff account; shared accounts share read state. Reading a notification does not confirm clinical plan review or modify a plan.

Notification routes use `staffIdentity` for active doctor/therapist/admin accounts without a required password change, as requested for personnel notifications. Existing patient integration APIs retain their doctor-only `integrationDoctor` guard. Notification reads/mutations preserve demo versus ordinary patient scope; inactive patients are excluded.

The existing bell UI polls every 30 seconds while visible, refreshes on focus/visibility and opening, and offers retry on failure. Requests time out after 10 seconds; stale refresh results cannot overwrite newer ones. Item click persists read state then opens `/doctor/patients/{id}/plan`. Errors leave the item available to retry. Escape returns focus to the bell. No browser push permission or external messaging is used.

Deployment: `npx.cmd prisma migrate deploy --config prisma7.config.ts`, then `npx.cmd prisma generate --config prisma7.config.ts`, then restart the app. Both steps completed against local `more` on 2026-12-11; HTTPS dev server remains on port 3000.

Validation: `node scripts/test-notifications.mjs` passed 43 checks against temporary local PostgreSQL fixtures and HTTPS API/Chrome. Covers authentication failures, patient/anonymous denial, all staff roles, duplicate/concurrent events, scope isolation, read ownership/persistence/snapshot, invalid/cross-origin mutations, safe DTO, mobile/tablet/desktop panel geometry, Escape focus, actual plan navigation, read-all, empty/error/retry states. Only test-created rows are removed. TypeScript, focused lint and production build passed. Physical iPad/Safari remains to check.
