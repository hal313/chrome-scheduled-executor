// Shared settings defaults and storage helpers (used by the service worker and the options page).
import { compilePattern } from './match.js';
import { LEASE_PREFIX, leaseKey } from './lease.js';
import { ALL_DAYS, WEEKDAYS, activeOverride, effectiveState, parseTime, scheduleBlocks, validBlock, validInterval } from './schedule.js';

// Starting code for new installs (the keydown code from v1.1).
export const DEFAULT_CODE = `var keyboardEvent = document.createEvent('KeyboardEvent');
var initMethod = typeof keyboardEvent.initKeyboardEvent !== 'undefined' ? 'initKeyboardEvent' : 'initKeyEvent';

keyboardEvent[initMethod](
  'keydown', // event type: keydown, keyup, keypress
  true, // bubbles
  true, // cancelable
  window, // view: should be window
  false, // ctrlKey
  false, // altKey
  false, // shiftKey
  false, // metaKey
  0, // keyCode: unsigned long - the virtual key code, else 0
  60, // charCode: unsigned long - the Unicode character associated with the depressed key, else 0
);
document.dispatchEvent(keyboardEvent);
return 'SUCCESS'`;

// Settings that aren't jobs. Each job is stored on its own (see "Jobs" below).
export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true, // master switch: no job runs on its schedule while it's off
  showTitleIndicator: true, // prefix the tab title while executing
  showOverlay: true, // corner overlay on matching tabs (executing / waiting / disabled)

  // The overlay's icons, left to right (the state icon always stays at the
  // right-hand end). Names are the buttons' data-action values in indicator.js.
  overlayOrder: ['options', 'pin', 'anchor', 'sleep-day', 'off', 'on', 'run-now', 'resume', 'enable', 'disable'],
  // Which icons the overlay shows (the gear always shows).
  featurePin: true, // the pin (off also unpins the overlay)
  featureAnchor: true, // Anchor to an element on the page
  featureSleepDay: true, // Sleep until the end of the day
  featureSleepHour: true, // Sleep for 1 hour
  featureRunHour: true, // Run for 1 hour
  featureRunNow: true, // Run now
  featureResume: true, // Back to schedule
  featureEnable: true, // Enable the job
  featureDisable: true, // Disable the job
});

// Each overlay icon's on/off setting, by its name in overlayOrder.
export const OVERLAY_FEATURES = Object.freeze({
  pin: 'featurePin',
  anchor: 'featureAnchor',
  'sleep-day': 'featureSleepDay',
  off: 'featureSleepHour',
  on: 'featureRunHour',
  'run-now': 'featureRunNow',
  resume: 'featureResume',
  enable: 'featureEnable',
  disable: 'featureDisable',
});

// Per computer, in chrome.storage.local (screens differ). indicator.js uses
// the same key names and size limits; keep them in step.
// Where the badge was dragged to: { right, bottom } in pixels from the
// window's right and bottom edges. Missing means the bottom-right corner.
export const OVERLAY_POSITION_KEY = 'overlayPosition';
// Whether the overlay is pinned open (its icons always showing, wherever it is).
export const OVERLAY_PINNED_KEY = 'overlayPinned';
// The overlay's size: a percentage (100 = the usual size).
export const OVERLAY_SCALE_KEY = 'overlayScale';
export const OVERLAY_SCALE = Object.freeze({ min: 70, max: 200, step: 10, normal: 100 });

/** A stored overlay size as a whole percentage within the allowed range (100 if unset or unreadable). */
export function overlayScale(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || value === null || value === undefined || value === '') return OVERLAY_SCALE.normal;
  return Math.max(OVERLAY_SCALE.min, Math.min(OVERLAY_SCALE.max, n));
}

/**
 * `order` as a full ordering of the items in `all` (a default order): unknown
 * and repeated entries dropped, and any missing item (e.g. one added in a later
 * version) put back just after the item it follows by default, or first if it leads.
 */
