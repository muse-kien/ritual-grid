// Tests for ritual-grid logic.js — run: node test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { toggleHabitDate, computeStreaks, buildHeatmapGrid, computeWeeklyCompletionRate, validateBackupPayload, isValidISODate, addDays, weekday } = require('./logic.js');

// 2026-11-30 is a Monday. Week of Mon 2026-11-30 … Sun 2026-12-06.
const MON = "2026-11-30";
const TUE = "2026-12-01";
const WED = "2026-12-02";
const THU = "2026-12-03";
const FRI = "2026-12-04";

test("weekday() matches the calendar (2026-11-30 is a Monday)", () => {
  assert.equal(weekday(MON), 1);
  assert.equal(weekday("2026-12-06"), 0); // Sunday
});

test("isValidISODate rejects bad dates", () => {
  assert.equal(isValidISODate("2026-02-30"), false);
  assert.equal(isValidISODate("2026-13-01"), false);
  assert.equal(isValidISODate("30/11/2026"), false);
  assert.equal(isValidISODate("2026-11-30"), true);
  assert.equal(isValidISODate(null), false);
});

// Acceptance 1: Mon/Wed/Fri habit done Mon + Wed, checked Thu -> current 2.
test("acceptance 1: rest days do not break the streak", () => {
  const done = new Set([MON, WED]);
  const { currentStreak, longestStreak } = computeStreaks(done, [1, 3, 5], THU);
  assert.equal(currentStreak, 2);
  assert.equal(longestStreak, 2);
});

test("streak: missed scheduled day breaks the current streak", () => {
  // Daily habit, done Mon + Tue, missed Wed, done Thu. Checked Thu.
  const done = new Set([MON, TUE, THU]);
  const { currentStreak, longestStreak } = computeStreaks(
    done, [0, 1, 2, 3, 4, 5, 6], THU,
  );
  assert.equal(currentStreak, 1); // only Thu
  assert.equal(longestStreak, 2); // Mon-Tue run
});

test("streak: today scheduled but not done yet -> current 0, longest kept", () => {
  const done = new Set([MON, TUE]);
  const { currentStreak, longestStreak } = computeStreaks(
    done, [0, 1, 2, 3, 4, 5, 6], WED,
  );
  assert.equal(currentStreak, 0);
  assert.equal(longestStreak, 2);
});

test("streak: no completions -> 0/0", () => {
  assert.deepEqual(computeStreaks(new Set(), [1, 3, 5], THU), {
    currentStreak: 0,
    longestStreak: 0,
  });
});

test("streak: weekend-only habit skips weekdays entirely", () => {
  // Sat 2026-11-28 + Sun 2026-11-29 done, checked Mon 2026-11-30.
  const done = new Set(["2026-11-28", "2026-11-29"]);
  const { currentStreak } = computeStreaks(done, [0, 6], MON);
  assert.equal(currentStreak, 2);
});

test("streak: longest run across a gap", () => {
  // Mon/Wed/Fri: done Mon 23 + Wed 25, missed Fri 27, done Mon 30.
  const done = new Set(["2026-11-23", "2026-11-25", MON]);
  const { currentStreak, longestStreak } = computeStreaks(done, [1, 3, 5], MON);
  assert.equal(currentStreak, 1); // only Mon 30 after the missed Fri
  assert.equal(longestStreak, 2); // Mon 23 + Wed 25 run
});

test("toggleHabitDate toggles and is pure (does not mutate input)", () => {
  const before = { h1: new Set([MON]) };
  const after = toggleHabitDate(before, "h1", TUE);
  assert.equal(after.h1.has(TUE), true);
  assert.equal(after.h1.has(MON), true);
  assert.equal(before.h1.has(TUE), false); // input untouched
  const again = toggleHabitDate(after, "h1", TUE);
  assert.equal(again.h1.has(TUE), false);
  assert.equal(again.h1.has(MON), true);
});

test("toggleHabitDate rejects invalid dates", () => {
  assert.throws(() => toggleHabitDate({}, "h1", "2026-02-30"), /Invalid date/);
});

test("buildHeatmapGrid: 84 days, ratios respect schedules", () => {
  const habits = [
    { id: "h1", scheduleWeekdays: [1, 3, 5], archived: false },
    { id: "h2", scheduleWeekdays: [0, 1, 2, 3, 4, 5, 6], archived: false },
    { id: "h3", scheduleWeekdays: [1], archived: true }, // archived: ignored
  ];
  const completions = { h1: new Set([MON]), h2: new Set([MON]) };
  const grid = buildHeatmapGrid(habits, completions, MON, 84);
  assert.equal(grid.length, 84);
  assert.equal(grid[0].dateISO, addDays(MON, -83));
  assert.equal(grid[83].dateISO, MON);
  const today = grid[83];
  assert.equal(today.scheduledCount, 2);
  assert.equal(today.completedCount, 2);
  assert.equal(today.ratio, 1);
  // A Sunday in range: only h2 scheduled (h1 is Mon/Wed/Fri).
  const sunday = grid.find((c) => c.dateISO === "2026-11-29");
  assert.equal(sunday.scheduledCount, 1);
  assert.equal(sunday.completedCount, 0);
  assert.equal(sunday.ratio, 0);
});

test("computeWeeklyCompletionRate: trailing 7 days", () => {
  const habit = { scheduleWeekdays: [1, 3, 5] };
  // Week ending Thu 2026-12-03: scheduled Fri 27, Mon 30, Wed 2. Done Mon + Wed.
  const done = new Set([MON, WED]);
  const r = computeWeeklyCompletionRate(habit, done, THU);
  assert.deepEqual(r, { completed: 2, scheduled: 3, pct: 67 });
});

test("computeWeeklyCompletionRate: nothing scheduled -> pct 100", () => {
  const habit = { scheduleWeekdays: [] };
  const r = computeWeeklyCompletionRate(habit, new Set(), "2026-12-02");
  assert.deepEqual(r, { completed: 0, scheduled: 0, pct: 100 });
});

test("validateBackupPayload accepts a good backup", () => {
  const payload = {
    app: "ritual-grid",
    version: 1,
    habits: [
      { id: "h1", name: "Read", scheduleWeekdays: [1, 3, 5], archived: false },
    ],
    completions: { h1: [MON, WED] },
  };
  assert.deepEqual(validateBackupPayload(payload), { ok: true });
});

test("validateBackupPayload rejects malformed payloads", () => {
  const bad = [
    null,
    "nope",
    [],
    { app: "other-app", habits: [], completions: {} },
    { app: "ritual-grid", habits: "x", completions: {} },
    { app: "ritual-grid", habits: [], completions: [] },
    { app: "ritual-grid", habits: [{ id: "h1" }], completions: {} },
    { app: "ritual-grid", habits: [{ id: "h1", name: "  ", scheduleWeekdays: [1] }], completions: {} },
    { app: "ritual-grid", habits: [{ id: "h1", name: "X", scheduleWeekdays: [7] }], completions: {} },
    { app: "ritual-grid", habits: [{ id: "h1", name: "X", scheduleWeekdays: [1] }], completions: { h1: ["2026-02-30"] } },
    { app: "ritual-grid", habits: [{ id: "h1", name: "X", scheduleWeekdays: [1] }, { id: "h1", name: "Y", scheduleWeekdays: [1] }], completions: {} },
  ];
  for (const p of bad) {
    const r = validateBackupPayload(p);
    assert.equal(r.ok, false, "expected rejection for " + JSON.stringify(p));
    assert.equal(typeof r.error, "string");
  }
});
