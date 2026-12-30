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
  const saved = ['disable', 'enable', 'resume', 'run-now', 'on', 'off', 'sleep-day', 'anchor', 'pin', 'options'];
  assert.deepEqual(overlayOrder(saved), saved);
});

test('overlay order: unknown and repeated icons are dropped', () => {
  const saved = ['on', 'gone', 'on', ...DEFAULT_ORDER];
  assert.deepEqual(overlayOrder(saved), ['on', ...DEFAULT_ORDER.filter((id) => id !== 'on')]);
});

test('overlay order: a missing icon goes back after the one it follows by default', () => {
  // An order saved before the pin, the anchor and Run now existed.
  assert.deepEqual(overlayOrder(['off', 'options', 'sleep-day', 'on', 'resume', 'enable', 'disable']),
    ['off', 'options', 'pin', 'anchor', 'sleep-day', 'on', 'run-now', 'resume', 'enable', 'disable']);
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

// ---- Jobs ----

import {
  jobProblem, jobBytes, newJob, legacyJob, jobLabel, jobState, MAX_JOB_BYTES, FIRST_JOB_ID, DEFAULT_CODE,
  getSettings, saveJob, saveJobs, saveOverride, JOB_ORDER_KEY, OVERRIDES_KEY, jobKey,
} from '../src/scripts/settings.js';

const job = (fields = {}) => ({
  id: 'j1', name: 'Teams', url: 'teams', code: 'return 1', enabled: true,
  blocks: [{ days: [1, 2, 3, 4, 5], start: '08:00', stop: '17:00' }], interval: 1, continuous: false, singleInstance: false, anchor: null, ...fields,
});

test('jobProblem: a good job, and what makes one bad', () => {
  assert.equal(jobProblem(job()), '');
  assert.equal(jobProblem(job({ url: '' })), '');
  assert.equal(jobProblem(job({ blocks: [] })), '');
  assert.equal(jobProblem(null), 'not a job');
  assert.equal(jobProblem(job({ id: 'no spaces' })), 'bad id');
  assert.equal(jobProblem(job({ name: 3 })), 'bad name');
  assert.equal(jobProblem(job({ url: '(' })), 'bad URL pattern');
  assert.equal(jobProblem(job({ enabled: 'yes' })), 'bad on/off switch');
  assert.equal(jobProblem(job({ blocks: [{ days: [], start: '08:00', stop: '09:00' }] })), 'bad times');
  assert.equal(jobProblem(job({ code: 'x'.repeat(MAX_JOB_BYTES) })), 'too long');
  assert.equal(jobProblem(job({ interval: 15 })), '');
  for (const interval of [0, 1.5, '5', 1441, undefined]) assert.equal(jobProblem(job({ interval })), 'bad interval', String(interval));
  assert.equal(jobProblem(job({ continuous: true })), '');
  assert.equal(jobProblem(job({ continuous: 'yes' })), 'bad continuous switch');
  assert.equal(jobProblem(job({ singleInstance: true })), '');
  assert.equal(jobProblem(job({ singleInstance: 1 })), 'bad one-computer switch');
  assert.equal(jobProblem(job({ anchor: { selector: '#toolbar', placement: 'below' } })), '');
  for (const anchor of [undefined, {}, { selector: '', placement: 'below' }, { selector: 'x', placement: 'middle' }, 'x']) {
    assert.equal(jobProblem(job({ anchor })), 'bad overlay anchor', JSON.stringify(anchor));
  }
});

test('jobBytes counts the sync key and the JSON, so escaped code counts double', () => {
  const plain = jobBytes(job({ code: 'aaaa' }));
  assert.equal(jobBytes(job({ code: '\n\n\n\n' })) - plain, 4);
});

test('newJob: weekdays 08:00-17:00, on, with a fresh id', () => {
  const a = newJob();
  assert.equal(jobProblem(a), '');
  assert.notEqual(a.id, newJob().id);
  assert.deepEqual(a.blocks, [{ days: [1, 2, 3, 4, 5], start: '08:00', stop: '17:00' }]);
});

test('legacyJob: the 1.10-and-earlier settings as one job, every day', () => {
  const j = legacyJob({ url: 'teams', code: 'x', startTime: '22:00', stopTime: '06:00' });
  assert.equal(j.id, FIRST_JOB_ID);
  assert.deepEqual(j.blocks, [{ days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', stop: '06:00' }]);
  assert.equal(legacyJob({}).code, DEFAULT_CODE);
  assert.equal(legacyJob({ startTime: 'bad' }).blocks[0].start, '08:00');
});

test('jobLabel: the name, or "Job n"', () => {
  assert.equal(jobLabel(job(), 0), 'Teams');
  assert.equal(jobLabel(job({ name: '  ' }), 2), 'Job 3');
});

test('jobState: the job\'s switch, the master switch and the job\'s override', () => {
  const monday9 = new Date(2026, 0, 12, 9, 0);
  assert.equal(jobState(job(), { enabled: true, overrides: {} }, monday9).mode, 'executing');
  assert.equal(jobState(job(), { enabled: false, overrides: {} }, monday9).mode, 'disabled');
  assert.equal(jobState(job({ enabled: false }), { enabled: true, overrides: {} }, monday9).mode, 'disabled');
  const overrides = { j1: { mode: 'off', until: monday9.getTime() + 1000 } };
  assert.equal(jobState(job(), { enabled: true, overrides }, monday9).mode, 'disabled');
  assert.equal(jobState(job({ id: 'j2' }), { enabled: true, overrides }, monday9).mode, 'executing');
  // Running continuously ignores the times, but not the switches.
  const sunday3am = new Date(2026, 0, 18, 3, 0);
  assert.equal(jobState(job(), { enabled: true, overrides: {} }, sunday3am).mode, 'waiting');
  assert.equal(jobState(job({ continuous: true }), { enabled: true, overrides: {} }, sunday3am).mode, 'executing');
  assert.equal(jobState(job({ continuous: true, blocks: [] }), { enabled: true, overrides: {} }, sunday3am).mode, 'executing');
  assert.equal(jobState(job({ continuous: true, enabled: false }), { enabled: true, overrides: {} }, sunday3am).mode, 'disabled');
});

/** A fake chrome.storage.sync, as a plain object. */
function fakeSync(initial = {}) {
  const data = structuredClone(initial);
  const pick = (keys) => {
    if (keys === null || keys === undefined) return structuredClone(data);
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
  };
  globalThis.chrome = { storage: { sync: {
    get: async (keys) => pick(keys),
    set: async (items) => { Object.assign(data, structuredClone(items)); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; },
  } } };
  return data;
}

test('getSettings: a fresh install has the starting job, not saved until edited', async () => {
  const data = fakeSync();
  const s = await getSettings();
  assert.equal(s.jobs.length, 1);
  assert.equal(s.jobs[0].id, FIRST_JOB_ID);
  assert.equal(s.jobs[0].code, DEFAULT_CODE);
  assert.deepEqual(data, {});
});

test('getSettings: 1.10-and-earlier settings become job1, and the old keys go', async () => {
  const data = fakeSync({ enabled: false, url: 'teams', code: 'x', startTime: '09:00', stopTime: '17:00',
    override: { mode: 'on', until: 5 }, showOverlay: false });
  const s = await getSettings();
  assert.equal(s.enabled, false);
  assert.equal(s.showOverlay, false);
  assert.deepEqual(s.jobs.map((j) => j.url), ['teams']);
  assert.deepEqual(s.overrides, { job1: { mode: 'on', until: 5 } });
  assert.deepEqual(data[JOB_ORDER_KEY], ['job1']);
  assert.equal(data[jobKey('job1')].blocks[0].start, '09:00');
  for (const k of ['url', 'code', 'startTime', 'stopTime', 'override']) assert.ok(!(k in data), k);
  // Old keys written later (by an older copy of the extension) don't bring the job back.
  data.url = 'other';
  assert.deepEqual((await getSettings()).jobs.map((j) => j.url), ['teams']);
});

test('getSettings: the old pollUrl is migrated too', async () => {
  fakeSync({ pollUrl: 'teams' });
  assert.equal((await getSettings()).jobs[0].url, 'teams');
});

test('getSettings: jobs in order, with jobs missing from the order last', async () => {
  fakeSync({ [JOB_ORDER_KEY]: ['b', 'gone', 'a'], 'job:a': job({ id: 'a' }), 'job:b': job({ id: 'b' }), 'job:c': job({ id: 'c' }),
    'job:bad': { id: 'bad' } });
  assert.deepEqual((await getSettings()).jobs.map((j) => j.id), ['b', 'a', 'c']);
});

test('getSettings and import: a job from before intervals runs every minute, following its times', async () => {
  const { interval, continuous, singleInstance, anchor, ...old } = job();
  assert.equal(anchor, null);
  assert.equal(singleInstance, false);
  assert.equal(interval, 1);
  assert.equal(continuous, false);
  fakeSync({ [JOB_ORDER_KEY]: ['j1'], 'job:j1': { ...old } });
  assert.deepEqual((await getSettings()).jobs[0], job());
  assert.deepEqual(settingsImport({ format: EXPORT_FORMAT, settings: { jobs: [old] } }).settings.jobs[0], job());
  assert.deepEqual(settingsImport({ format: EXPORT_FORMAT, settings: { jobs: [job({ interval: 0 })] } }).ignored, ['jobs[0]']);
});

test('saveJob, saveJobs and saveOverride', async () => {
  const data = fakeSync();
  await saveJob({ ...job({ id: 'a' }), extra: 1 }, ['a']);
  assert.ok(!('extra' in data['job:a']));
  await saveJob(job({ id: 'b' }), ['a', 'b']);
  await saveOverride('a', { mode: 'on', until: Date.now() + 60000 });
  await saveOverride('b', { mode: 'off', until: Date.now() + 60000 });
  data['lease:a'] = { owner: 'c1', until: 1 };
  data['lease:b'] = { owner: 'c1', until: 1 };
  await saveJobs([job({ id: 'b' })]);
  assert.deepEqual(data[JOB_ORDER_KEY], ['b']);
  assert.ok(!('job:a' in data));
  assert.ok(!('lease:a' in data), 'a deleted job\'s lease goes too');
  assert.ok('lease:b' in data);
  assert.deepEqual((await getSettings()).leases, { b: { owner: 'c1', until: 1 } });
  assert.deepEqual(Object.keys(data[OVERRIDES_KEY]), ['b']);
  await saveOverride('b', null);
  assert.deepEqual(data[OVERRIDES_KEY], {});
  delete globalThis.chrome;
});

// ---- Export and import ----

import { EXPORT_FORMAT, EXPORTED_SETTINGS, settingsExport, settingsImport, validSetting } from '../src/scripts/settings.js';

test('export: every setting and every job, but no overrides', () => {
  const data = settingsExport({ ...DEFAULT_SETTINGS, featurePin: false, jobs: [job()], overrides: { j1: { mode: 'on', until: 1 } } },
    '1.2.3', new Date(0));
  assert.equal(data.format, EXPORT_FORMAT);
  assert.equal(data.formatVersion, 2);
  assert.equal(data.extensionVersion, '1.2.3');
  assert.equal(data.exportedAt, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(Object.keys(data.settings), [...EXPORTED_SETTINGS, 'jobs']);
  assert.ok(!('overrides' in data.settings));
  assert.equal(data.settings.featurePin, false);
  assert.deepEqual(data.settings.jobs, [job()]);
});

test('import: an export round-trips', () => {
  const settings = { ...DEFAULT_SETTINGS, featurePin: false, overlayOrder: ['disable', 'options'],
    jobs: [job(), job({ id: 'j2', name: '', url: '', blocks: [] })] };
  const { settings: read, ignored } = settingsImport(JSON.parse(JSON.stringify(settingsExport(settings, '2.0.0'))));
  assert.deepEqual(ignored, []);
  assert.equal(read.featurePin, false);
  assert.deepEqual(read.overlayOrder, ['disable', 'options']);
  assert.deepEqual(read.jobs, settings.jobs);
});

test('import: bad and repeated jobs are skipped, by place', () => {
  const { settings, ignored } = settingsImport({ format: EXPORT_FORMAT, settings: {
    jobs: [job(), job({ url: '(' }), job(), job({ id: 'j3' })],
  } });
  assert.deepEqual(settings.jobs.map((j) => j.id), ['j1', 'j3']);
  assert.deepEqual(ignored, ['jobs[1]', 'jobs[2]']);
  assert.deepEqual(settingsImport({ format: EXPORT_FORMAT, settings: { jobs: 'x' } }).ignored, ['jobs']);
});

test('import: unknown and invalid settings are skipped, missing ones left alone', () => {
  const { settings, ignored } = settingsImport({ format: EXPORT_FORMAT, settings: {
    enabled: false, showOverlay: 'yes', overlayOrder: ['pin', 'pin'], overrides: {}, colour: 'blue',
  } });
  assert.deepEqual(settings, { enabled: false });
  assert.deepEqual(ignored.sort(), ['colour', 'overlayOrder', 'overrides', 'showOverlay']);
});

test('import: a 1.10-or-earlier export becomes one job, every day', () => {
  const { settings, ignored } = settingsImport({ format: EXPORT_FORMAT, formatVersion: 1, settings: {
    enabled: true, url: 'teams', code: 'x', startTime: '09:00', stopTime: '25:00', override: { mode: 'on' },
  } });
  assert.deepEqual(settings.jobs, [{ ...legacyJob({ url: 'teams', code: 'x', startTime: '09:00' }) }]);
  assert.equal(settings.jobs[0].blocks[0].stop, '17:00');
  assert.deepEqual(ignored.sort(), ['override', 'stopTime']);
  assert.equal(settings.enabled, true);
});

test('import: the old pollUrl name is read as url', () => {
  assert.equal(settingsImport({ format: EXPORT_FORMAT, settings: { pollUrl: 'x' } }).settings.jobs[0].url, 'x');
});

test('import: refuses files that are not an export', () => {
  for (const data of [null, [], {}, { format: 'other', settings: {} }, { format: EXPORT_FORMAT, settings: [] }]) {
    assert.throws(() => settingsImport(data), /isn't a Scheduled Executor settings export/);
  }
});

test('validSetting: types, and the overlay order', () => {
  assert.ok(validSetting('enabled', false));
  assert.ok(!validSetting('enabled', 'yes'));
  assert.ok(!validSetting('url', 'teams'));
  assert.ok(validSetting('overlayOrder', []));
  assert.ok(!validSetting('overlayOrder', ['nope']));
});

// ---- The overlay's anchor ----

import { ANCHOR_PLACEMENTS } from '../src/scripts/settings.js';

test('the settings, the overlay and the options page have the same anchor placements', () => {
  const overlay = read('src/scripts/indicator.js');
  const block = overlay.slice(overlay.indexOf('const PLACEMENTS = {'), overlay.indexOf('};', overlay.indexOf('const PLACEMENTS = {')));
  const inOverlay = [...block.matchAll(/^\s+'?([a-z-]+)'?: \{/gm)].map((m) => m[1]);
  assert.deepEqual(inOverlay, [...ANCHOR_PLACEMENTS]);
  const html = read('src/options/options.html');
  const select = html.slice(html.indexOf('data-field="anchorPlacement"'), html.indexOf('</select>', html.indexOf('data-field="anchorPlacement"')));
  assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), [...ANCHOR_PLACEMENTS]);
});

test('export and import keep the anchor', () => {
  const anchored = job({ anchor: { selector: 'li[data-testid="third"]', placement: 'inside-top-left' } });
  const { settings } = settingsImport(JSON.parse(JSON.stringify(settingsExport({ ...DEFAULT_SETTINGS, jobs: [anchored] }, '1'))));
  assert.deepEqual(settings.jobs[0].anchor, anchored.anchor);
});
