import { parseTime, describeRuns, describeInterval, scheduleBlocks, nextChange, validInterval, MAX_INTERVAL, DAY_ORDER, DAY_NAMES, WEEKDAYS } from '../scripts/schedule.js';
import { compilePattern, urlMatches, matchingJobs } from '../scripts/match.js';
import { activeLease, instanceLabel, SETTLE_MS } from '../scripts/lease.js';
import { attachEditor } from './code-editor.js';
import {
  getSettings, saveSettings, saveJob, saveJobs, saveJobOrder, jobState, jobLabel, jobProblem, jobBytes, newJob,
  userScriptsAvailable, MAX_JOB_BYTES, MAX_NAME_LENGTH, overlayOrder, overlayScale, OVERLAY_SCALE, OVERLAY_POSITION_KEY, OVERLAY_SCALE_KEY,
  settingsExport, settingsImport,
} from '../scripts/settings.js';

const $ = (id) => document.getElementById(id);

// The toolbar pop-up opens this page as options.html?popup; give it a fixed width there.
if (new URLSearchParams(location.search).has('popup')) document.documentElement.classList.add('popup');

const HINT_CLASSES = ['text-slate-500', 'dark:text-slate-400'];
const ERROR_CLASSES = ['text-red-600', 'dark:text-red-400'];
const ON_CLASS = 'font-semibold text-emerald-600 dark:text-emerald-400';
const OFF_CLASS = 'font-semibold text-slate-500 dark:text-slate-400';

/** Hint lines are grey normally and red when they report a problem. */
function setHintError(el, isError) {
  for (const c of ERROR_CLASSES) el.classList.toggle(c, isError);
  for (const c of HINT_CLASSES) el.classList.toggle(c, !isError);
}

