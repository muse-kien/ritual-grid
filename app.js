// ritual-grid — browser wiring (DOM + localStorage). All math lives in logic.js.
import {
  toggleHabitDate,
  computeStreaks,
  buildHeatmapGrid,
  computeWeeklyCompletionRate,
  validateBackupPayload,
  createHabit,
  toISODate,
  addDays,
  weekday,
} from "./logic.js";

const STORAGE_KEY = "ritual-grid-v1";
const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

const $ = (sel) => document.querySelector(sel);
const todayISO = () => toISODate(new Date());

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { habits: [], completions: {} };
    const parsed = JSON.parse(raw);
    const check = validateBackupPayload({
      app: "ritual-grid",
      version: 1,
      habits: parsed.habits || [],
      completions: parsed.completions || {},
    });
    if (!check.ok) return { habits: [], completions: {} };
    return { habits: parsed.habits, completions: parsed.completions };
  } catch {
    return { habits: [], completions: {} };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();
// Normalise completions to Sets for the logic layer.
function completionsAsSets() {
  const map = {};
  for (const [id, dates] of Object.entries(state.completions)) {
    map[id] = new Set(dates);
  }
  return map;
}

function completionsFromSets(map) {
  const out = {};
  for (const [id, set] of Object.entries(map)) {
    out[id] = [...set].sort();
  }
  return out;
}

// ---- weekday pill picker (add-habit form) ----
const picked = new Set([0, 1, 2, 3, 4, 5, 6]); // default: daily
function renderPills() {
  const wrap = $("#weekday-pills");
  wrap.innerHTML = "";
  DOW_LABELS.forEach((label, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pill";
    b.textContent = DOW_SHORT[i];
    b.title = label;
    b.setAttribute("aria-pressed", String(picked.has(i)));
    b.addEventListener("click", () => {
      if (picked.has(i)) picked.delete(i);
      else picked.add(i);
      renderPills();
    });
    wrap.appendChild(b);
  });
}

$("#add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#habit-name").value.trim();
  if (!name || picked.size === 0) return;
  state.habits.push(createHabit(name, [...picked]));
  $("#habit-name").value = "";
  saveState();
  render();
});

// ---- rendering ----
function habitScheduleText(habit) {
  if (habit.scheduleWeekdays.length === 7) return "Every day";
  return habit.scheduleWeekdays.map((d) => DOW_LABELS[d]).join(" · ");
}

function renderToday() {
  const today = todayISO();
  const sets = completionsAsSets();
  const active = state.habits.filter((h) => !h.archived);
  const scheduled = active.filter((h) => h.scheduleWeekdays.includes(weekday(today)));
  const done = scheduled.filter((h) => sets[h.id]?.has(today)).length;
  const pct = scheduled.length === 0 ? 100 : Math.round((done / scheduled.length) * 100);
  $("#today-meta").textContent =
    new Date(today + "T00:00:00Z").toLocaleDateString(undefined, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }) +
    ` — ${done} of ${scheduled.length} scheduled habits done`;
  const fill = $("#today-fill");
  fill.style.width = pct + "%";
  fill.classList.toggle("full", pct === 100 && scheduled.length > 0);
  $("#today-label").textContent = pct + "% today";
}

function renderHeatmap() {
  const grid = buildHeatmapGrid(state.habits, completionsAsSets(), todayISO(), 84);
  const el = $("#heatmap");
  el.innerHTML = "";
  for (const cell of grid) {
    const div = document.createElement("div");
    div.className = "cell";
    if (cell.ratio === 1 && cell.scheduledCount > 0) div.classList.add("l3");
    else if (cell.ratio >= 0.5) div.classList.add("l2");
    else if (cell.ratio > 0) div.classList.add("l1");
    div.title = `${cell.dateISO}: ${cell.completedCount}/${cell.scheduledCount} scheduled habits done`;
    el.appendChild(div);
  }
}

function stripDayButton(habit, dateISO, sets) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "strip-day";
  const d = new Date(dateISO + "T00:00:00Z");
  const isScheduled = habit.scheduleWeekdays.includes(weekday(dateISO));
  const isDone = sets[habit.id]?.has(dateISO);
  const isToday = dateISO === todayISO();
  if (!isScheduled) b.classList.add("rest");
  if (isDone) b.classList.add("done");
  if (isToday) b.classList.add("today");
  b.innerHTML = `<span class="dow">${DOW_LABELS[weekday(dateISO)]}</span><span class="dom num">${d.getUTCDate()}</span>`;
  b.title = `${dateISO}${isScheduled ? "" : " (rest day)"}${isDone ? " — done" : ""}`;
  b.setAttribute("aria-pressed", String(!!isDone));
  b.addEventListener("click", () => {
    const next = toggleHabitDate(completionsAsSets(), habit.id, dateISO);
    state.completions = completionsFromSets(next);
    saveState();
    render();
  });
  return b;
}