export function fullOrder(order, all) {
  const out = Array.isArray(order) ? order.filter((id, i) => all.includes(id) && order.indexOf(id) === i) : [];
  all.forEach((id, i) => {
    if (out.includes(id)) return;
    out.splice(i === 0 ? 0 : out.indexOf(all[i - 1]) + 1, 0, id);
  });
  return out;
}

/** The full overlay icon order for a saved `order` (see fullOrder). */
export function overlayOrder(order) {
  return fullOrder(order, DEFAULT_SETTINGS.overlayOrder);
}

/** The overlay icons switched off in `settings`, by name. */
export function hiddenOverlayIcons(settings) {
  return Object.entries(OVERLAY_FEATURES).filter(([, key]) => settings[key] === false).map(([id]) => id);
}

// ---- Jobs ------------------------------------------------------------------------
// A job is { id, name, url, code, enabled, blocks, interval, continuous,
// singleInstance, anchor }: a name, a URL pattern, the code to run in matching tabs,
// its own on/off switch, any number of day/time blocks (see schedule.js), how
// many whole minutes to wait between runs (1 = every minute), whether it runs
// continuously, ignoring its blocks, and whether it runs on one computer only
// (see lease.js), and the page element its overlay sticks to, if any:
// { selector, placement }, or null. Jobs saved before the last four existed
// have none of them: every minute, following their blocks, on every computer,
// with the overlay where it was dragged to. Each job is its own sync item under
// `job:<id>`, because chrome.storage.sync allows at most 8 KB per item and the
// code alone can be nearly that; `jobOrder` lists the ids in order. A tab
// belongs to the first job, in that order, whose pattern matches it.
//
// The overlay's 1-hour and end-of-day overrides are per job too, in the
// `overrides` item: { [jobId]: { mode, until, span } }.

export const JOB_PREFIX = 'job:';
export const JOB_ORDER_KEY = 'jobOrder';
export const OVERRIDES_KEY = 'overrides';
export const jobKey = (id) => `${JOB_PREFIX}${id}`;

// chrome.storage.sync's QUOTA_BYTES_PER_ITEM: the key plus the job as JSON.
export const MAX_JOB_BYTES = 8192;
export const MAX_BLOCKS = 20;
export const MAX_NAME_LENGTH = 100;

/** How many bytes `job` takes in sync storage. */
export function jobBytes(job) {
  return new TextEncoder().encode(jobKey(job.id) + JSON.stringify(job)).length;
}

