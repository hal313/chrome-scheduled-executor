import { effectiveState, parseTime } from '../scripts/schedule.js';
import { compilePattern, urlMatches } from '../scripts/match.js';
import {
  getSettings, saveSettings, userScriptsAvailable, MAX_CODE_BYTES,
  overlayOrder, overlayScale, OVERLAY_SCALE, OVERLAY_POSITION_KEY, OVERLAY_SCALE_KEY,
  settingsExport, settingsImport,
} from '../scripts/settings.js';

const $ = (id) => document.getElementById(id);

// The toolbar pop-up opens this page as options.html?popup; give it a fixed width there.
if (new URLSearchParams(location.search).has('popup')) document.documentElement.classList.add('popup');

const HINT_CLASSES = ['text-slate-500', 'dark:text-slate-400'];
const ERROR_CLASSES = ['text-red-600', 'dark:text-red-400'];
const ON_CLASS = 'font-semibold text-emerald-600 dark:text-emerald-400';
const OFF_CLASS = 'font-semibold text-slate-500 dark:text-slate-400';

function describeWindow(start, stop) {
  const s = parseTime(start);
  const e = parseTime(stop);
  if (s === null || e === null) return '';
  if (s === e) return 'Start equals stop: executes all day.';
  if (s > e) return `Crosses midnight: executes from ${start} until ${stop} the next day.`;
  return `Executes every minute from ${start} until ${stop}.`;
}

/** Hint lines are grey normally and red when they report a problem. */
function setHintError(el, isError) {
  for (const c of ERROR_CLASSES) el.classList.toggle(c, isError);
  for (const c of HINT_CLASSES) el.classList.toggle(c, !isError);
}

async function renderStatus() {
  const settings = await getSettings();
  const { mode, override } = effectiveState(settings, new Date());
  const until = override
    ? new Date(override.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  const state = $('state');
  if (override && override.mode === 'on') {
    state.innerHTML = `<span class="${ON_CLASS}">Executing now</span> (turned on until ${until})`;
  } else if (override && override.span === 'day') {
    state.innerHTML = `<span class="${OFF_CLASS}">Sleeping</span> (until the end of the day)`;
  } else if (override) {
    state.innerHTML = `<span class="${OFF_CLASS}">Off</span> (turned off until ${until})`;
  } else if (mode === 'disabled') {
    state.innerHTML = `<span class="${OFF_CLASS}">Disabled</span>`;
  } else if (mode === 'executing') {
    state.innerHTML = `<span class="${ON_CLASS}">Executing now</span> (inside the window)`;
  } else {
    state.innerHTML = `<span class="${OFF_CLASS}">Waiting</span> (outside the window)`;
  }

  const { lastStatus } = await chrome.storage.local.get('lastStatus');
  const el = $('lastStatus');
  if (lastStatus) {
    el.textContent = `Last execution ${new Date(lastStatus.at).toLocaleString()}: ${lastStatus.summary}`;
    setHintError(el, !lastStatus.ok);
  } else {
    el.textContent = 'No executions yet.';
    setHintError(el, false);
  }
}

async function updateUrlHint() {
  const pattern = $('url').value.trim();
  const el = $('urlHint');
  if (!pattern) {
    el.textContent = 'Required. Code only runs in tabs whose URL matches this pattern.';
    setHintError(el, true);
    return;
  }
  if (!compilePattern(pattern)) {
    el.textContent = 'Not a valid regular expression.';
    setHintError(el, true);
    return;
  }
  const tabs = await chrome.tabs.query({});
  const n = tabs.filter((t) => urlMatches(pattern, t.url)).length;
  el.textContent = `Case-insensitive match against the full page URL. ${n} open tab(s) match right now.`;
  setHintError(el, false);
}

async function renderUserScriptsBanner() {
  let ok = userScriptsAvailable();
  if (!ok) {
    try { ok = await chrome.runtime.sendMessage({ type: 'userScriptsAvailable' }); } catch { /* worker asleep */ }
  }
  $('userScriptsBanner').hidden = Boolean(ok);
}

function codeTooLong(code) {
  return new TextEncoder().encode(code).length > MAX_CODE_BYTES;
}

function updateCodeHint() {
  const el = $('codeHint');
  if (codeTooLong($('code').value)) {
    el.dataset.base ??= el.innerHTML;
    el.textContent = `Too long: Chrome sync allows about ${MAX_CODE_BYTES / 1000} KB of code.`;
    setHintError(el, true);
  } else if (el.dataset.base) {
    el.innerHTML = el.dataset.base;
    delete el.dataset.base;
    setHintError(el, false);
  }
}

function updateHint() {
  $('windowHint').textContent = describeWindow($('startTime').value, $('stopTime').value);
}

// Fields that each save one setting as soon as they change, by element ID.
const CHECKBOXES = ['enabled', 'showTitleIndicator', 'showOverlay'];
const TEXT_FIELDS = ['startTime', 'stopTime', 'url', 'code'];

async function fillForm() {
  const settings = await getSettings();
  // Leave the field being typed in alone, so a synced change doesn't wipe unsaved edits.
  for (const id of CHECKBOXES) $(id).checked = settings[id];
  for (const id of TEXT_FIELDS) if (document.activeElement !== $(id)) $(id).value = settings[id];
  for (const box of featureBoxes()) box.checked = settings[box.dataset.setting] !== false;
  overlayIcons.render(settings.overlayOrder);
  updateHint();
  updateUrlHint();
  updateCodeHint();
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
  renderStatus();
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
    showBackup(`Exported ${Object.keys(data.settings).length} settings.`);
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
    await save(result.settings);
    const skipped = result.ignored.length
      ? ` Skipped ${result.ignored.length} unknown or invalid: ${result.ignored.join(', ')}.` : '';
    showBackup(`Imported ${n} setting${n === 1 ? '' : 's'} from ${file.name}.${skipped}`);
  });
}

