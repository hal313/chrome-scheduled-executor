// Shared settings defaults and storage helpers (used by the service worker and the options page).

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

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  startTime: '08:00', // HH:MM, 24h, local time
  stopTime: '17:00', // HH:MM, 24h, local time
  url: '', // regular expression; code only runs in tabs whose URL matches it
  code: DEFAULT_CODE, // JavaScript run in each matching tab (see execute() in background.js)
  showTitleIndicator: true, // prefix the tab title while executing
  showOverlay: true, // corner overlay on matching tabs (executing / waiting / disabled)
  override: null, // { mode: 'on'|'off', until: ms } set by the overlay's 1-hour buttons

  // The overlay's icons, left to right (the state icon always stays at the
  // right-hand end). Names are the buttons' data-action values in indicator.js.
  overlayOrder: ['options', 'pin', 'sleep-day', 'off', 'on', 'resume', 'enable', 'disable'],
  // Which icons the overlay shows (the gear always shows).
  featurePin: true, // the pin (off also unpins the overlay)
  featureSleepDay: true, // Sleep until the end of the day
  featureSleepHour: true, // Sleep for 1 hour
  featureRunHour: true, // Run for 1 hour
  featureResume: true, // Back to schedule
  featureEnable: true, // Enable the normal schedule
  featureDisable: true, // Disable the normal schedule
});

// Each overlay icon's on/off setting, by its name in overlayOrder.
export const OVERLAY_FEATURES = Object.freeze({
  pin: 'featurePin',
  'sleep-day': 'featureSleepDay',
  off: 'featureSleepHour',
  on: 'featureRunHour',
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

// chrome.storage.sync allows at most 8 KB per setting.
export const MAX_CODE_BYTES = 8000;

export async function getSettings() {
  const stored = await chrome.storage.sync.get(null);

  // Migrate the old `pollUrl` key (versions before 1.1.0) to `url`.
  if (stored.pollUrl !== undefined) {
    if (stored.url === undefined) stored.url = stored.pollUrl;
    delete stored.pollUrl;
    await chrome.storage.sync.set({ url: stored.url });
    await chrome.storage.sync.remove('pollUrl');
  }

  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(settings) {
  await chrome.storage.sync.set(settings);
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