/** A new, random job id. */
export function newJobId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `j${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** A new job: weekdays 08:00-17:00, on, with nothing to run yet. */
export function newJob(fields = {}) {
  return {
    id: newJobId(),
    name: '',
    url: '',
    code: '',
    enabled: true,
    blocks: [{ days: [...WEEKDAYS], start: '08:00', stop: '17:00' }],
    interval: 1,
    continuous: false,
    singleInstance: false,
    anchor: null,
    ...fields,
  };
}

// Up to 1.10, there was one job: these settings. A first run without any job
// (or settings from 1.10 or earlier) gets one job, `job1`, built from them; the same id
// everywhere, so two copies migrating at once write the same thing.
export const LEGACY_KEYS = Object.freeze(['url', 'code', 'startTime', 'stopTime', 'override']);
export const FIRST_JOB_ID = 'job1';

/** The one job that the settings from 1.10 and earlier `legacy` describe (defaults for what's missing). */
export function legacyJob(legacy = {}) {
  return {
    id: FIRST_JOB_ID,
    name: 'Job 1',
    url: typeof legacy.url === 'string' ? legacy.url : '',
    code: typeof legacy.code === 'string' ? legacy.code : DEFAULT_CODE,
    enabled: true,
    blocks: [{
      // Up to 1.10, the window applied every day.
      days: [...ALL_DAYS],
      start: parseTime(legacy.startTime) !== null ? legacy.startTime : '08:00',
      stop: parseTime(legacy.stopTime) !== null ? legacy.stopTime : '17:00',
    }],
    interval: 1,
    continuous: false,
    singleInstance: false,
    anchor: null,
  };
}

// Where the overlay sits against its anchor element; indicator.js has the
// matching CSS, and the options page a choice for each.
export const ANCHOR_PLACEMENTS = Object.freeze([
  'left', 'right', 'above', 'below', 'center', 'inside-top-right', 'inside-top-left', 'inside-bottom-right', 'inside-bottom-left',
]);
export const MAX_SELECTOR_LENGTH = 1000;

/** True when `anchor` is null (none) or { selector, placement } with a placement we know. */
export function validAnchor(anchor) {
  if (anchor === null) return true;
  return Boolean(anchor) && typeof anchor === 'object' && !Array.isArray(anchor)
    && typeof anchor.selector === 'string' && anchor.selector.trim() !== '' && anchor.selector.length <= MAX_SELECTOR_LENGTH
    && ANCHOR_PLACEMENTS.includes(anchor.placement);
}

/** Why `job` can't be saved, or '' if it can. */
export function jobProblem(job) {
  if (!job || typeof job !== 'object' || Array.isArray(job)) return 'not a job';
  if (typeof job.id !== 'string' || !/^[\w-]{1,40}$/.test(job.id)) return 'bad id';
  if (typeof job.name !== 'string' || job.name.length > MAX_NAME_LENGTH) return 'bad name';
  if (typeof job.url !== 'string' || (job.url !== '' && compilePattern(job.url) === null)) return 'bad URL pattern';
  if (typeof job.code !== 'string') return 'bad code';
  if (typeof job.enabled !== 'boolean') return 'bad on/off switch';
  if (!Array.isArray(job.blocks) || job.blocks.length > MAX_BLOCKS || !job.blocks.every(validBlock)) return 'bad times';
  if (!validInterval(job.interval)) return 'bad interval';
  if (typeof job.continuous !== 'boolean') return 'bad continuous switch';
  if (typeof job.singleInstance !== 'boolean') return 'bad one-computer switch';
  if (!validAnchor(job.anchor)) return 'bad overlay anchor';
  if (jobBytes(job) > MAX_JOB_BYTES) return 'too long';
  return '';
}

/** Just a job's own fields, so nothing else gets stored with it. */
function cleanJob(job) {
  const { id, name, url, code, enabled, blocks, interval, continuous, singleInstance, anchor } = job;
  return {
    id, name, url, code, enabled, blocks: blocks.map(({ days, start, stop }) => ({ days, start, stop })),
    interval, continuous, singleInstance, anchor: anchor ? { selector: anchor.selector, placement: anchor.placement } : null,
  };
}

/** A job saved or exported before these settings: every minute, following its blocks, on every computer. */
function withDefaults(job) {
  if (!job || typeof job !== 'object' || Array.isArray(job)) return job;
  return { interval: 1, continuous: false, singleInstance: false, anchor: null, ...job };
}

/** A job's name for showing: its own, or "Job n" by its place in the list. */
export function jobLabel(job, index) {
  return job.name.trim() || `Job ${index + 1}`;
}

/**
 * What `job` should be doing at `now` (see effectiveState): its switch with
 * the master switch, and its override from `settings.overrides`.
 */
export function jobState(job, settings, now = new Date()) {
  return effectiveState({
    enabled: Boolean(settings.enabled && job.enabled),
    blocks: scheduleBlocks(job),
    override: (settings.overrides || {})[job.id],
  }, now);
}

/** Saves the order of the jobs (their ids). */
export async function saveJobOrder(ids) {
  await chrome.storage.sync.set({ [JOB_ORDER_KEY]: ids });
}

/** The jobs in `stored` (everything in sync storage), in order. */
function storedJobs(stored) {
  const order = Array.isArray(stored[JOB_ORDER_KEY]) ? stored[JOB_ORDER_KEY] : [];
  const ids = order.filter((id, i) => typeof id === 'string' && order.indexOf(id) === i && stored[jobKey(id)]);
  // A job saved without its place in the order (e.g. two browsers adding jobs at once) goes last.
  for (const key of Object.keys(stored).sort()) {
    const id = key.slice(JOB_PREFIX.length);
    if (key.startsWith(JOB_PREFIX) && !ids.includes(id)) ids.push(id);
  }
  return ids.map((id) => withDefaults(stored[jobKey(id)])).filter((job) => jobProblem(job) === '' || jobProblem(job) === 'too long');
}

/**
 * Every setting: DEFAULT_SETTINGS' keys, plus `jobs` (in order), `overrides`
 * ({ [jobId]: override }) and `leases` ({ [jobId]: lease }, see lease.js).
 */
export async function getSettings() {
  const stored = await chrome.storage.sync.get(null);

  // The old `pollUrl` key (versions before 1.1.0) is `url`.
  if (stored.pollUrl !== undefined) {
    if (stored.url === undefined) stored.url = stored.pollUrl;
    delete stored.pollUrl;
    await chrome.storage.sync.remove('pollUrl');
  }

  let jobs;
  if (stored[JOB_ORDER_KEY] === undefined && !Object.keys(stored).some((k) => k.startsWith(JOB_PREFIX))) {
    // No jobs saved yet: one job from the settings from 1.10 and earlier, or the starting job.
    const job = legacyJob(stored);
    jobs = [job];
    if (LEGACY_KEYS.some((k) => stored[k] !== undefined)) {
      const overrides = stored.override ? { [job.id]: stored.override } : {};
      await chrome.storage.sync.set({ [jobKey(job.id)]: job, [JOB_ORDER_KEY]: [job.id], [OVERRIDES_KEY]: overrides });
      await chrome.storage.sync.remove(LEGACY_KEYS);
      stored[OVERRIDES_KEY] = overrides;
    }
  } else {
    jobs = storedJobs(stored);
  }

  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) if (stored[key] !== undefined) settings[key] = stored[key];
  const overrides = stored[OVERRIDES_KEY];
  return {
    ...settings,
    jobs,
    overrides: overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {},
    leases: Object.fromEntries(Object.entries(stored)
      .filter(([k]) => k.startsWith(LEASE_PREFIX)).map(([k, v]) => [k.slice(LEASE_PREFIX.length), v])),
  };
}

/** Saves one job, and the order if given (the ids of every job, in order). */
export async function saveJob(job, order) {
  await chrome.storage.sync.set({ [jobKey(job.id)]: cleanJob(job), ...(order ? { [JOB_ORDER_KEY]: order } : {}) });
}

/** Saves the whole list of jobs: every job, the order, and removes jobs no longer in it. */
export async function saveJobs(jobs) {
  const stored = await chrome.storage.sync.get(null);
  const ids = jobs.map((j) => j.id);
  // Deleted jobs, and their leases.
  const gone = Object.keys(stored).filter((k) => !ids.some((id) => k === jobKey(id) || k === leaseKey(id))
    && (k.startsWith(JOB_PREFIX) || k.startsWith(LEASE_PREFIX)));
  const items = { [JOB_ORDER_KEY]: ids };
  for (const job of jobs) items[jobKey(job.id)] = cleanJob(job);
  const overrides = stored[OVERRIDES_KEY];
  if (overrides && typeof overrides === 'object' && Object.keys(overrides).some((id) => !ids.includes(id))) {
    items[OVERRIDES_KEY] = Object.fromEntries(Object.entries(overrides).filter(([id]) => ids.includes(id)));
  }
  await chrome.storage.sync.set(items);
  if (gone.length) await chrome.storage.sync.remove(gone);
}

/** Saves settings: any of DEFAULT_SETTINGS' keys, and `jobs` for the whole list. */
export async function saveSettings(settings) {
  const { jobs, ...rest } = settings;
  if (Object.keys(rest).length) await chrome.storage.sync.set(rest);
  if (jobs) await saveJobs(jobs);
}

/** Sets (or with null, clears) one job's override, dropping expired ones. */
export async function saveOverride(jobId, override) {
  const got = (await chrome.storage.sync.get(OVERRIDES_KEY))[OVERRIDES_KEY];
  const now = Date.now();
  const overrides = {};
  for (const [id, o] of Object.entries(got && typeof got === 'object' ? got : {})) {
    if (activeOverride(o, now)) overrides[id] = o;
  }
  if (override) overrides[jobId] = override;
  else delete overrides[jobId];
  await chrome.storage.sync.set({ [OVERRIDES_KEY]: overrides });
}

// ---- Export and import ---------------------------------------------------------

export const EXPORT_FORMAT = 'scheduled-executor-settings';
export const EXPORT_FORMAT_VERSION = 2;

/** The settings that go in an export file, besides `jobs`. Overrides are about now, not preferences. */
export const EXPORTED_SETTINGS = Object.freeze(Object.keys(DEFAULT_SETTINGS));

/** An export file's contents for `settings` (missing ones get their defaults). */
export function settingsExport(settings, version, now = new Date()) {
  const out = {};
  for (const key of EXPORTED_SETTINGS) out[key] = settings[key] ?? DEFAULT_SETTINGS[key];
  out.jobs = (settings.jobs || []).map(cleanJob);
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    extensionVersion: version,
    exportedAt: now.toISOString(),
    settings: out,
  };
}

/** True when `value` is acceptable for setting `key` (one of DEFAULT_SETTINGS'). */
export function validSetting(key, value) {
  const def = DEFAULT_SETTINGS[key];
  if (def === undefined) return false;
  if (key === 'overlayOrder') {
    // Each icon at most once and none unknown; missing ones are put back by overlayOrder().
    return Array.isArray(value) && value.every((id, i) => def.includes(id) && value.indexOf(id) === i);
  }
  return typeof value === typeof def;
}

/**
 * Reads a parsed export file. Returns { settings, ignored }: the settings to
 * save, and the names of any that were unknown or had a wrong value. Settings
 * missing from the file aren't returned, so they keep their current values.
 * `jobs`, when returned, replaces every job. An export from 1.10 or earlier (one
 * URL, code and time window) becomes one job, on every day.
 * Throws if `data` isn't an export at all.
 */
export function settingsImport(data) {
  if (!data || typeof data !== 'object' || data.format !== EXPORT_FORMAT
      || !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
    throw new Error('This file isn\'t a Scheduled Executor settings export.');
  }
  const given = { ...data.settings };
  // Exports never had it, but a hand-edited file might use the pre-1.1.0 name.
  if (given.pollUrl !== undefined && given.url === undefined) given.url = given.pollUrl;
  delete given.pollUrl;
  const settings = {};
  const ignored = [];

  const legacy = {};
  for (const key of LEGACY_KEYS) {
    if (!(key in given)) continue;
    const value = given[key];
    delete given[key];
    const ok = key === 'override' ? false // a running override is never imported
      : key === 'url' ? typeof value === 'string' && (value === '' || compilePattern(value) !== null)
        : key === 'code' ? typeof value === 'string'
          : parseTime(value) !== null;
    if (ok && !('jobs' in given)) legacy[key] = value;
    else ignored.push(key);
  }
  if (Object.keys(legacy).length) {
    const job = legacyJob(legacy);
    if (jobProblem(job) === '') settings.jobs = [job];
    else ignored.push(...Object.keys(legacy));
  }

  if ('jobs' in given) {
    if (Array.isArray(given.jobs)) {
      const jobs = [];
      given.jobs.forEach((given, i) => {
        const job = withDefaults(given);
        if (jobProblem(job) === '' && !jobs.some((j) => j.id === job.id)) jobs.push(cleanJob(job));
        else ignored.push(`jobs[${i}]`);
      });
      settings.jobs = jobs;
    } else {
      ignored.push('jobs');
    }
    delete given.jobs;
  }

  for (const [key, value] of Object.entries(given)) {
    if (EXPORTED_SETTINGS.includes(key) && validSetting(key, value)) settings[key] = value;
    else ignored.push(key);
  }
  return { settings, ignored };
}

/**
 * chrome.userScripts only works when "Allow User Scripts" is turned on for this
 * extension (chrome://extensions -> Details). Chrome requires that switch for any
 * extension that runs code it didn't ship with.
 */
export function userScriptsAvailable() {
  try {
    chrome.userScripts.getScripts();
    return true;
  } catch {
    return false;
  }
}
