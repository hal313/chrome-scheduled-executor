import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SETTINGS, OVERLAY_FEATURES, OVERLAY_SCALE, OVERLAY_POSITION_KEY, OVERLAY_PINNED_KEY, OVERLAY_SCALE_KEY,
  fullOrder, overlayOrder, overlayScale, hiddenOverlayIcons,
} from '../src/settings.js';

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
  const src = read('src/indicator.js');
  const actions = [...src.matchAll(/class="op" data-action="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions.sort(), [...DEFAULT_ORDER].sort());
});

test('the overlay uses the same storage keys and size limits as settings.js', () => {
  const src = read('src/indicator.js');
  for (const key of [OVERLAY_POSITION_KEY, OVERLAY_PINNED_KEY, OVERLAY_SCALE_KEY]) assert.ok(src.includes(`'${key}'`), key);
  const { min, max, step, normal } = OVERLAY_SCALE;
  assert.ok(src.includes(`{ min: ${min}, max: ${max}, step: ${step}, normal: ${normal} }`));
});

test('the options page lists every overlay icon, with each switch', () => {
  const html = read('src/options.html');
  const items = [...html.matchAll(/<li data-item="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(items, DEFAULT_ORDER);
  for (const key of Object.values(OVERLAY_FEATURES)) assert.ok(html.includes(`data-setting="${key}"`), key);
});