function setHint(el, text, isError = false) {
  el.textContent = text;
  el.hidden = !text;
  setHintError(el, isError);
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** "17:00", or "Mon 08:00" when it isn't today. */
function when(ms, now = new Date()) {
  const d = new Date(ms);
  if (d.toDateString() === now.toDateString()) return hhmm(ms);
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${hhmm(ms)}`;
}

async function renderUserScriptsBanner() {
  let ok = userScriptsAvailable();
  if (!ok) {
    try { ok = await chrome.runtime.sendMessage({ type: 'userScriptsAvailable' }); } catch { /* worker asleep */ }
  }
  $('userScriptsBanner').hidden = Boolean(ok);
}

let saveStatusTimer;

/** Briefly shows a message (e.g. "Saved") in the header. */
function flash(text) {
  const el = $('saveStatus');
  el.textContent = text;
  clearTimeout(saveStatusTimer);
  saveStatusTimer = setTimeout(() => { el.textContent = ''; }, 1500);
}

/** Saves some settings and briefly shows "Saved" in the header. */
async function save(partial) {
  await saveSettings(partial);
  flash('Saved');
}

// ---- Jobs ------------------------------------------------------------------------
// One card per job, built from #jobTemplate. Every field saves its job as soon
// as it changes (text fields: when you leave them); a value that isn't valid
// isn't saved, and the hint under it says why. Settings synced from another
// Chrome refresh the cards, leaving the field being typed in alone.

let settings = null;   // the latest settings, with `jobs`
let jobStatus = {};    // last execution per job id, from chrome.storage.local
let jobHistory = {};   // the last few executions per job id, newest first
let openTabs = [];     // for the match counts and the overlap warnings
let me = null;         // this copy: { id, name }, for jobs that run on one computer only
const expanded = new Set(); // ids of the cards showing their details

const jobIds = () => settings.jobs.map((j) => j.id);
const jobById = (id) => settings.jobs.find((j) => j.id === id);
const cardOf = (el) => el.closest('[data-job]');
const cardFor = (id) => [...$('jobs').children].find((c) => c.dataset.job === id);
const focused = (el) => document.activeElement === el;

/** The job with `patch` applied, saved if it's valid. Returns the problem, or ''. */
async function updateJob(id, patch, { rebuildBlocks = false } = {}) {
  const job = { ...jobById(id), ...patch };
  const problem = jobProblem(job);
  if (problem) return problem;
  settings.jobs = settings.jobs.map((j) => (j.id === id ? job : j));
  await saveJob(job, jobIds());
  flash('Saved');
  renderJob(cardFor(id), { rebuildBlocks });
  return '';
}

const editors = new WeakMap(); // card -> its code editor

/**
 * Under the code box: a syntax error in red, or names that aren't defined
 * anywhere (in the code or as a global) in amber; nothing when it's all fine.
 */
function showChecks(card, error, unknown) {
  setHint(card.querySelector('[data-hint="syntax"]'),
    error ? `Syntax error on line ${error.line}, column ${error.column}: ${error.message}.` : '', true);
  const names = card.querySelector('[data-hint="names"]');
  const list = unknown.map((u) => `${u.name} (line ${u.line})`).join(', ');
  names.textContent = unknown.length
    ? `Not defined in this code or by the browser: ${list}. Unless the page defines ${unknown.length === 1 ? 'it' : 'them'}, the code fails with "${unknown[0].name} is not defined" when it gets there. A typo?`
    : '';
  names.hidden = !unknown.length;
}

function createCard(job) {
  const card = $('jobTemplate').content.firstElementChild.cloneNode(true);
  card.dataset.job = job.id;
  editors.set(card, attachEditor(card.querySelector('[data-field="code"]'), (error, unknown) => showChecks(card, error, unknown)));
  // Labels need unique ids to point at.
  for (const label of card.querySelectorAll('[data-for]')) {
    const field = card.querySelector(`[data-field="${label.dataset.for}"]`);
    field.id = `${job.id}-${label.dataset.for}`;
    label.htmlFor = field.id;
  }
  card.querySelector('[data-field="enabled"]').setAttribute('aria-label', 'Job on or off');
  // Each card's pair of radio buttons is its own group.
  for (const radio of card.querySelectorAll('[data-mode]')) radio.name = `mode-${job.id}`;
  return card;
}

function createBlock(block, index) {
  const li = $('blockTemplate').content.firstElementChild.cloneNode(true);
  li.dataset.block = String(index);
  const days = li.querySelector('[data-days]');
  for (const d of DAY_ORDER) {
    const b = $('dayTemplate').content.firstElementChild.cloneNode(true);
    b.dataset.day = String(d);
    b.textContent = DAY_NAMES[d].slice(0, 2);
    b.title = DAY_NAMES[d];
    b.setAttribute('aria-pressed', String(block.days.includes(d)));
    days.append(b);
  }
  li.querySelector('[data-time="start"]').value = block.start;
  li.querySelector('[data-time="stop"]').value = block.stop;
  setHint(li.querySelector('[data-block-hint]'), blockHint(block.start, block.stop));
  return li;
}

function blockHint(start, stop) {
  const s = parseTime(start);
  const e = parseTime(stop);
  if (s === null || e === null) return '';
  if (s === e) return 'Start equals stop: all day.';
  if (s > e) return `Crosses midnight: from ${start} until ${stop} the next day.`;
  return '';
}

/** The block a day button or time field belongs to, as { job, index, block }. */
function blockOf(el) {
  const job = jobById(cardOf(el).dataset.job);
  const index = Number(el.closest('[data-block]').dataset.block);
  return { job, index, block: job.blocks[index] };
}

/** Another computer's lease on `job`, if it runs on one computer only and another has it. */
function otherOwner(job, now = Date.now()) {
  if (!job.singleInstance || !me) return null;
  const lease = activeLease(settings.leases[job.id], now);
  return lease && lease.owner !== me.id ? lease : null;
}

/** Which computer runs a one-computer-only job, for its card. */
function describeLease(job, now = Date.now()) {
  const lease = activeLease(settings.leases[job.id], now);
  if (!lease) return 'No computer has it yet. The first with one of its tabs open takes it, within a minute or two.';
  if (lease.owner !== me?.id) return `Runs on ${lease.ownerName || 'another computer'}, not on this one, while it has one of the job's tabs open.`;
  if (now - lease.since < SETTLE_MS) return 'This computer is taking it; it starts in about a minute if no other computer takes it at the same time.';
  return 'Runs on this computer, while it has one of the job\'s tabs open.';
}

/** The job's state, for its card's header and status line. */
function describeState(job, now = new Date()) {
  const { mode, override } = jobState(job, settings, now);
  const elsewhere = otherOwner(job, now.getTime());
  if (elsewhere && mode === 'executing') {
    return { on: false, text: 'Running elsewhere', detail: `on ${elsewhere.ownerName || 'another computer'}` };
  }
  if (override && override.mode === 'on') return { on: true, text: 'Executing now', detail: `turned on until ${hhmm(override.until)}` };
  if (override && override.span === 'day') return { on: false, text: 'Sleeping', detail: 'until the end of the day' };
  if (override) return { on: false, text: 'Off', detail: `turned off until ${hhmm(override.until)}` };
  if (mode === 'disabled') {
    return { on: false, text: 'Off', detail: job.enabled ? 'Executing enabled is off' : '' };
  }
  const change = nextChange(now, scheduleBlocks(job));
  if (mode === 'executing') return { on: true, text: 'Executing now', detail: change ? `until ${when(change, now)}` : '' };
  return { on: false, text: 'Waiting', detail: change ? `next executes ${when(change, now)}` : 'no times set' };
}

/**
 * The open tabs `pattern` matches for the job at `index`, and how many of
 * them an earlier job takes, or share with later jobs. `pattern` is what's
 * in the job's URL field, which may not be saved yet.
 */
function overlaps(index, pattern) {
  const jobs = settings.jobs.map((j, i) => (i === index ? { ...j, url: pattern } : j));
  const tabs = openTabs.filter((t) => urlMatches(pattern, t.url));
  const earlier = new Map(); // job -> tabs it takes
  const later = new Map();   // job -> tabs it also matches
  for (const tab of tabs) {
    const matches = matchingJobs(jobs, tab.url);
    const mine = matches.findIndex((j) => j.id === jobs[index].id);
    for (const j of matches.slice(0, mine)) earlier.set(j, (earlier.get(j) || 0) + 1);
    if (mine === 0) for (const j of matches.slice(1)) later.set(j, (later.get(j) || 0) + 1);
  }
  const same = jobs.slice(0, index).find((j) => j.url.trim() && j.url.trim().toLowerCase() === pattern.trim().toLowerCase());
  return { tabs, earlier, later, same };
}

const quoted = (job) => `"${jobLabel(job, settings.jobs.findIndex((j) => j.id === job.id))}"`;

function renderUrlHints(card, index, pattern) {
  const hint = card.querySelector('[data-hint="url"]');
  const box = card.querySelector('[data-hint="overlap"]');
  const dot = card.querySelector('[data-multi-dot]');
  pattern = pattern.trim();
  let warning = '';
  if (!pattern) {
    setHint(hint, 'Required. This job only runs in tabs whose URL matches this pattern.', true);
  } else if (!compilePattern(pattern)) {
    setHint(hint, 'Not a valid regular expression.', true);
  } else {
    const { tabs, earlier, later, same } = overlaps(index, pattern);
    setHint(hint, `Case-insensitive match against the full page URL. ${tabs.length} open tab(s) match right now.`);
    const parts = [];
    if (same) parts.push(`Same pattern as ${quoted(same)}, which comes first, so this job never runs.`);
    for (const [job, n] of earlier) {
      if (same && job === same) continue;
      parts.push(`${n} of these tab(s) also match ${quoted(job)}, which comes first, so this job doesn't run there.`);
    }
    for (const [job, n] of later) parts.push(`${n} of these tab(s) also match ${quoted(job)}; only this job runs there.`);
    warning = parts.join(' ');
  }
  box.hidden = !warning;
  box.querySelector('[data-text]').textContent = warning;
  dot.hidden = !warning;
  dot.title = warning ? 'Several jobs match some of the same tabs' : '';
}

/** "minute" or "minutes" after the box, and a red hint for a value that won't save. */
function renderIntervalHint(card, value) {
  const n = Number(value);
  card.querySelector('[data-interval-unit]').textContent = n === 1 ? 'minute' : 'minutes';
  // The scheduled option's label follows the box as you type: "Every 3 minutes inside any of these times".
  if (validInterval(n)) card.querySelector('[data-every-label]').textContent = capitalize(describeInterval(n));
  card.querySelector('[data-interval-step="-1"]').disabled = Number.isFinite(n) && n <= 1;
  card.querySelector('[data-interval-step="1"]').disabled = Number.isFinite(n) && n >= MAX_INTERVAL;
  setHint(card.querySelector('[data-hint="interval"]'), validInterval(n) ? ''
    : `Whole minutes, from 1 to ${MAX_INTERVAL} (a day).`, true);
}

function renderCodeHint(card, code) {
  const job = jobById(card.dataset.job);
  const hint = card.querySelector('[data-hint="code"]');
  const bytes = jobBytes({ ...job, code });
  if (bytes > MAX_JOB_BYTES) {
    setHint(hint, `Too long: Chrome sync allows about ${Math.floor(MAX_JOB_BYTES / 1000)} KB per job, and this one is ${(bytes / 1000).toFixed(1)} KB.`, true);
  } else {
    setHint(hint, 'Runs in each of the job\'s tabs like code typed into its DevTools console. You can use await, and whatever you return is shown below as the last execution. Saved when you leave the box.');
  }
}

/**
 * Under the anchor's selector: whether it's a valid selector, and how many of
 * the job's open tabs have the element. Asks the tabs, so it's only redone
 * when the selector or the tabs change.
 */
async function checkAnchor(card, selector) {
  const hint = card.querySelector('[data-hint="anchor"]');
  const job = jobById(card.dataset.job);
  selector = selector.trim();
  const tabs = openTabs.filter((t) => matchingJobs(settings.jobs, t.url)[0]?.id === job.id && !t.discarded);
  const key = `${selector}\n${tabs.map((t) => `${t.id}:${t.url}`).join()}`;
  if (card.dataset.anchorChecked === key) return;
  card.dataset.anchorChecked = key;
  if (!selector) {
    setHint(hint, '');
    return;
  }
  if (!validSelector(selector)) {
    setHint(hint, 'Not a valid CSS selector.', true);
    return;
  }
  if (!tabs.length) {
    setHint(hint, 'No tab of this job is open to look in.');
    return;
  }
  const counts = await Promise.all(tabs.map((t) => chrome.scripting.executeScript({
    target: { tabId: t.id },
    func: (sel) => { try { return document.querySelectorAll(sel).length; } catch { return -1; } },
    args: [selector],
  }).then(([r]) => r?.result ?? 0).catch(() => null)));
  if (card.dataset.anchorChecked !== key) return; // changed while asking
  const looked = counts.filter((n) => n !== null);
  const found = looked.filter((n) => n > 0).length;
  const several = looked.some((n) => n > 1) ? ' Where it matches more than one element, the first is used.' : '';
  setHint(hint, found
    ? `Found in ${found} of the job's ${looked.length} open tab${looked.length === 1 ? '' : 's'}.${several}`
    : `Not found in the job's ${looked.length} open tab${looked.length === 1 ? '' : 's'}: there the overlay goes where it was dragged to, or the corner.`,
  !found);
}

/** True when `selector` is a CSS selector this browser can read. */
function validSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

/** Fills in one card from its job, leaving the field being typed in alone. */
function renderJob(card, { rebuildBlocks = false } = {}) {
  if (!card) return;
  const index = settings.jobs.findIndex((j) => j.id === card.dataset.job);
  const job = settings.jobs[index];
  const q = (sel) => card.querySelector(sel);

  const isOpen = expanded.has(job.id);
  q('[data-expand]').setAttribute('aria-expanded', String(isOpen));
  q('[data-body]').hidden = !isOpen;
  q('[data-move="-1"]').disabled = index === 0;
  q('[data-move="1"]').disabled = index === settings.jobs.length - 1;
  for (const b of card.querySelectorAll('[data-move]')) {
    b.setAttribute('aria-label', `Move ${jobLabel(job, index)} ${b.dataset.move === '-1' ? 'up' : 'down'}`);
  }

  const name = q('[data-field="name"]');
  q('[data-title]').textContent = focused(name) && name.value.trim() ? name.value.trim() : jobLabel(job, index);
  const state = describeState(job);
  q('[data-summary]').textContent = `${state.text} · ${describeRuns(job)}`;

  q('[data-field="enabled"]').checked = job.enabled;
  if (!focused(name)) name.value = job.name;
  name.placeholder = `Job ${index + 1}`;
  const url = q('[data-field="url"]');
  if (!focused(url)) url.value = job.url;
  const code = q('[data-field="code"]');
  if (!focused(code) && code.value !== job.code) {
    code.value = job.code;
    editors.get(card).refresh();
  }
  const interval = q('[data-field="interval"]');
  if (!focused(interval)) interval.value = String(job.interval);
  interval.setAttribute('aria-label', 'Minutes between runs');
  renderIntervalHint(card, interval.value);

  // Rebuild the time blocks only when they changed and nothing in them has focus.
  const list = q('[data-blocks]');
  const want = JSON.stringify(job.blocks);
  if (rebuildBlocks || (list.dataset.blocks !== want && !list.contains(document.activeElement))) {
    list.replaceChildren(...job.blocks.map(createBlock));
    list.dataset.blocks = want;
  }
  // Running continuously: the times are kept but greyed out and ignored.
  // Continuously, or every n minutes at set times: the one not chosen is greyed out and ignored.
  q('[data-mode="continuous"]').checked = job.continuous;
  q('[data-mode="every"]').checked = !job.continuous;
  q('[data-continuous-note]').classList.toggle('opacity-50', !job.continuous);
  q('[data-every-label]').textContent = capitalize(describeInterval(job.interval));
  q('[data-field="singleInstance"]').checked = job.singleInstance;
  setHint(q('[data-hint="singleInstance"]'), job.singleInstance ? describeLease(job) : '');
  q('[data-blocks-set]').disabled = job.continuous;
  setHint(q('[data-hint="blocks"]'), job.continuous || job.blocks.length ? ''
    : 'No times set: this job only runs while "Run for 1 hour" is on in its overlay.');

  renderUrlHints(card, index, url.value);
  renderCodeHint(card, code.value);

  // The overlay's anchor.
  const selector = q('[data-field="anchorSelector"]');
  if (!focused(selector)) selector.value = job.anchor?.selector ?? '';
  const placement = q('[data-field="anchorPlacement"]');
  if (!focused(placement)) placement.value = job.anchor?.placement ?? 'inside-top-right';
  q('[data-remove-anchor]').disabled = !job.anchor;
  if (!focused(selector)) checkAnchor(card, job.anchor?.selector ?? '');

  q('[data-state]').innerHTML = `<span class="${state.on ? ON_CLASS : OFF_CLASS}">${state.text}</span>`;
  if (state.detail) q('[data-state]').append(` (${state.detail})`);
  renderHistory(card, jobHistory[job.id] || []);
  const last = jobStatus[job.id];
  const lastEl = q('[data-last]');
  if (last) {
    lastEl.textContent = `Last execution ${new Date(last.at).toLocaleString()}: ${last.summary}`;
    setHintError(lastEl, !last.ok);
  } else {
    lastEl.textContent = 'No executions yet.';
    setHintError(lastEl, false);
  }
}

/** A job's execution history: each run, then each tab's result. Built as text, since results come from pages. */
function renderHistory(card, history) {
  const box = card.querySelector('[data-history-box]');
  box.hidden = history.length === 0;
  card.querySelector('[data-history-count]').textContent = `History: the last ${history.length === 1 ? 'execution' : `${history.length} executions`}`;
  const list = card.querySelector('[data-history]');
  const key = JSON.stringify(history.map((h) => h.at));
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...history.map((run) => {
    const li = document.createElement('li');
    const head = document.createElement('p');
    head.className = run.ok ? 'text-slate-700 dark:text-slate-300' : 'text-red-600 dark:text-red-400';
    const failed = run.tabs.filter((t) => !t.ok).length;
    head.textContent = `${new Date(run.at).toLocaleString()}${run.manual ? ' (run now)' : ''}: ${run.tabs.length} tab(s)${failed ? `, ${failed} failed` : ''}`;
    const tabs = document.createElement('ul');
    tabs.className = 'mt-1 space-y-0.5 border-l border-slate-200 pl-3 dark:border-slate-700';
    for (const t of run.tabs) {
      const row = document.createElement('li');
      row.className = `break-words ${t.ok ? 'text-slate-500 dark:text-slate-400' : 'text-red-600 dark:text-red-400'}`;
      row.title = t.url;
      row.textContent = `${t.ok ? '✓' : '✗'} ${t.title || t.url}: ${t.summary}`;
      tabs.append(row);
    }
    li.append(head, tabs);
    return li;
  }));
}

