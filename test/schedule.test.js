import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, isWithinWindow, nextMinuteBoundary, endOfDay } from '../src/scripts/schedule.js';

const at = (h, m) => new Date(2026, 0, 15, h, m, 30);

test('parseTime', () => {
  assert.equal(parseTime('00:00'), 0);
  assert.equal(parseTime('09:05'), 545);
  assert.equal(parseTime('23:59'), 1439);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('12:60'), null);
  assert.equal(parseTime('noon'), null);
  assert.equal(parseTime(undefined), null);
});

test('same-day window includes start, excludes stop', () => {
  assert.equal(isWithinWindow(at(8, 59), '09:00', '17:00'), false);
  assert.equal(isWithinWindow(at(9, 0), '09:00', '17:00'), true);
  assert.equal(isWithinWindow(at(12, 0), '09:00', '17:00'), true);
  assert.equal(isWithinWindow(at(16, 59), '09:00', '17:00'), true);
  assert.equal(isWithinWindow(at(17, 0), '09:00', '17:00'), false);
});

test('window crossing midnight', () => {
  assert.equal(isWithinWindow(at(21, 59), '22:00', '06:00'), false);
  assert.equal(isWithinWindow(at(22, 0), '22:00', '06:00'), true);
  assert.equal(isWithinWindow(at(23, 59), '22:00', '06:00'), true);
  assert.equal(isWithinWindow(at(0, 0), '22:00', '06:00'), true);
  assert.equal(isWithinWindow(at(5, 59), '22:00', '06:00'), true);
  assert.equal(isWithinWindow(at(6, 0), '22:00', '06:00'), false);
  assert.equal(isWithinWindow(at(12, 0), '22:00', '06:00'), false);
});

test('start equals stop means all day', () => {
  assert.equal(isWithinWindow(at(3, 0), '08:00', '08:00'), true);
  assert.equal(isWithinWindow(at(20, 0), '08:00', '08:00'), true);
});

test('invalid times never execute', () => {
  assert.equal(isWithinWindow(at(12, 0), '', '17:00'), false);
  assert.equal(isWithinWindow(at(12, 0), '09:00', 'bad'), false);
});

test('nextMinuteBoundary', () => {
  const d = new Date(2026, 0, 15, 23, 59, 42, 500);
  assert.equal(nextMinuteBoundary(d), new Date(2026, 0, 16, 0, 0, 0, 0).getTime());
});

import { activeOverride, effectiveState, OVERRIDE_MS } from '../src/scripts/schedule.js';