function habitRow(habit, sets) {
  const today = todayISO();
  const done = sets[habit.id] || new Set();
  const { currentStreak, longestStreak } = computeStreaks(done, habit.scheduleWeekdays, today);
  const weekly = computeWeeklyCompletionRate(habit, done, today);

  const row = document.createElement("div");
  row.className = "habit";

  const top = document.createElement("div");
  top.className = "habit-top";

  const ring = document.createElement("button");
  ring.type = "button";
  ring.className = "check-ring" + (done.has(today) ? " done" : "");
  ring.textContent = "✓";
  ring.title = done.has(today) ? "Done today — tap to undo" : "Tap to check in today";
  ring.setAttribute("aria-pressed", String(done.has(today)));
  ring.addEventListener("click", () => {
    const next = toggleHabitDate(completionsAsSets(), habit.id, today);
    state.completions = completionsFromSets(next);
    saveState();
    render();
  });

  const nameWrap = document.createElement("div");
  const nameEl = document.createElement("div");
  nameEl.className = "habit-name";
  nameEl.textContent = habit.name;
  const schedEl = document.createElement("div");
  schedEl.className = "habit-schedule";
  schedEl.textContent = habitScheduleText(habit);
  nameWrap.append(nameEl, schedEl);

  const stats = document.createElement("div");
  stats.className = "habit-stats num";
  stats.innerHTML = `
    <div class="stat"><b>${currentStreak}</b><span>day streak</span></div>
    <div class="stat"><b>${longestStreak}</b><span>best</span></div>
    <div class="stat"><b>${weekly.pct}%</b><span>this week</span></div>`;

  top.append(ring, nameWrap, stats);
  row.appendChild(top);

  const strip = document.createElement("div");
  strip.className = "strip";
  for (let i = 6; i >= 0; i--) {
    strip.appendChild(stripDayButton(habit, addDays(today, -i), sets));
  }
  row.appendChild(strip);

  const actions = document.createElement("div");
  actions.className = "habit-actions";

  const renameBtn = document.createElement("button");
  renameBtn.type = "button";
  renameBtn.textContent = "Rename";
  renameBtn.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "text";
    input.value = habit.name;
    input.maxLength = 80;
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "Save";
    save.className = "primary";
    const commit = () => {
      const v = input.value.trim();
      if (v) {
        habit.name = v;
        saveState();
        render();
      }
    };
    save.addEventListener("click", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") commit();
      if (e.key === "Escape") render();
    });
    actions.replaceChildren(input, save);
    input.focus();
    input.select();
  });

  const moveUp = document.createElement("button");
  moveUp.type = "button";
  moveUp.textContent = "↑ Move up";
  moveUp.disabled = state.habits.indexOf(habit) === 0;
  moveUp.addEventListener("click", () => {
    const i = state.habits.indexOf(habit);
    if (i > 0) {
      [state.habits[i - 1], state.habits[i]] = [state.habits[i], state.habits[i - 1]];
      saveState();
      render();
    }
  });

  const moveDown = document.createElement("button");
  moveDown.type = "button";
  moveDown.textContent = "↓ Move down";
  moveDown.disabled = state.habits.indexOf(habit) === state.habits.length - 1;
  moveDown.addEventListener("click", () => {
    const i = state.habits.indexOf(habit);
    if (i < state.habits.length - 1) {
      [state.habits[i + 1], state.habits[i]] = [state.habits[i], state.habits[i + 1]];
      saveState();
      render();
    }
  });

  const archiveBtn = document.createElement("button");
  archiveBtn.type = "button";
  archiveBtn.textContent = habit.archived ? "Restore" : "Archive";
  archiveBtn.addEventListener("click", () => {
    habit.archived = !habit.archived;
    saveState();
    render();
  });

  actions.append(renameBtn, moveUp, moveDown, archiveBtn);
  row.appendChild(actions);
  return row;
}

function renderHabits() {
  const sets = completionsAsSets();
  const list = $("#habit-list");
  list.innerHTML = "";
  const active = state.habits.filter((h) => !h.archived);
  const archived = state.habits.filter((h) => h.archived);
  for (const h of active) list.appendChild(habitRow(h, sets));
  $("#empty-state").hidden = state.habits.length > 0;
  const archSection = $("#archived-section");
  archSection.hidden = archived.length === 0;
  const archList = $("#archived-list");
  archList.innerHTML = "";
  for (const h of archived) archList.appendChild(habitRow(h, sets));
}

function render() {
  renderPills();
  renderToday();
  renderHeatmap();
  renderHabits();
}

$("#create-first").addEventListener("click", () => {
  $("#habit-name").focus();
});

// ---- export / import ----
$("#export-btn").addEventListener("click", () => {
  const payload = {
    app: "ritual-grid",
    version: 1,
    exportedAt: new Date().toISOString(),
    habits: state.habits,
    completions: state.completions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ritual-grid-backup-" + todayISO() + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
  setMsg("Exported " + state.habits.length + " habit(s).");
});

$("#import-btn").addEventListener("click", () => $("#import-file").click());

$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const msg = $("#data-msg");
  try {
    const parsed = JSON.parse(await file.text());
    const check = validateBackupPayload(parsed);
    if (!check.ok) throw new Error(check.error);
    state = { habits: parsed.habits, completions: parsed.completions };
    saveState();
    render();
    setMsg(
      "Imported " + parsed.habits.length + " habit(s) and their history.",
    );
  } catch (err) {
    msg.textContent = "Import failed: " + err.message + " — current data untouched.";
    msg.classList.add("error");
  }
});

function setMsg(text) {
  const msg = $("#data-msg");
  msg.textContent = text;
  msg.classList.remove("error");
}

render();