/** Matches the cards to the jobs: adds, removes and reorders them, then fills each in. */
function renderJobs() {
  const list = $('jobs');
  const ids = jobIds();
  for (const card of [...list.children]) if (!ids.includes(card.dataset.job)) card.remove();
  // A single job is always open.
  if (ids.length === 1) expanded.add(ids[0]);
  ids.forEach((id, i) => {
    let card = cardFor(id);
    if (!card) card = createCard(jobById(id));
    if (list.children[i] !== card) list.insertBefore(card, list.children[i] || null);
  });
  $('noJobs').hidden = ids.length > 0;
  for (const card of list.children) renderJob(card);
}

async function loadSettings() {
  if (!me) await loadInstance();
  settings = await getSettings();
  for (const id of ['enabled', 'showTitleIndicator']) $(id).checked = settings[id];
  $('hideOverlay').checked = !settings.showOverlay;
  for (const box of featureBoxes()) box.checked = settings[box.dataset.setting] !== false;
  overlayIcons.render(settings.overlayOrder);
  renderJobs();
}

/** This copy's id and name, from the service worker (which makes the id once). */
async function loadInstance() {
  try {
    me = await chrome.runtime.sendMessage({ type: 'getInstance' });
  } catch { /* worker not running yet: try again on the next refresh */ }
  const input = $('instanceName');
  if (me && !focused(input)) {
    const { instanceName } = await chrome.storage.local.get('instanceName');
    input.value = instanceName || '';
    input.placeholder = instanceLabel('', me.id);
  }
}

