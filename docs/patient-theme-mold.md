# MoRe Patient Visual Theme Mold (Home Reference)

Canonical visual system derived from the Patient Home page (`/patient` — `src/components/app/patient-home.css` and `src/app/globals.css`). Use this document as the design mold for all Patient workspace pages so every screen shares one unmistakable color language, elevation hierarchy, and state grammar.

## 1. Semantic Color Rules

Every accent color carries a fixed clinical/UX meaning — never use accent colors purely as decoration:

| Meaning / State | Light Tokens | Dark Tokens | Usage |
| --- | --- | --- | --- |
| **Focal / Primary Action / Active** | `linear-gradient(135deg, #0f6f42 0%, #137c4b 48%, #1d8a7e 100%)`, `--ui-primary: #137c4b`, `--ui-primary-dark: #0f6f42`, `--ui-primary-soft: #e1f4e8`, text `#ffffff` | `linear-gradient(135deg, #2ca095 0%, #3cb8ae 58%, #4ac4ce 100%)`, `--ui-primary: #3cb8ae`, `--ui-primary-dark: #67ccc4`, `--ui-primary-soft: #163a3d`, text `#0b151c` | Primary hero card, active plan / history focal headers, primary CTA pills (`เริ่มฝึกท่านี้`), today capsule spotlight, strong accuracy highlights (≥80%). |
| **Completed / Achievement (MUST BE GOLDEN)** | `--ui-gold: #d4a017`, `--ui-gold-bright: #f2c94c`, `--ui-gold-ink: #735308`, `--ui-gold-muted: #8f680c`, `--ui-gold-soft: #faf0c8`, `--ui-gold-surface: #fdfaf0`, `--ui-gold-tint: #fbf6e2`, `--ui-gold-line: #e3c567`, `--ui-gold-line-soft: #efe0a6` | `--ui-gold: #e2b63b`, `--ui-gold-bright: #f7da74`, `--ui-gold-ink: #f8e396`, `--ui-gold-muted: #f2cf66`, `--ui-gold-soft: rgb(226 182 59 / 16%)`, `--ui-gold-surface: #1d2520`, `--ui-gold-tint: rgb(226 182 59 / 9%)`, `--ui-gold-line: rgb(226 182 59 / 40%)` | **Reserved strictly for completed exercises, completed daily plans (`100%`), completed sets (`ครบตามแผน` / `ครบเป้า`), and streak flame milestones.** Includes brushed metallic gold check badge (`linear-gradient(145deg, #f6d86b 0%, #d4a017 62%, #b9870c 100%)`) + champagne-gold gradient card wash. |
| **In Progress / Partial Saved / Informational** | `--ui-blue: #2a66a8`, `--ui-blue-soft: #e6eff8` | `--ui-blue: #87baf1`, `--ui-blue-soft: #182f45` | Exercises/sessions started with saved partial sets (`กำลังฝึก` / `บันทึกแล้ว`), cumulative longitudinal info tiles, and keyboard focus rings (`outline: 3px solid var(--ui-blue)`). |
| **Neutral / Surface** | `--background: #f4faf6`, `--foreground: #143024`, `--ui-surface: #ffffff`, `--ui-soft: #f7fcf8`, `--ui-muted: #4e6a5b`, `--ui-line: #cfe5d6`, `--ui-line-soft: #e2f0e7` | `--background: #0B151C`, `--foreground: #E7F0F5`, `--ui-surface: #12212B`, `--ui-soft: #182c38`, `--ui-muted: #a6bac6`, `--ui-line: #304754`, `--ui-line-soft: #243945` | Page backdrop, secondary cards, collapsible tray background, unstarted states, and high-contrast body text. |

## 2. Core Component Molds

1. **Focal Hero / Section Header Card**
   - Emerald-teal signature gradient (`#0f6f42 -> #137c4b -> #1d8a7e`) with subtle top-right radial light bloom (`rgb(255 255 255 / 16%)`) and soft corner ring accent (`::after`).
   - Switches to **Warm Champagne-Gold Achievement** (`--ui-gold-surface`, `1.5px solid var(--ui-gold-line)`) when the daily target or card is 100% completed.
   - Any nested metric tiles inside an emerald-teal hero MUST use solid `--ui-surface` backgrounds with dark `--foreground` ink (never muddy translucent tiles on gradients) to guarantee WCAG AAA readability.
   - Primary action or collapse toggle on emerald-teal headers uses the **inverted crisp white pill** (`background: var(--ui-on-primary); color: var(--ui-primary-dark)`).

2. **Unified Collapsible Section Box**
   - Single outer card (`border-radius: 18px`, `border: 1px solid var(--ui-line)`, `overflow: hidden`) pairing a header bar with a toggleable lower tray (`background: var(--ui-soft)` + `border-top: 1px solid var(--ui-line-soft)`).
   - Used for Active Plan (`/patient/exercises`), Today's Exercises (`/patient/progress`), and Training History (`/patient/progress`).

3. **Completed vs. In-Progress Row & Card Styling**
   - **Completed (`data-complete="true"` / `data-status="completed"`):** Brushed metallic gold icon medallion (`linear-gradient(145deg, #f6d86b 0%, #d4a017 62%, #b9870c 100%)` with white `Check` / `CheckCircle2`), champagne-gold gradient card wash, `1.5px solid var(--ui-gold-line)` border, gold status pill (`ครบตามแผน` / `ครบเป้า`), and gold-accented action link.
   - **In-Progress (`data-status="in_progress"`):** Soft clinical-blue gradient wash (`--ui-blue-soft` -> `--ui-surface`), soft blue icon tile (`BookmarkCheck`), blue border tint, and blue `กำลังฝึก` status pill.

4. **Typography, Radii & Accessibility**
   - App-wide typeface: self-hosted `Anuphan` with `font-variant-numeric: tabular-nums` on all counts, sets, reps, percentages, and dates.
   - Card radii: `16px–18px`; inner tiles: `12px–14px`; interactive pills/buttons/chips: `999px`.
   - Minimum touch targets: `40px–52px` on primary/secondary buttons; zero horizontal overflow across desktop (`1280px`), tablet (`820px`), and mobile (`390px`); respect `prefers-reduced-motion`.

## 3. Page Role Separation (Zero Redundancy)

- **`/patient` (หน้าหลัก):** Next actionable exercise hero, "Progress in a Nutshell" summary bridging to `/patient/progress`, 7-day consistency/streak calendar, and recent 3 saved sets.
- **`/patient/exercises` (ท่าฝึก):** Active rehabilitation plan reference (emerald-teal collapsible header + exercise info & doctor instructions; no Start button) and alternative plan switcher.
- **`/patient/progress` (ความก้าวหน้า):** Selected-date quality insights hero (reps, form accuracy, all-time totals), unified collapsible today's exercise cards (dual Start + Detail buttons), and unified collapsible training history.
