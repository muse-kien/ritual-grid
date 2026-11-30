/* ritual-grid — pure logic. Shared by the browser UI (classic script, exposes window.RitualGrid) and the Node tests (CommonJS require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.RitualGrid = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

// ritual-grid — pure, testable habit logic (no DOM, no storage).
// Dates are ISO calendar days ("YYYY-MM-DD") handled in UTC so the math
// never depends on the viewer's timezone.

function isValidISODate(s) {
  if (typeof s !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toISODate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(dateISO, n) {
  const d = new Date(dateISO + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return toISODate(d);
}

// 0 = Sunday … 6 = Saturday (UTC).
function weekday(dateISO) {
  return new Date(dateISO + "T00:00:00Z").getUTCDay();
}

function createHabit(name, scheduleWeekdays) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Habit name must not be empty");
  const days = Array.from(new Set(scheduleWeekdays)).filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6,
  );
  if (days.length === 0) throw new Error("Pick at least one weekday");
  return {
    id:
      "h-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 8),
    name: clean,
    scheduleWeekdays: days.sort((a, b) => a - b),
    archived: false,
    createdAt: toISODate(new Date()),
  };
}

// completionsMap: { [habitId]: Set<string> } of completed ISO dates.
// Returns a NEW map with that habit's set toggled for dateISO (pure).
function toggleHabitDate(completionsMap, habitId, dateISO) {
  if (!isValidISODate(dateISO)) throw new Error("Invalid date: " + dateISO);
  const next = {};
  for (const [k, v] of Object.entries(completionsMap || {})) {
    next[k] = new Set(v);
  }
  const set = next[habitId] ? new Set(next[habitId]) : new Set();
  if (set.has(dateISO)) set.delete(dateISO);
  else set.add(dateISO);
  next[habitId] = set;
  return next;
}

// Most recent scheduled day on or before todayISO (null if none in range).
function mostRecentScheduledDay(scheduleWeekdays, todayISO, lookback = 366) {
  const scheduled = new Set(scheduleWeekdays);
  let day = todayISO;
  for (let i = 0; i < lookback; i++) {
    if (scheduled.has(weekday(day))) return day;
    day = addDays(day, -1);
  }
  return null;
}

// Streaks over SCHEDULED days only: unscheduled (rest) days are skipped
// and never break a streak.
// Returns { currentStreak, longestStreak }.
function computeStreaks(completedDatesSet, scheduleWeekdays, todayISO) {
  const completed = completedDatesSet instanceof Set
    ? completedDatesSet
    : new Set(completedDatesSet || []);
  const scheduled = new Set(scheduleWeekdays);
  if (scheduled.size === 0 || completed.size === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  // Walk backwards over scheduled days from the most recent scheduled day.
  const sorted = [...completed].filter(isValidISODate).sort();
  const earliest = sorted[0];
  const lastScheduled = mostRecentScheduledDay(scheduleWeekdays, todayISO);
  if (!lastScheduled) return { currentStreak: 0, longestStreak: 0 };

  // Current streak: consecutive scheduled days backwards from
  // lastScheduled while completed (rest days skipped, never breaking it).
  let currentStreak = 0;
  let d = lastScheduled;
  while (true) {
    if (!scheduled.has(weekday(d))) {
      d = addDays(d, -1);
      continue;
    }
    if (completed.has(d)) {
      currentStreak += 1;
      d = addDays(d, -1);
    } else break;
  }

  // Longest streak: scan every scheduled day from just before the
  // earliest completion up to lastScheduled, tracking the best run.
  let longestStreak = 0;
  let run = 0;
  let day = lastScheduled;
  const stopBefore = addDays(earliest, -8);
  while (day >= stopBefore) {
    if (!scheduled.has(weekday(day))) {
      day = addDays(day, -1);
      continue;
    }
    if (completed.has(day)) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
    day = addDays(day, -1);
  }
  return { currentStreak, longestStreak };
}

// Ordered (oldest → newest) per-day aggregate for the last `days` days
// ending at endDateISO. ratio is 0 when nothing was scheduled that day.
function buildHeatmapGrid(habits, completionsMap, endDateISO, days = 84) {
  const active = (habits || []).filter((h) => !h.archived);
  const out = [];
  const start = addDays(endDateISO, -(days - 1));
  for (let i = 0; i < days; i++) {
    const dateISO = addDays(start, i);
    const wd = weekday(dateISO);
    let scheduledCount = 0;
    let completedCount = 0;
    for (const h of active) {
      if (!h.scheduleWeekdays.includes(wd)) continue;
      scheduledCount += 1;
      const set = completionsMap?.[h.id];
      const has = set instanceof Set ? set.has(dateISO) : (set || []).includes(dateISO);
      if (has) completedCount += 1;
    }
    out.push({
      dateISO,
      completedCount,
      scheduledCount,
      ratio: scheduledCount === 0 ? 0 : completedCount / scheduledCount,
    });
  }
  return out;
}

// Trailing 7 days ending at endDateISO for one habit.
// Returns { completed, scheduled, pct } (pct is 100 when nothing scheduled).
function computeWeeklyCompletionRate(habit, completedDatesSet, endDateISO) {
  const completed = completedDatesSet instanceof Set
    ? completedDatesSet
    : new Set(completedDatesSet || []);
  const scheduled = new Set(habit.scheduleWeekdays || []);
  let scheduledCount = 0;
  let completedCount = 0;
  for (let i = 0; i < 7; i++) {
    const dateISO = addDays(endDateISO, -i);
    if (!scheduled.has(weekday(dateISO))) continue;
    scheduledCount += 1;
    if (completed.has(dateISO)) completedCount += 1;
  }
  return {
    completed: completedCount,
    scheduled: scheduledCount,
    pct: scheduledCount === 0 ? 100 : Math.round((completedCount / scheduledCount) * 100),
  };
}

// Validate a backup payload before import. Never throws; returns
// { ok: true } or { ok: false, error }.
function validateBackupPayload(jsonObj) {
  if (!jsonObj || typeof jsonObj !== "object" || Array.isArray(jsonObj)) {
    return { ok: false, error: "Backup must be a JSON object" };
  }
  if (jsonObj.app !== "ritual-grid") {
    return { ok: false, error: "Not a ritual-grid backup (missing app marker)" };
  }
  if (!Array.isArray(jsonObj.habits)) {
    return { ok: false, error: "Backup habits must be an array" };
  }
  if (!jsonObj.completions || typeof jsonObj.completions !== "object" || Array.isArray(jsonObj.completions)) {
    return { ok: false, error: "Backup completions must be an object" };
  }
  const ids = new Set();
  for (const h of jsonObj.habits) {
    if (!h || typeof h !== "object") return { ok: false, error: "Each habit must be an object" };
    if (typeof h.id !== "string" || h.id.length === 0) return { ok: false, error: "Each habit needs a string id" };
    if (ids.has(h.id)) return { ok: false, error: "Duplicate habit id: " + h.id };
    ids.add(h.id);
    if (typeof h.name !== "string" || h.name.trim().length === 0) {
      return { ok: false, error: "Habit " + h.id + " needs a non-empty name" };
    }
    if (
      !Array.isArray(h.scheduleWeekdays) ||
      h.scheduleWeekdays.length === 0 ||
      h.scheduleWeekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
    ) {
      return { ok: false, error: "Habit " + h.id + " needs valid scheduleWeekdays (0-6)" };
    }
    if (h.archived !== undefined && typeof h.archived !== "boolean") {
      return { ok: false, error: "Habit " + h.id + " archived must be a boolean" };
    }
  }
  for (const [habitId, dates] of Object.entries(jsonObj.completions)) {
    if (!Array.isArray(dates)) {
      return { ok: false, error: "Completions for " + habitId + " must be an array" };
    }
    for (const d of dates) {
      if (!isValidISODate(d)) {
        return { ok: false, error: "Invalid completion date " + JSON.stringify(d) + " for " + habitId };
      }
    }
  }
  return { ok: true };
}

  return { isValidISODate, toISODate, addDays, weekday, createHabit, toggleHabitDate, computeStreaks, buildHeatmapGrid, computeWeeklyCompletionRate, validateBackupPayload };
});