async function loadStatus() {
  ({ jobStatus = {}, jobHistory = {} } = await chrome.storage.local.get(['jobStatus', 'jobHistory']));
  openTabs = await chrome.tabs.query({});
  if (settings) renderJobs();
}

function initJobs() {
  const list = $('jobs');

  $('addJob').addEventListener('click', async () => {
    const job = newJob();
    settings.jobs = [...settings.jobs, job];
    expanded.add(job.id);
    await saveJob(job, jobIds());
    flash('Job added');
    renderJobs();
    cardFor(job.id).querySelector('[data-field="name"]').focus();
  });

  list.addEventListener('click', async (e) => {
    const el = e.target.closest('button');
    if (!el || el.disabled || !cardOf(el)) return;
    const id = cardOf(el).dataset.job;
    const job = jobById(id);

    if (el.matches('[data-expand]')) {
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      renderJob(cardOf(el));
    } else if (el.matches('[data-move]')) {
      const ids = jobIds();
      const i = ids.indexOf(id);
      const j = i + Number(el.dataset.move);
      if (j < 0 || j >= ids.length) return;
      [settings.jobs[i], settings.jobs[j]] = [settings.jobs[j], settings.jobs[i]];
      await saveJobOrder(jobIds());
      flash('Saved');
      renderJobs();
      (el.disabled ? cardFor(id).querySelector('[data-move]:not(:disabled)') : el)?.focus();
    } else if (el.matches('[data-duplicate]')) {
      // A copy just below the original, open, with its name marked as a copy.
      const index = settings.jobs.indexOf(job);
      const name = `${jobLabel(job, index)} (copy)`.slice(0, MAX_NAME_LENGTH);
      const copy = { ...structuredClone(job), id: newJob().id, name };
      const problem = jobProblem(copy);
      if (problem) {
        alert(`Can't duplicate ${quoted(job)} (${problem}).`);
        return;
      }
      settings.jobs.splice(index + 1, 0, copy);
      expanded.add(copy.id);
      await saveJob(copy, jobIds());
      flash('Job duplicated');
      renderJobs();
      const field = cardFor(copy.id).querySelector('[data-field="name"]');
      field.focus();
      field.select();
    } else if (el.matches('[data-run-now]')) {
      // The service worker runs it; its result arrives as a storage change.
      el.disabled = true;
      el.textContent = 'Running…';
      try {
        await chrome.runtime.sendMessage({ type: 'runNow', jobId: id });
      } finally {
        el.disabled = false;
        el.textContent = 'Run now';
      }
    } else if (el.matches('[data-remove-anchor]')) {
      await updateJob(id, { anchor: null }, { rebuildBlocks: false });
    } else if (el.matches('[data-clear-history]')) {
      delete jobHistory[id];
      await chrome.storage.local.set({ jobHistory });
    } else if (el.matches('[data-interval-step]')) {
      // − and + go one minute down or up, from what's saved, within 1 to a day.
      const n = Math.min(MAX_INTERVAL, Math.max(1, job.interval + Number(el.dataset.intervalStep)));
      if (n !== job.interval) await updateJob(id, { interval: n });
      if (el.disabled) cardFor(id).querySelector('[data-interval-step]:not(:disabled)')?.focus();
    } else if (el.matches('[data-delete]')) {
      if (!confirm(`Delete the job ${quoted(job)}? This can't be undone, unless you've exported your settings.`)) return;
      settings.jobs = settings.jobs.filter((j) => j.id !== id);
      expanded.delete(id);
      await saveJobs(settings.jobs);
      delete jobStatus[id];
      delete jobHistory[id];
      await chrome.storage.local.set({ jobStatus, jobHistory });
      flash('Job deleted');
      renderJobs();
    } else if (el.matches('[data-add-block]')) {
      const lastBlock = job.blocks[job.blocks.length - 1];
      const block = lastBlock ? { ...lastBlock, days: [...lastBlock.days] } : { days: [...WEEKDAYS], start: '08:00', stop: '17:00' };
      const problem = await updateJob(id, { blocks: [...job.blocks, block] }, { rebuildBlocks: true });
      if (problem) setHint(cardFor(id).querySelector('[data-hint="blocks"]'), `Can't add more times (${problem}).`, true);
    } else if (el.matches('[data-remove-block]')) {
      const { index } = blockOf(el);
      await updateJob(id, { blocks: job.blocks.filter((_, i) => i !== index) }, { rebuildBlocks: true });
      cardFor(id).querySelector('[data-add-block]').focus();
    } else if (el.matches('[data-day]')) {
      const { index, block } = blockOf(el);
      const day = Number(el.dataset.day);
      const days = block.days.includes(day) ? block.days.filter((d) => d !== day) : [...block.days, day].sort();
      const hint = el.closest('[data-block]').querySelector('[data-block-hint]');
      if (days.length === 0) {
        setHint(hint, 'Pick at least one day, or remove these times.', true);
        return;
      }
      el.setAttribute('aria-pressed', String(days.includes(day)));
      await updateJob(id, { blocks: job.blocks.map((b, i) => (i === index ? { ...b, days } : b)) });
    }
  });

  list.addEventListener('input', (e) => {
    const card = cardOf(e.target);
    if (!card) return;
    const index = settings.jobs.findIndex((j) => j.id === card.dataset.job);
    const field = e.target.dataset.field;
    if (field === 'url') renderUrlHints(card, index, e.target.value);
    else if (field === 'code') renderCodeHint(card, e.target.value);
    else if (field === 'interval') renderIntervalHint(card, e.target.value);
    else if (field === 'anchorSelector') {
      clearTimeout(card.anchorTimer);
      card.anchorTimer = setTimeout(() => checkAnchor(card, e.target.value), 400);
    }
    else if (field === 'name') card.querySelector('[data-title]').textContent = e.target.value.trim() || jobLabel(settings.jobs[index], index);
    else if (e.target.dataset.time) {
      const li = e.target.closest('[data-block]');
      setHint(li.querySelector('[data-block-hint]'),
        blockHint(li.querySelector('[data-time="start"]').value, li.querySelector('[data-time="stop"]').value));
    }
  });

  list.addEventListener('change', async (e) => {
    const card = cardOf(e.target);
    if (!card) return;
    const id = card.dataset.job;
    const field = e.target.dataset.field;
    if (field === 'enabled') await updateJob(id, { enabled: e.target.checked });
    else if (e.target.dataset.mode) await updateJob(id, { continuous: e.target.dataset.mode === 'continuous' });
    else if (field === 'singleInstance') await updateJob(id, { singleInstance: e.target.checked });
    else if (field === 'anchorSelector' || field === 'anchorPlacement') {
      const selector = card.querySelector('[data-field="anchorSelector"]').value.trim();
      const placement = card.querySelector('[data-field="anchorPlacement"]').value;
      if (!selector) await updateJob(id, { anchor: null });
      else if (validSelector(selector)) await updateJob(id, { anchor: { selector, placement } });
      else checkAnchor(card, selector); // says why it isn't saved
    }
    else if (field === 'name') await updateJob(id, { name: e.target.value.trim() });
    else if (field === 'url') {
      const url = e.target.value.trim();
      if (compilePattern(url)) await updateJob(id, { url });
    } else if (field === 'interval') {
      const n = Number(e.target.value);
      if (validInterval(n)) await updateJob(id, { interval: n });
    } else if (field === 'code') {
      await updateJob(id, { code: e.target.value }); // too long: not saved, and the hint says so
    } else if (e.target.dataset.time) {
      const value = e.target.value;
      if (parseTime(value) === null) return;
      const { job, index } = blockOf(e.target);
      await updateJob(id, { blocks: job.blocks.map((b, i) => (i === index ? { ...b, [e.target.dataset.time]: value } : b)) });
    }
  });

  // A field that loses focus may have been left alone during a sync; catch up.
  list.addEventListener('focusout', (e) => {
    const card = cardOf(e.target);
    if (card) setTimeout(() => renderJob(card), 0);
  });

  // Tabs opening, closing or navigating change the match counts and warnings.
  const refreshTabs = async () => {
    openTabs = await chrome.tabs.query({});
    renderJobs();
  };
  chrome.tabs.onUpdated.addListener((_id, info) => { if (info.url) refreshTabs(); });
  chrome.tabs.onRemoved.addListener(refreshTabs);
  chrome.tabs.onCreated.addListener(refreshTabs);
}