async function init() {
  $('version').textContent = `Version ${chrome.runtime.getManifest().version}`;
  await fillForm();
  renderUserScriptsBanner();
  renderStatus();

  $('startTime').addEventListener('input', updateHint);
  $('stopTime').addEventListener('input', updateHint);
  $('url').addEventListener('input', updateUrlHint);
  $('code').addEventListener('input', updateCodeHint);
  $('code').addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end');
    }
  });
  // Overrides expire on their own; keep the status line current.
  setInterval(renderStatus, 30 * 1000);
  $('openDetails').addEventListener('click', () => {
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  });
  // Re-check when the user comes back from turning the switch on.
  window.addEventListener('focus', renderUserScriptsBanner);
  document.addEventListener('visibilitychange', renderUserScriptsBanner);

  // Save each field as soon as it changes (text fields: when you leave them),
  // like the Google Calendar Enhancements options page. Invalid values aren't saved;
  // their hint explains why.
  for (const id of CHECKBOXES) {
    $(id).addEventListener('change', () => save({ [id]: $(id).checked }));
  }
  for (const box of featureBoxes()) {
    box.addEventListener('change', () => save({ [box.dataset.setting]: box.checked }));
  }
  initOverlayLayout();
  initBackup();
  for (const id of ['startTime', 'stopTime']) {
    $(id).addEventListener('change', () => {
      if (parseTime($(id).value) !== null) save({ [id]: $(id).value });
    });
  }
  $('url').addEventListener('change', () => {
    const url = $('url').value.trim();
    if (compilePattern(url)) save({ url });
    else updateUrlHint();
  });
  $('code').addEventListener('change', () => {
    const code = $('code').value;
    if (!codeTooLong(code)) save({ code });
    else updateCodeHint();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    // Settings saved in another Chrome (same Google account) arrive via sync.
    if (area === 'sync' && Object.keys(changes).some((k) => k !== 'override')) fillForm();
    renderStatus();
  });
}

init();
