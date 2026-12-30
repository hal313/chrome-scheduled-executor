// Pure schedule helpers. No chrome.* APIs here, so they can be unit tested in Node.

/**
 * Parse "HH:MM" (24h) into minutes since midnight. Returns null if invalid.
 * @param {string} hhmm
 * @returns {number|null}
 */
export function parseTime(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Is `date` (local time) inside the [start, stop) window, on any day?
 *
 * - start < stop: a normal same-day window, e.g. 09:00-17:00.
 * - start > stop: the window crosses midnight, e.g. 22:00-06:00.
 * - start == stop: treated as "all day".
 *
 * The start minute is included and the stop minute is excluded, so a 09:00-17:00
 * window executes at 09:00 and 16:59 but not at 17:00.
 *
 * @param {Date} date
 * @param {string} startHHMM
 * @param {string} stopHHMM
 * @returns {boolean}
 */
export function isWithinWindow(date, startHHMM, stopHHMM) {
  return isWithinBlock(date, { days: ALL_DAYS, start: startHHMM, stop: stopHHMM });
}

// ---- Day/time blocks -------------------------------------------------------------
// A job's schedule is a list of blocks: { days: [0-6], start: 'HH:MM', stop: 'HH:MM' },
// with days as Date.getDay() numbers (0 = Sunday). `days` are the days a block
// starts on: a block that crosses midnight (22:00-06:00 on Friday) runs into the
// next morning (Saturday until 06:00). Start equal to stop means all day.

export const ALL_DAYS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);
export const WEEKDAYS = Object.freeze([1, 2, 3, 4, 5]);
// Shown Monday first.
export const DAY_ORDER = Object.freeze([1, 2, 3, 4, 5, 6, 0]);
export const DAY_NAMES = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

/** True when `block` is a well-formed day/time block. */
export function validBlock(block) {
  return Boolean(block) && typeof block === 'object' && !Array.isArray(block)
    && Array.isArray(block.days) && block.days.length > 0
    && block.days.every((d, i) => Number.isInteger(d) && d >= 0 && d <= 6 && block.days.indexOf(d) === i)
    && parseTime(block.start) !== null && parseTime(block.stop) !== null;
}

/**
 * Is `date` (local time) inside `block`?
 * @param {Date} date
 * @param {{ days: number[], start: string, stop: string }} block
 */
export function isWithinBlock(date, block) {
  if (!validBlock(block)) return false;
  const start = parseTime(block.start);
  const stop = parseTime(block.stop);
  const now = date.getHours() * 60 + date.getMinutes();
  const today = date.getDay();
  const yesterday = (today + 6) % 7;
  const on = (d) => block.days.includes(d);
  if (start === stop) return on(today);
  if (start < stop) return on(today) && now >= start && now < stop;
  // Crosses midnight: the evening part today, or the morning part of one that started yesterday.
  return (on(today) && now >= start) || (on(yesterday) && now < stop);
}

/** Is `date` inside any of `blocks`? */
export function isScheduled(date, blocks) {
  return Array.isArray(blocks) && blocks.some((b) => isWithinBlock(date, b));
}

/**
 * When the schedule next changes after `date`: the time (ms, at a whole minute)
 * the job stops if it's scheduled now, or starts if not. Null if it never
 * changes in the coming week (always on, or never on).
 */
export function nextChange(date, blocks) {
  const d = new Date(date.getTime());
  d.setSeconds(0, 0);
  const now = isScheduled(d, blocks);
  for (let i = 0; i < 7 * 24 * 60; i++) {
    d.setMinutes(d.getMinutes() + 1);
    if (isScheduled(d, blocks) !== now) return d.getTime();
  }
  return null;
}

/** Days as text, Monday first: "Mon–Fri", "Sat, Sun", "every day". */
export function describeDays(days) {
  const set = new Set(days);
  if (set.size === 7) return 'every day';
  const list = DAY_ORDER.filter((d) => set.has(d));
  // Runs of three or more days in a row (Monday first) become ranges.
  const parts = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && DAY_ORDER.indexOf(list[j + 1]) === DAY_ORDER.indexOf(list[j]) + 1) j++;
    if (j - i >= 2) parts.push(`${DAY_NAMES[list[i]]}–${DAY_NAMES[list[j]]}`);
    else for (let k = i; k <= j; k++) parts.push(DAY_NAMES[list[k]]);
    i = j + 1;
  }
  return parts.join(', ');
}