// ---- Overlay: icon order and switches (synced) --------------------------------
// Ported from the Google Calendar Enhancements options page.

/** The overlay icons' on/off switches. */
const featureBoxes = () => document.querySelectorAll('#overlayOrder [data-setting]');

/**
 * A list reordered by dragging or with each row's up/down arrows, saved as
 * the setting `key`; `normalize` turns a saved order into a full one.
 */
function orderList(list, key, normalize) {
  const current = () => [...list.children].map((li) => li.dataset.item);

  function syncButtons() {
    const rows = [...list.children];
    rows.forEach((li, i) => {
      li.querySelector('[data-move="-1"]').disabled = i === 0;
      li.querySelector('[data-move="1"]').disabled = i === rows.length - 1;
    });
  }

  function render(order) {
    const want = normalize(order);
    // Only touch the list when it differs, so a focused switch keeps its focus.
    if (want.join() !== current().join()) {
      for (const id of want) list.append(list.querySelector(`[data-item="${id}"]`));
    }
    syncButtons();
  }

  function saveOrder() {
    syncButtons();
    save({ [key]: current() });
  }

  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    const li = b.closest('li');
    if (b.dataset.move === '-1') li.previousElementSibling?.before(li);
    else li.nextElementSibling?.after(li);
    saveOrder();
    // Moving the row can drop focus; keep it on an arrow that still works.
    (b.disabled ? li.querySelector('[data-move]:not(:disabled)') : b).focus();
  });

  let dragged = null;
  let orderBeforeDrag = '';
  list.addEventListener('dragstart', (e) => {
    dragged = e.target.closest('li');
    if (!dragged) return;
    orderBeforeDrag = current().join();
    dragged.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragged.dataset.item);
  });
  list.addEventListener('dragover', (e) => {
    if (!dragged) return;
    e.preventDefault();
    const over = e.target.closest('li');
    if (!over || over === dragged || over.parentElement !== list) return;
    const r = over.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) over.before(dragged);
    else over.after(dragged);
  });
  list.addEventListener('drop', (e) => e.preventDefault());
  list.addEventListener('dragend', () => {
    if (!dragged) return;
    dragged.classList.remove('dragging');
    dragged = null;
    if (current().join() !== orderBeforeDrag) saveOrder();
  });

  return { render };
}

