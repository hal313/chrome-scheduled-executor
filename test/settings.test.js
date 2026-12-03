import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SETTINGS, OVERLAY_FEATURES, OVERLAY_SCALE, OVERLAY_POSITION_KEY, OVERLAY_PINNED_KEY, OVERLAY_SCALE_KEY,
  fullOrder, overlayOrder, overlayScale, hiddenOverlayIcons,
} from '../src/scripts/settings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DEFAULT_ORDER = DEFAULT_SETTINGS.overlayOrder;

test('overlay order: the default when nothing is saved', () => {
  assert.deepEqual(overlayOrder(undefined), DEFAULT_ORDER);
  assert.deepEqual(overlayOrder('nonsense'), DEFAULT_ORDER);
  assert.deepEqual(overlayOrder([]), DEFAULT_ORDER);
});

test('overlay order: a saved order is kept', () => {
  const saved = ['disable', 'enable', 'resume', 'on', 'off', 'sleep-day', 'pin', 'options'];
  assert.deepEqual(overlayOrder(saved), saved);
});

test('overlay order: unknown and repeated icons are dropped', () => {
  const saved = ['on', 'gone', 'on', ...DEFAULT_ORDER];
  assert.deepEqual(overlayOrder(saved), ['on', ...DEFAULT_ORDER.filter((id) => id !== 'on')]);
});

test('overlay order: a missing icon goes back after the one it follows by default', () => {
  // An order saved before the pin existed.
  assert.deepEqual(overlayOrder(['off', 'options', 'sleep-day', 'on', 'resume', 'enable', 'disable']),
    ['off', 'options', 'pin', 'sleep-day', 'on', 'resume', 'enable', 'disable']);
  // A missing first item goes first.
  assert.deepEqual(fullOrder(['b', 'c'], ['a', 'b', 'c']), ['a', 'b', 'c']);
});

test('overlay size: whole percentages within range, 100 when unset', () => {
  assert.equal(overlayScale(undefined), 100);
  assert.equal(overlayScale(null), 100);
  assert.equal(overlayScale(''), 100);
  assert.equal(overlayScale('abc'), 100);
  assert.equal(overlayScale(130), 130);
  assert.equal(overlayScale('150'), 150);
  assert.equal(overlayScale(124.6), 125);
  assert.equal(overlayScale(10), OVERLAY_SCALE.min);
  assert.equal(overlayScale(999), OVERLAY_SCALE.max);
});

test('hidden overlay icons follow their switches', () => {
  assert.deepEqual(hiddenOverlayIcons(DEFAULT_SETTINGS), []);
  assert.deepEqual(hiddenOverlayIcons({ ...DEFAULT_SETTINGS, featurePin: false, featureRunHour: false }), ['pin', 'on']);
});

test('every overlay icon but the gear has a switch, on by default', () => {
  assert.deepEqual(Object.keys(OVERLAY_FEATURES).sort(), DEFAULT_ORDER.filter((id) => id !== 'options').sort());
  for (const key of Object.values(OVERLAY_FEATURES)) assert.equal(DEFAULT_SETTINGS[key], true, key);
});

test('the overlay has a button for every icon in the order, and no others', () => {
  const src = read('src/scripts/indicator.js');
  const actions = [...src.matchAll(/class="op" data-action="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions.sort(), [...DEFAULT_ORDER].sort());
});

test('the overlay uses the same storage keys and size limits as settings.js', () => {
  const src = read('src/scripts/indicator.js');
  for (const key of [OVERLAY_POSITION_KEY, OVERLAY_PINNED_KEY, OVERLAY_SCALE_KEY]) assert.ok(src.includes(`'${key}'`), key);
  const { min, max, step, normal } = OVERLAY_SCALE;
  assert.ok(src.includes(`{ min: ${min}, max: ${max}, step: ${step}, normal: ${normal} }`));
});

test('the options page lists every overlay icon, with each switch', () => {
  const html = read('src/options/options.html');
  const items = [...html.matchAll(/<li data-item="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(items, DEFAULT_ORDER);
  for (const key of Object.values(OVERLAY_FEATURES)) assert.ok(html.includes(`data-setting="${key}"`), key);
});

// ---- Export and import ----

import { EXPORT_FORMAT, EXPORTED_SETTINGS, settingsExport, settingsImport, validSetting } from '../src/scripts/settings.js';

test('export: every setting but the override, with its defaults filled in', () => {
  const data = settingsExport({ url: 'example[.]com', override: { mode: 'on', until: 1 } }, '1.2.3', new Date(0));
  assert.equal(data.format, EXPORT_FORMAT);
  assert.equal(data.extensionVersion, '1.2.3');
  assert.equal(data.exportedAt, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(Object.keys(data.settings), EXPORTED_SETTINGS);
  assert.ok(!('override' in data.settings));
  assert.equal(data.settings.url, 'example[.]com');
  assert.equal(data.settings.startTime, DEFAULT_SETTINGS.startTime);
});

test('import: an export round-trips', () => {
  const settings = { ...DEFAULT_SETTINGS, url: 'a[.]b', startTime: '22:00', stopTime: '06:00', featurePin: false,
    overlayOrder: ['disable', 'options'] };
  const { settings: read, ignored } = settingsImport(JSON.parse(JSON.stringify(settingsExport(settings, '1.0.0'))));
  assert.deepEqual(ignored, []);
  assert.equal(read.url, 'a[.]b');
  assert.equal(read.startTime, '22:00');
  assert.equal(read.featurePin, false);
  assert.deepEqual(read.overlayOrder, ['disable', 'options']);
});

test('import: unknown and invalid settings are skipped, missing ones left alone', () => {
  const { settings, ignored } = settingsImport({ format: EXPORT_FORMAT, settings: {
    enabled: false, startTime: '25:00', url: '(', code: 'x'.repeat(9000), overlayOrder: ['pin', 'pin'],
    override: { mode: 'on' }, colour: 'blue',
  } });
  assert.deepEqual(settings, { enabled: false });
  assert.deepEqual(ignored.sort(), ['code', 'colour', 'overlayOrder', 'override', 'startTime', 'url']);
});

test('import: the old pollUrl name is read as url', () => {
  assert.deepEqual(settingsImport({ format: EXPORT_FORMAT, settings: { pollUrl: 'x' } }).settings, { url: 'x' });
});

test('import: refuses files that are not an export', () => {
  for (const data of [null, [], {}, { format: 'other', settings: {} }, { format: EXPORT_FORMAT, settings: [] }]) {
    assert.throws(() => settingsImport(data), /isn't a Scheduled Executor settings export/);
  }
});

test('validSetting: times, patterns and types', () => {
  assert.ok(validSetting('startTime', '00:00'));
  assert.ok(!validSetting('startTime', '9:00'));
  assert.ok(validSetting('url', ''));
  assert.ok(!validSetting('url', '['));
  assert.ok(!validSetting('enabled', 'yes'));
  assert.ok(validSetting('overlayOrder', []));
});
