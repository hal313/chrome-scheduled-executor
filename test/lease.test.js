import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeLease, leaseStep, latestRun, instanceLabel, LEASE_MS, SETTLE_MS } from '../src/scripts/lease.js';

const now = 10_000_000;
const mine = (fields = {}) => ({ owner: 'me', ownerName: 'Laptop', since: now - 5 * 60000, until: now + 60000, ...fields });
const theirs = (fields = {}) => ({ owner: 'them', ownerName: 'Desktop', since: now - 5 * 60000, until: now + 60000, ...fields });
const step = (lease, hasTabs = true) => leaseStep({ lease, me: 'me', myName: 'Laptop', hasTabs, now });

test('activeLease: well-formed and not expired', () => {
  assert.equal(activeLease(undefined, now), null);
  assert.equal(activeLease({ until: now + 1 }, now), null);
  assert.equal(activeLease(mine({ until: now }), now), null);
  assert.deepEqual(activeLease(mine(), now), mine());
});

test('another computer\'s active lease: stand back, write nothing', () => {
  for (const hasTabs of [true, false]) {
    assert.deepEqual(step(theirs(), hasTabs), { mine: false, other: theirs(), next: undefined });
  }
});

test('a free or expired lease with a tab open: claim it, but don\'t run yet', () => {
  for (const lease of [undefined, theirs({ until: now - 1, lastRun: now - 120000 }), mine({ until: now - 1 })]) {
    const s = step(lease);
    assert.equal(s.mine, false);
    assert.equal(s.other, null);
    assert.equal(s.next.owner, 'me');
    assert.equal(s.next.ownerName, 'Laptop');
    assert.equal(s.next.since, now);
    assert.equal(s.next.until, now + LEASE_MS);
  }
  // The interval carries on from wherever the job last ran.
  assert.equal(step(theirs({ until: now - 1, lastRun: now - 120000 })).next.lastRun, now - 120000);
});

test('a free lease without a tab open: leave it', () => {
  assert.deepEqual(step(undefined, false), { mine: false, other: null, next: undefined });
});

test('my own lease: run once settled, and renew it', () => {
  const settled = step(mine());
  assert.equal(settled.mine, true);
  assert.equal(settled.next.until, now + LEASE_MS);
  assert.equal(settled.next.since, mine().since);
  const fresh = step(mine({ since: now - SETTLE_MS + 1000 }));
  assert.equal(fresh.mine, false, 'a claim under a minute old waits');
  assert.equal(fresh.next.owner, 'me');
});

test('my own lease without a tab open: let it go', () => {
  assert.deepEqual(step(mine(), false), { mine: false, other: null, next: null });
});

test('two computers claiming at once: the one sync keeps runs, the other stands back', () => {
  // Both claimed; sync kept "them". A minute later, I see theirs and stand back...
  const later = now + 60000;
  const kept = { owner: 'them', ownerName: 'Desktop', since: now, until: now + LEASE_MS };
  assert.equal(leaseStep({ lease: kept, me: 'me', myName: 'Laptop', hasTabs: true, now: later }).mine, false);
  // ...and they see their own, settled, and run.
  assert.equal(leaseStep({ lease: kept, me: 'them', myName: 'Desktop', hasTabs: true, now: later }).mine, true);
});

test('latestRun and instanceLabel', () => {
  assert.equal(latestRun(undefined, undefined), undefined);
  assert.equal(latestRun(5, undefined), 5);
  assert.equal(latestRun(5, 9), 9);
  assert.equal(instanceLabel('  Work laptop ', 'c1a2b3c4'), 'Work laptop');
  assert.equal(instanceLabel('', 'c1a2b3c4'), 'Computer 1a2b');
});