const noon = new Date(2026, 0, 15, 12, 0, 0);
const base = { enabled: true, blocks: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', stop: '17:00' }] };

test('activeOverride ignores missing, malformed and expired overrides', () => {
  assert.equal(activeOverride(undefined, noon.getTime()), null);
  assert.equal(activeOverride({ mode: 'sideways', until: noon.getTime() + 1 }, noon.getTime()), null);
  assert.equal(activeOverride({ mode: 'on', until: noon.getTime() }, noon.getTime()), null);
  assert.deepEqual(activeOverride({ mode: 'off', until: noon.getTime() + 1 }, noon.getTime()), { mode: 'off', until: noon.getTime() + 1 });
});

test('effectiveState without override follows the schedule', () => {
  assert.equal(effectiveState(base, noon).mode, 'executing');
  assert.equal(effectiveState({ ...base, blocks: [{ ...base.blocks[0], start: '13:00' }] }, noon).mode, 'waiting');
  assert.equal(effectiveState({ ...base, enabled: false }, noon).mode, 'disabled');
});

test('"on" override executes even when disabled or outside the window', () => {
  const override = { mode: 'on', until: noon.getTime() + OVERRIDE_MS };
  assert.equal(effectiveState({ ...base, enabled: false, override }, noon).executing, true);
  assert.equal(effectiveState({ ...base, blocks: [], override }, noon).executing, true);
});

test('"off" override stops execution inside the window', () => {
  const override = { mode: 'off', until: noon.getTime() + OVERRIDE_MS };
  const s = effectiveState({ ...base, override }, noon);
  assert.equal(s.executing, false);
  assert.equal(s.mode, 'disabled');
  assert.equal(s.override, override);
});

test('an expired override falls back to the schedule', () => {
  const override = { mode: 'off', until: noon.getTime() - 1 };
  const s = effectiveState({ ...base, override }, noon);
  assert.equal(s.mode, 'executing');
  assert.equal(s.override, null);
});

test('endOfDay is the next local midnight', () => {
  assert.equal(endOfDay(at(14, 5)), new Date(2026, 0, 16, 0, 0, 0).getTime());
  assert.equal(endOfDay(new Date(2026, 0, 15, 0, 0, 0)), new Date(2026, 0, 16).getTime());
  assert.equal(endOfDay(new Date(2026, 11, 31, 23, 59)), new Date(2027, 0, 1).getTime());
});

// ---- Day/time blocks ----

import { isWithinBlock, isScheduled, nextChange, validBlock, describeDays, describeBlock, describeBlocks } from '../src/scripts/schedule.js';

// 2026-01-12 is a Monday.
const day = (date, h, m = 0) => new Date(2026, 0, date, h, m, 30);
const MON = 12, FRI = 16, SAT = 17, SUN = 18;
const weekdays = { days: [1, 2, 3, 4, 5], start: '08:00', stop: '17:00' };

test('a block runs on its days only', () => {
  assert.equal(isWithinBlock(day(MON, 8), weekdays), true);
  assert.equal(isWithinBlock(day(FRI, 16, 59), weekdays), true);
  assert.equal(isWithinBlock(day(FRI, 17), weekdays), false);
  assert.equal(isWithinBlock(day(SAT, 12), weekdays), false);
  assert.equal(isWithinBlock(day(MON, 7, 59), weekdays), false);
});

test('a block crossing midnight runs into the morning after its day', () => {
  const friNight = { days: [5], start: '22:00', stop: '06:00' };
  assert.equal(isWithinBlock(day(FRI, 23), friNight), true);
  assert.equal(isWithinBlock(day(SAT, 5, 59), friNight), true);
  assert.equal(isWithinBlock(day(SAT, 6), friNight), false);
  assert.equal(isWithinBlock(day(SAT, 23), friNight), false);
  // Friday morning belongs to Thursday's night, which isn't set.
  assert.equal(isWithinBlock(day(FRI, 3), friNight), false);
});

test('start equal to stop is all day on its days', () => {
  const sunday = { days: [0], start: '00:00', stop: '00:00' };
  assert.equal(isWithinBlock(day(SUN, 0), sunday), true);
  assert.equal(isWithinBlock(day(SUN, 23, 59), sunday), true);
  assert.equal(isWithinBlock(day(MON, 0), sunday), false);
});

test('a schedule is any of its blocks; none means never', () => {
  const blocks = [weekdays, { days: [6], start: '10:00', stop: '12:00' }];
  assert.equal(isScheduled(day(SAT, 11), blocks), true);
  assert.equal(isScheduled(day(SAT, 13), blocks), false);
  assert.equal(isScheduled(day(MON, 9), []), false);
  assert.equal(isScheduled(day(MON, 9), undefined), false);
});

test('malformed blocks never run', () => {
  for (const b of [null, {}, { days: [], start: '08:00', stop: '09:00' }, { days: [7], start: '08:00', stop: '09:00' },
    { days: [1, 1], start: '08:00', stop: '09:00' }, { days: [1], start: '8am', stop: '09:00' }]) {
    assert.equal(validBlock(b), false);
    assert.equal(isWithinBlock(day(MON, 8, 30), b), false);
  }
  assert.equal(validBlock(weekdays), true);
});

test('nextChange: when the job stops, or next starts', () => {
  assert.equal(nextChange(day(MON, 9), [weekdays]), new Date(2026, 0, MON, 17, 0).getTime());
  assert.equal(nextChange(day(FRI, 18), [weekdays]), new Date(2026, 0, MON + 7, 8, 0).getTime());
  assert.equal(nextChange(day(MON, 9), []), null);
  assert.equal(nextChange(day(MON, 9), [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', stop: '00:00' }]), null);
});

test('describing days and blocks', () => {
  assert.equal(describeDays([1, 2, 3, 4, 5]), 'Mon–Fri');
  assert.equal(describeDays([0, 6]), 'Sat, Sun');
  assert.equal(describeDays([1, 2, 4]), 'Mon, Tue, Thu');
  assert.equal(describeDays([0, 1, 2, 3, 4, 5, 6]), 'every day');
  assert.equal(describeBlock(weekdays), 'Mon–Fri 08:00–17:00');
  assert.equal(describeBlock({ days: [5], start: '22:00', stop: '06:00' }), 'Fri 22:00–06:00 (next day)');
  assert.equal(describeBlock({ days: [0], start: '09:00', stop: '09:00' }), 'Sun, all day');
  assert.equal(describeBlocks([]), 'no times set');
  assert.equal(describeBlocks([weekdays, { days: [6], start: '10:00', stop: '12:00' }]), 'Mon–Fri 08:00–17:00; Sat 10:00–12:00');
});

// ---- Intervals ----

import { isDue, validInterval, describeInterval } from '../src/scripts/schedule.js';

test('isDue: never run, or the interval (less half a minute) has passed', () => {
  const t = 1_000_000_000;
  assert.equal(isDue(undefined, 5, t), true);
  assert.equal(isDue(t - 4 * 60000, 5, t), false);
  assert.equal(isDue(t - 4.5 * 60000, 5, t), true); // an alarm firing a little early still counts
  assert.equal(isDue(t - 60000, 1, t), true);
  assert.equal(isDue(t - 59000, 1, t), true);
  assert.equal(isDue(t - 20000, 1, t), false);
  assert.equal(isDue(t + 60000, 5, t), true); // a clock that went back
  assert.equal(isDue(t - 60000, 'bad', t), true); // treated as every minute
});

test('intervals: whole minutes from 1 to a day, and as text', () => {
  assert.ok(validInterval(1) && validInterval(1440));
  assert.ok(!validInterval(0) && !validInterval(2.5) && !validInterval(1441) && !validInterval('5'));
  assert.equal(describeInterval(1), 'every minute');
  assert.equal(describeInterval(10), 'every 10 minutes');
});

// ---- Running continuously ----

import { scheduleBlocks, describeSchedule } from '../src/scripts/schedule.js';

test('running continuously: scheduled all the time, whatever the blocks', () => {
  const blocks = [{ days: [1], start: '08:00', stop: '09:00' }];
  assert.equal(scheduleBlocks({ continuous: false, blocks }), blocks);
  assert.equal(isScheduled(day(SAT, 3), scheduleBlocks({ continuous: true, blocks })), true);
  assert.equal(nextChange(day(SAT, 3), scheduleBlocks({ continuous: true, blocks: [] })), null);
  assert.equal(describeSchedule({ continuous: true, blocks }), 'all the time');
  assert.equal(describeSchedule({ continuous: false, blocks }), 'Mon 08:00–09:00');
});

import { describeRuns } from '../src/scripts/schedule.js';

test('describeRuns: the interval, then all the time or the times', () => {
  const blocks = [{ days: [1], start: '08:00', stop: '09:00' }];
  assert.equal(describeRuns({ continuous: true, interval: 15, blocks }), 'every 15 minutes, all the time');
  assert.equal(describeRuns({ continuous: false, interval: 1, blocks }), 'every minute, Mon 08:00–09:00');
});
