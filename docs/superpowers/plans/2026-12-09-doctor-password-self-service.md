# Doctor Password Self Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Let signed-in doctor staff change the shared staff account password themselves, and configure the local staff login as requested.

**Architecture:** Add a doctor change-password page and menu link. Reuse the existing authenticated password mutation, extending its role check to active staff and patients; verify the current password, hash the replacement with scrypt, conditionally update the row, and rebind the current session. Rename the local shared staff account to `orthodoc` and store a hash of the user-provided password; do not add schema fields.

**Tech Stack:** Next.js 16 App Router route handlers and catch-all doctor page, React client form, existing account security/session helpers, Prisma/PostgreSQL.

**Spec:** User decision in chat (2026-12-09): one shared orthopedics staff account; username `orthodoc`; store the user-provided password as a hash; staff can later change it from the doctor workspace.

## Global Constraints

- `docs/MoRe_Database_scope_1_3 (1).dbml` remains the data authority; no schema changes.
- Next.js code follows installed documentation in `node_modules/next/dist/docs/`.
- Keep patient password behavior unchanged.
- Never log or persist the plain password; use the current scrypt hashing implementation.
- Preserve all unrelated user changes in the working tree.

## Review Focus

- Patient accounts retain patient-only access behavior and existing route.
- Doctor/therapist/admin accounts can change their own password after current-password verification.
- Wrong current password, mismatched confirmation, same-as-current, inactive account, and concurrent password update are rejected without changing the stored hash.
- Session remains valid only with the newly bound hash.
- Shared-account password changes affect all users of that one account, as intended by the user's shared-account decision.

### Task 1: Extend authenticated password update for staff

**Files:** Modify `src/app/api/auth/password/route.ts`; Test via the existing auth integration flow.

- [x] Add a failing assertion for an authenticated doctor changing password successfully, with wrong-password and mismatched-confirmation rejection.
- [x] Run the focused auth integration check and confirm it fails because the route rejects non-patient roles.
- [x] Extend the role guard and conditional database update to patient plus staff roles; retain password verification, scrypt hash, throttling, and session rebinding.
- [x] Run the focused auth integration check and confirm patient and staff behavior passes.

### Task 2: Add doctor password page and navigation

**Files:** Create `src/components/app/doctor-password-form.tsx`; Modify `src/app/doctor/[[...segments]]/page.tsx`, `src/components/app/doctor-shell.tsx`, `docs/ui-map.md`, and `docs/checklist.md`.

- [x] Add a route/UI assertion for the `/doctor/change-password` entry and current/new/confirm fields.
- [x] Render the form through the authenticated doctor page and expose a link in the shared desktop/mobile staff navigation.
- [x] On success, clear inputs and show a confirmation while preserving the newly rebound session.
- [x] Run focused typecheck/lint and browser coverage at desktop/tablet/mobile widths.

### Task 3: Configure the local shared account

**Files:** Local PostgreSQL `users` row only; no checked-in credentials.

- [x] Update the existing local doctor row from `drmore` to `orthodoc` and hash the user-provided password with existing scrypt settings.
- [x] Confirm only the intended row changed and login accepts `orthodoc` with the new password while `drmore` no longer resolves.

**Verification:** `npx tsc --noEmit`; `npx eslint` on touched source; focused doctor auth/browser checks; `git diff --check`.