const overlayIcons = orderList($('overlayOrder'), 'overlayOrder', overlayOrder);

// ---- Overlay: position and size (per computer, in chrome.storage.local) -------

async function renderPosition() {
  const got = await chrome.storage.local.get(OVERLAY_POSITION_KEY);
  const moved = Boolean(got[OVERLAY_POSITION_KEY]);
  $('resetOverlayPosition').disabled = !moved;
  $('overlayPositionText').textContent = moved
      ? 'Moved on this computer. Drag the badge to move it again.'
      : 'In the bottom-right corner. Drag the badge to move it; each computer remembers its own spot.';
}

const scaleButtons = () => document.querySelectorAll('[data-scale-step]');

function showScale(percent) {
  $('overlayScale').value = percent;
  for (const b of scaleButtons()) {
    b.disabled = Number(b.dataset.scaleStep) < 0 ? percent <= OVERLAY_SCALE.min : percent >= OVERLAY_SCALE.max;
  }
}

async function renderScale() {
  showScale(overlayScale((await chrome.storage.local.get(OVERLAY_SCALE_KEY))[OVERLAY_SCALE_KEY]));
}

async function saveScale(percent) {
  const value = overlayScale(percent);
  showScale(value);
  if (value === OVERLAY_SCALE.normal) await chrome.storage.local.remove(OVERLAY_SCALE_KEY);
  else await chrome.storage.local.set({ [OVERLAY_SCALE_KEY]: value });
  flash('Saved');
}

