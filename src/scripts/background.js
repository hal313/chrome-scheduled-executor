// Service worker. Wakes once a minute via chrome.alarms and runs each job whose
// schedule includes the current local time: its code (see execute()) runs in
// every open tab that belongs to it. A tab belongs to the first job, in the
// settings page's order, whose URL pattern matches it.

import { endOfDay, nextChange, nextMinuteBoundary, describeBlocks, OVERRIDE_MS } from './schedule.js';
import { matchingJobs } from './match.js';
import {
  getSettings, saveJob, saveOverride, jobLabel, jobState, userScriptsAvailable, overlayOrder, hiddenOverlayIcons,
} from './settings.js';
import { setIndicator, TITLE_PREFIX } from './indicator.js';

const ALARM_NAME = 'execute-tick';

// ---------------------------------------------------------------------------
// execute(): runs the code from the settings page inside one tab
// ---------------------------------------------------------------------------
// The code is injected with chrome.userScripts.execute() into the page's MAIN
// world, so it behaves like code typed into that page's DevTools console:
// `document`, `window` and the page's own globals are all available. It is
// wrapped in an async function, so it may use `await` and `return` a value;
// the returned value is shown as the last-run summary on the settings page.

// Runs the user's code and reports back { ok, value } or { ok: false, error },
// because an exception thrown inside the page doesn't reach the extension.
function wrap(code) {
  return `(async () => {
  try {
    const value = await (async () => {
${code}
    })();
    if (value === undefined) return { ok: true };
    let text;
    try { text = typeof value === 'string' ? value : JSON.stringify(value); } catch { text = String(value); }
    return { ok: true, value: text };
  } catch (e) {
    console.error('[executor]', e);
    return { ok: false, error: String((e && e.message) || e) };
  }
})()`;
}

async function execute(tab, job) {
  const [injection] = await chrome.userScripts.execute({
    target: { tabId: tab.id },
    world: 'MAIN',
    injectImmediately: true,
    js: [{ code: wrap(job.code) }],
  });
  if (injection && injection.error) throw new Error(injection.error);
  const outcome = injection && injection.result;
  if (!outcome) throw new Error('No result from page (it may have navigated away)');
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value;
}
// ---------------------------------------------------------------------------

/** Every open tab with the jobs whose pattern matches it (the first is the tab's job). */
async function tabsWithJobs(jobs) {
  return (await chrome.tabs.query({})).map((tab) => ({ tab, matches: matchingJobs(jobs, tab.url) }));
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (existing) return;
  await chrome.alarms.create(ALARM_NAME, {
    when: nextMinuteBoundary(new Date()),
    periodInMinutes: 1,
  });
}

// Jobs run at the same time, and each records its results with a read and a
// write; one after another, so one job's write doesn't undo another's.
let recording = Promise.resolve();
function serially(fn) {
  const next = recording.then(fn, fn);
  recording = next.catch(() => {});
  return next;
}

/** The last execution of each job, by job id, shown on the settings page. Kept per browser. */
function recordStatus(jobId, status) {
  return serially(async () => {
    const { jobStatus = {} } = await chrome.storage.local.get('jobStatus');
    jobStatus[jobId] = { ...status, at: Date.now() };
    await chrome.storage.local.set({ jobStatus });
  });
}

