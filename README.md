# Ritual Grid

Offline daily habit tracker with streak math, a 12-week consistency heatmap, and weekly completion rates. No accounts, no network requests, no tracking — everything runs in your browser and is stored only in `localStorage`.

## What it does

- **Habits with schedules** — Add, rename, archive, and reorder habits. Each habit runs daily or on custom weekdays (e.g. Mon/Wed/Fri).
- **One-click check-in** — Tap the ring to check in today. A 7-day rolling strip lets you backfill missed logs within the past week.
- **Honest streaks** — Current and longest streaks count scheduled days only. Unscheduled days are rest days: they never break a streak. (A Mon/Wed/Fri habit done Monday and Wednesday still shows a streak of 2 on Thursday.)
- **12-week heatmap** — An 84-day aggregate grid across all active habits: darker cells mean more of that day's scheduled habits were done.
- **Weekly completion rate** — Each habit shows its trailing-7-day completion percentage against its own schedule.
- **Backup & restore** — Export state to JSON, and import it back. Imports are validated first: a malformed file shows an error and leaves your current data untouched.

## How to run

No build step and no server required. Open `index.html` directly in any modern browser, or serve the folder statically:

```bash
# any static server works, e.g.:
npx serve .
# or
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## How to test

```bash
node test.mjs
```

15 tests cover the pure logic: streak math (including rest days and missed scheduled days), toggling, the 84-day heatmap grid, weekly completion rates, and backup validation (valid payload accepted, 11 malformed payloads rejected).

## Project layout

- `index.html` — UI + Astryx styles (single file, no dependencies)
- `app.js` — browser wiring: rendering, check-ins, `localStorage`, export/import
- `logic.js` — pure, testable habit logic (no DOM, no storage): `toggleHabitDate`, `computeStreaks`, `buildHeatmapGrid`, `computeWeeklyCompletionRate`, `validateBackupPayload`
- `test.mjs` — Node test suite for `logic.js`

## Design

Astryx tokens: calm editorial planner (`--bg-canvas: #F8F8F7`, `--bg-surface: #FFFFFF`, `--text-primary: #151514`, `--border-subtle: #E5E4DF`), 8px grid (24px between sections, 16px row padding), weights 400/500/600, `tabular-nums` for all streak numbers, dates, and percentages. A single iridescent pearl gradient is reserved for a habit's active "completed today" check ring and the 100% daily completion bar. Empty state offers a clean prompt and a "Create First Habit" button.