function initOverlayLayout() {
  $('resetOverlayPosition').addEventListener('click', async () => {
    await chrome.storage.local.remove(OVERLAY_POSITION_KEY);
    flash('Position reset');
  });
  $('overlayScale').addEventListener('change', () => {
    const input = $('overlayScale');
    if (input.value === '') renderScale();
    else saveScale(Number(input.value));
  });
  // − and + go to the next step of 10, rounding an odd number to it.
  for (const b of scaleButtons()) {
    b.addEventListener('click', () => {
      const step = Number(b.dataset.scaleStep);
      const now = Number($('overlayScale').value) || OVERLAY_SCALE.normal;
      saveScale(step < 0 ? Math.ceil(now / 10) * 10 - 10 : Math.floor(now / 10) * 10 + 10);
    });
  }
  // Dragged, pinned or resized in a tab (or reset here).
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[OVERLAY_POSITION_KEY]) renderPosition();
    if (changes[OVERLAY_SCALE_KEY]) renderScale();
  });
  renderPosition();
  renderScale();
}

// ---- Back up and restore -------------------------------------------------------

function showBackup(text, isError = false) {
  const el = $('backupMessage');
  el.textContent = text;
  el.hidden = !text;
  for (const c of ERROR_CLASSES) el.classList.toggle(c, isError);
  for (const c of ['text-emerald-600', 'dark:text-emerald-400']) el.classList.toggle(c, !isError);
}