function hhmm(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** "17:00", or "Mon 08:00" when it isn't today. */
function when(ms, now = new Date()) {
  const d = new Date(ms);
  if (d.toDateString() === now.toDateString()) return hhmm(ms);
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${hhmm(ms)}`;
}

// ---------------------------------------------------------------------------
// Indicators (title prefix + corner overlay) on tabs whose URL matches
// ---------------------------------------------------------------------------
// The title prefix shows only while executing. The overlay shows on every
// matching tab, with a different look for executing / waiting / disabled.
// Tabs currently showing something are remembered in session storage, so a
// tab that stops matching gets cleaned up.

/** What a tab belonging to `job` should show right now. `others` are later jobs that match it too. */
function indicatorState(job, index, others, settings) {
  const now = new Date();
  const { mode, executing, override } = jobState(job, settings, now);
  const name = `Scheduled Executor: ${jobLabel(job, index)}`;
  let label;
  if (override && override.mode === 'on') {
    label = `${name}: on until ${hhmm(override.until)} (1-hour override)`;
  } else if (override && override.span === 'day') {
    label = `${name}: sleep until the end of the day`;
  } else if (override) {
    label = `${name}: turned off until ${hhmm(override.until)} (1-hour override)`;
  } else if (mode === 'disabled') {
    label = settings.enabled ? `${name}: turned off` : `${name}: executing is turned off for every job`;
  } else {
    const change = nextChange(now, job.blocks);
    label = mode === 'executing'
      ? `${name}: executing every minute${change ? ` until ${when(change, now)}` : ''}`
      : `${name}: waiting${change ? `, next executes ${when(change, now)}` : ''}`;
    label += `\nSchedule: ${describeBlocks(job.blocks)}`;
  }
  return {
    prefix: TITLE_PREFIX,
    title: executing && settings.showTitleIndicator,
    overlay: settings.showOverlay ? mode : null,
    jobId: job.id,
    overridden: Boolean(override),
    overrideMode: override ? override.mode : null,
    // Which overlay button started the override, so it can be highlighted.
    overrideAction: override ? (override.span === 'day' ? 'sleep-day' : override.mode) : null,
    enabled: Boolean(job.enabled),
    label,
    order: overlayOrder(settings.overlayOrder),
    hiddenIcons: hiddenOverlayIcons(settings),
    // "Allow User Scripts" is off, so nothing can run: a red dot on the badge.
    needsUserScripts: !userScriptsAvailable(),
    // Other jobs match this page too, but only this one is used here: a yellow dot.
    alsoMatching: others.map((j) => jobLabel(j, settings.jobs.indexOf(j))),
  };
}

const NOTHING = {
  prefix: TITLE_PREFIX, title: false, overlay: null, jobId: null, overridden: false, overrideMode: null, overrideAction: null,
  enabled: false, label: '', order: overlayOrder(), hiddenIcons: [], needsUserScripts: false, alsoMatching: [],
};

async function applyIndicator(tabId, state) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: setIndicator,
      args: [state],
    });
    return true;
  } catch {
    return false; // e.g. chrome:// pages, the Web Store, or a tab that just closed
  }
}

async function refreshIndicators(settings, onlyTabId) {
  settings ??= await getSettings();
  const { indicatorTabs = [] } = await chrome.storage.session.get('indicatorTabs');
  const { tabRuns = {} } = await chrome.storage.session.get('tabRuns');
  const shown = new Set(indicatorTabs);

  const tabs = onlyTabId === undefined
    ? await chrome.tabs.query({})
    : [await chrome.tabs.get(onlyTabId).catch(() => null)].filter(Boolean);

  await Promise.all(tabs.map(async (tab) => {
    const [job, ...others] = matchingJobs(settings.jobs, tab.url);
    if (job) {
      // Always send matching tabs their full state, even "show nothing", so turning
      // an indicator off removes it whether or not the tab is in `shown` (which is
      // wiped when the extension reloads, and can lose tabs to overlapping refreshes).
      const base = indicatorState(job, settings.jobs.indexOf(job), others, settings);
      const wantsAny = base.title || base.overlay !== null;
      const run = tabRuns[tab.id];
      const state = wantsAny ? { ...base, lastRun: run && run.jobId === job.id ? run : undefined } : NOTHING;
      if (await applyIndicator(tab.id, state)) shown.add(tab.id);
    } else if (shown.has(tab.id)) {
      await applyIndicator(tab.id, NOTHING);
      shown.delete(tab.id);
    }
  }));

  if (onlyTabId === undefined) {
    // Forget tabs that no longer exist.
    const open = new Set(tabs.map((t) => t.id));
    for (const id of shown) if (!open.has(id)) shown.delete(id);
  }
  await chrome.storage.session.set({ indicatorTabs: [...shown] });
}

function recordTabRuns(job, tabs, results) {
  return serially(async () => {
    const { tabRuns = {} } = await chrome.storage.session.get('tabRuns');
    const at = Date.now();
    tabs.forEach((tab, i) => {
      const r = results[i];
      tabRuns[tab.id] = r.status === 'fulfilled'
        ? { jobId: job.id, ok: true, summary: r.value === undefined ? 'ok' : String(r.value), at }
        : { jobId: job.id, ok: false, summary: String(r.reason?.message ?? r.reason), at };
    });
    await chrome.storage.session.set({ tabRuns });
  });
}

/** Runs one job in `tabs` (the open tabs that belong to it, asleep or not). */
async function runJob(job, all) {
  const tabs = all.filter((tab) => !tab.discarded);
  if (tabs.length === 0) {
    const summary = all.length > 0
      ? `Skipped: ${all.length} matching tab(s), all asleep (discarded by Chrome)`
      : 'Skipped: no open tab matches the URL pattern';
    await recordStatus(job.id, { ok: true, summary });
    return;
  }

  if (!job.code || job.code.trim() === '') {
    await recordStatus(job.id, { ok: true, summary: 'Skipped: no code configured' });
    return;
  }
  if (!userScriptsAvailable()) {
    await recordStatus(job.id, {
      ok: false,
      summary: 'Not run: turn on "Allow User Scripts" for this extension in chrome://extensions (Details).',
    });
    return;
  }

  const results = await Promise.allSettled(tabs.map((tab) => execute(tab, job)));
  await recordTabRuns(job, tabs, results);

  const failures = results.filter((r) => r.status === 'rejected');
  failures.forEach((f) => console.error(`[executor] ${job.name || job.id}: execute failed`, f.reason));

  const first = results.find((r) => r.status === 'fulfilled');
  const detail = first
    ? (first.value === undefined ? '' : String(first.value))
    : String(failures[0].reason?.message ?? failures[0].reason);
  await recordStatus(job.id, {
    ok: failures.length === 0,
    summary: `${tabs.length} tab(s), ${failures.length} failed. ${detail}`.trim(),
  });
}

/** Runs every job that's executing now (or only `onlyJobId`), each in the tabs that belong to it. */
async function runTick(settings, onlyJobId) {
  const now = new Date();
  const due = settings.jobs.filter((job) => (onlyJobId === undefined || job.id === onlyJobId)
    && jobState(job, settings, now).executing);
  if (due.length === 0) return;
  const tabs = await tabsWithJobs(settings.jobs);
  await Promise.all(due.map((job) => runJob(job, tabs.filter((t) => t.matches[0] === job).map((t) => t.tab))));
}

async function onTick(onlyJobId) {
  const settings = await getSettings();
  try {
    await runTick(settings, onlyJobId);
  } finally {
    // Every minute, so indicators change as the time window opens/closes.
    await refreshIndicators(settings);
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureAlarm();
  // After a reload or update, open pages still have overlays from the previous
  // copy of the extension, with dead buttons; replace or remove them right away.
  await refreshIndicators();
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  await refreshIndicators();
});

// The settings page asks here: an already-open page doesn't notice when
// "Allow User Scripts" is switched on, but the service worker does.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'userScriptsAvailable') {
    sendResponse(userScriptsAvailable());
    // The switch may have just changed: update the overlays' red dot now
    // rather than at the next minute's tick.
    refreshIndicators();
  }
  if (msg.type === 'setOverride') setOverride(msg.jobId, msg.mode, msg.span).then(() => sendResponse(true));
  if (msg.type === 'setSchedule') setSchedule(msg.jobId, msg.enabled).then(() => sendResponse(true));
  if (msg.type === 'openOptions') chrome.runtime.openOptionsPage();
  return msg.type === 'setOverride' || msg.type === 'setSchedule'; // keep the channel open for the async reply
});

/**
 * Buttons on the overlay, for the tab's job: 'on' / 'off' for the next hour,
 * 'off' with span 'day' until midnight ("Sleep until the end of the day"), or
 * null to go back to its schedule. Stored in sync storage so every signed-in
 * browser follows it.
 */
async function setOverride(jobId, mode, span = 'hour') {
  if (!jobId) return;
  if (mode === 'off' && span === 'day') {
    await saveOverride(jobId, { mode, until: endOfDay(new Date()), span: 'day' });
  } else if (mode === 'on' || mode === 'off') {
    await saveOverride(jobId, { mode, until: Date.now() + OVERRIDE_MS, span: 'hour' });
  } else {
    await saveOverride(jobId, null);
  }
  // Execute right away when switched on, instead of waiting for the next minute.
  if (mode === 'on') await onTick(jobId);
}

/**
 * Enable / disable buttons on the overlay: turn the tab's job on or off and
 * cancel its override, so the choice takes effect right away instead of
 * after the override ends.
 */
async function setSchedule(jobId, enabled) {
  const job = (await getSettings()).jobs.find((j) => j.id === jobId);
  if (!job) return;
  await saveJob({ ...job, enabled: Boolean(enabled) });
  await saveOverride(jobId, null);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) onTick();
});

// Settings changed (here or synced from another browser): update indicators now.
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'sync') refreshIndicators();
});

// A reload or navigation wipes the page's indicator; put it back.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'complete' || info.url) refreshIndicators(undefined, tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { tabRuns = {} } = await chrome.storage.session.get('tabRuns');
  if (tabId in tabRuns) {
    delete tabRuns[tabId];
    await chrome.storage.session.set({ tabRuns });
  }
});

// Service workers can be restarted at any time; make sure the alarm exists.
ensureAlarm();