/** One block as text: "Mon–Fri 08:00–17:00", "every day, all day". */
export function describeBlock(block) {
  if (!validBlock(block)) return '';
  const days = describeDays(block.days);
  if (parseTime(block.start) === parseTime(block.stop)) return `${days}, all day`;
  const crosses = parseTime(block.start) > parseTime(block.stop) ? ' (next day)' : '';
  return `${days} ${block.start}–${block.stop}${crosses}`;
}

/** A schedule as text, one block after another. */
export function describeBlocks(blocks) {
  const parts = (blocks || []).filter(validBlock).map(describeBlock);
  return parts.length ? parts.join('; ') : 'no times set';
}

// ---- Running continuously ---------------------------------------------------------
// A job set to run continuously runs all the time, at its interval: it ignores
// its blocks (they're kept, for when it's switched back).

const ALWAYS = Object.freeze([Object.freeze({ days: ALL_DAYS, start: '00:00', stop: '00:00' })]);

/** The blocks a job actually follows: its own, or all the time if it runs continuously. */
export function scheduleBlocks(job) {
  return job.continuous ? ALWAYS : job.blocks;
}

/** How often and when a job runs, as text: "every 5 minutes, all the time" or "every 5 minutes, Mon–Fri 08:00–17:00". */
export function describeRuns(job) {
  return `${describeInterval(job.interval)}, ${describeSchedule(job)}`;
}

/** A job's schedule as text: "all the time", or its blocks. */
export function describeSchedule(job) {
  return job.continuous ? 'all the time' : describeBlocks(job.blocks);
}

// ---- Intervals -------------------------------------------------------------------
// A job runs every `interval` whole minutes while it's executing (1 = every minute).

export const MAX_INTERVAL = 1440; // a day

/** True when `n` is an allowed interval: whole minutes, 1 to a day. */
export function validInterval(n) {
  return Number.isInteger(n) && n >= 1 && n <= MAX_INTERVAL;
}

/** "every minute", "every 5 minutes". */
export function describeInterval(n) {
  return n === 1 ? 'every minute' : `every ${n} minutes`;
}

/**
 * Is a job that last ran at `lastRunMs` (or never) due again at `nowMs`, if it
 * runs every `interval` minutes? The alarm can fire a few seconds early or
 * late, so half a minute short of the interval counts.
 */
export function isDue(lastRunMs, interval, nowMs) {
  if (typeof lastRunMs !== 'number' || lastRunMs > nowMs) return true;
  return nowMs - lastRunMs >= (validInterval(interval) ? interval : 1) * 60000 - 30000;
}

// ---------------------------------------------------------------------------------

/**
 * Timestamp (ms) of the start of the next whole minute after `date`.
 * Used to line the alarm up on minute boundaries.
 * @param {Date} date
 * @returns {number}
 */
export function nextMinuteBoundary(date) {
  const d = new Date(date.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  return d.getTime();
}

export const OVERRIDE_MS = 60 * 60 * 1000; // "for 1 hour" buttons

/**
 * Timestamp (ms) of the next local midnight after `date`: when "Sleep until the
 * end of the day" ends.
 * @param {Date} date
 * @returns {number}
 */
export function endOfDay(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return d.getTime();
}

/**
 * The override set by the overlay's "Run / Sleep for 1 hour" or "Sleep until the
 * end of the day" buttons, if it is still running.
 * @param {{ mode: 'on'|'off', until: number, span?: 'hour'|'day' } | null | undefined} override
 * @param {number} nowMs
 */
export function activeOverride(override, nowMs) {
  if (!override || (override.mode !== 'on' && override.mode !== 'off')) return null;
  if (typeof override.until !== 'number' || override.until <= nowMs) return null;
  return override;
}

/**
 * What a job should be doing right now, taking an override into account.
 *
 * - override "on": executing, even if disabled or outside its schedule.
 * - override "off": not executing (shown as disabled), even inside its schedule.
 * - otherwise: disabled if turned off, executing inside its schedule, waiting outside it.
 *
 * `enabled` is the job's switch and the settings page's master switch together.
 *
 * @param {{ enabled: boolean, blocks: object[], override?: object }} job
 * @param {Date} now
 * @returns {{ mode: 'executing'|'waiting'|'disabled', executing: boolean, override: object|null }}
 */
export function effectiveState(job, now) {
  const override = activeOverride(job.override, now.getTime());
  let mode;
  if (override) mode = override.mode === 'on' ? 'executing' : 'disabled';
  else if (!job.enabled) mode = 'disabled';
  else mode = isScheduled(now, job.blocks) ? 'executing' : 'waiting';
  return { mode, executing: mode === 'executing', override };
}