function initBackup() {
  $('exportSettings').addEventListener('click', async () => {
    const data = settingsExport(await getSettings(), chrome.runtime.getManifest().version);
    const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const ymd = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const a = Object.assign(document.createElement('a'), { href: url, download: `scheduled-executor-settings-${ymd}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const n = data.settings.jobs.length;
    showBackup(`Exported ${n} job${n === 1 ? '' : 's'} and ${Object.keys(data.settings).length - 1} other settings.`);
  });

  const input = $('importSettings');
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = ''; // so choosing the same file again still imports it
    if (!file) return;
    let result;
    try {
      result = settingsImport(JSON.parse(await file.text()));
    } catch (e) {
      showBackup(e instanceof SyntaxError ? 'This file isn\'t valid JSON.' : e.message, true);
      return;
    }
    const n = Object.keys(result.settings).length;
    if (!n) {
      showBackup('No usable settings in this file, so nothing changed.', true);
      return;
    }
    const jobs = result.settings.jobs;
    if (jobs && jobs.length === 0 && !confirm(`${file.name} has no jobs. Import it anyway, deleting all your jobs?`)) return;
    await save(result.settings);
    const skipped = result.ignored.length
      ? ` Skipped ${result.ignored.length} unknown or invalid: ${result.ignored.join(', ')}.` : '';
    const others = n - (jobs ? 1 : 0);
    const what = [
      jobs ? `${jobs.length} job${jobs.length === 1 ? '' : 's'} (replacing the ones you had)` : '',
      others ? `${others} other setting${others === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(' and ');
    showBackup(`Imported ${what} from ${file.name}.${skipped}`);
  });
}

async function init() {
  $('version').textContent = `Version ${chrome.runtime.getManifest().version}`;
  initJobs();
  await loadInstance();
  await loadStatus();
  await loadSettings();
  renderUserScriptsBanner();

  $('openDetails').addEventListener('click', () => {
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  });
  // Re-check when the user comes back from turning the switch on.
  window.addEventListener('focus', renderUserScriptsBanner);
  document.addEventListener('visibilitychange', renderUserScriptsBanner);

  // Save each switch as soon as it changes, like the Google Calendar Enhancements options page.
  for (const id of ['enabled', 'showTitleIndicator']) {
    $(id).addEventListener('change', () => save({ [id]: $(id).checked }));
  }
  // Stored as showOverlay (on by default), shown as "Hide the overlay" like Google Calendar Enhancements.
  $('hideOverlay').addEventListener('change', () => save({ showOverlay: !$('hideOverlay').checked }));
  for (const box of featureBoxes()) {
    box.addEventListener('change', () => save({ [box.dataset.setting]: box.checked }));
  }
  initOverlayLayout();
  initBackup();

  $('instanceName').addEventListener('change', async () => {
    const name = $('instanceName').value.trim();
    if (name) await chrome.storage.local.set({ instanceName: name });
    else await chrome.storage.local.remove('instanceName');
    await loadInstance();
    flash('Saved');
  });

  // Overrides and leases expire, and times come and go; keep the states current.
  setInterval(() => renderJobs(), 30 * 1000);

  chrome.storage.onChanged.addListener((changes, area) => {
    // Saved here, or in another Chrome (same Google account) via sync.
    if (area === 'sync') loadSettings();
    if (area === 'local' && (changes.jobStatus || changes.jobHistory)) {
      if (changes.jobStatus) jobStatus = changes.jobStatus.newValue || {};
      if (changes.jobHistory) jobHistory = changes.jobHistory.newValue || {};
      renderJobs();
    }
  });
}

init();
