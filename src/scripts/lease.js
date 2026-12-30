// "Run on one computer only": which copy of the extension runs a job. Pure
// rules, no chrome.* APIs, so they can be unit tested in Node.
//
// Every copy (each Chrome profile where the extension is installed) has its
// own random id, kept in chrome.storage.local. A job set to run on one
// computer has a lease in chrome.storage.sync, `lease:<jobId>`:
//
//   { owner, ownerName, since, until, lastRun }
//
// - The copy that holds it runs the job, and renews it every minute while it
//   has one of the job's tabs open (`until` a few minutes ahead).
// - Another copy takes it over only once it has expired, and only if it has
//   one of the job's tabs open. It claims it, then waits about a minute
//   (`since`) before running, so a rival claim has time to arrive by sync:
//   sync keeps the last write, and the copy whose claim lost stands back.
// - A copy that holds it but has no tab of the job open lets it go.
// - `lastRun` is when the job last ran on whichever copy, so its interval
//   carries on across a handoff.
//
// Sync has no locks and can be slow, so this is "usually one": two copies may
// both run for a minute or two at a handoff, and when the holder goes to sleep
// nobody runs until its lease expires.

export const LEASE_PREFIX = 'lease:';
export const leaseKey = (jobId) => `${LEASE_PREFIX}${jobId}`;
export const LEASE_MS = 3 * 60 * 1000; // how long a lease lasts without renewal
export const SETTLE_MS = 50 * 1000;    // how long a new claim waits before running

/** `lease` if it's well-formed and hasn't expired at `now`, else null. */
export function activeLease(lease, now) {
  if (!lease || typeof lease !== 'object' || typeof lease.owner !== 'string') return null;
  if (typeof lease.until !== 'number' || lease.until <= now) return null;
  return lease;
}

/**
 * One minute's step for one job on this copy.
 *
 * @param {{ lease: object|undefined, me: string, myName: string, hasTabs: boolean, now: number }} args
 *   `hasTabs`: this copy has one of the job's tabs open (and awake).
 * @returns {{ mine: boolean, other: object|null, next: object|null|undefined }}
 *   `mine`: this copy holds a settled lease and may run the job;
 *   `other`: another copy's active lease, if another copy has it;
 *   `next`: the lease to save, null to remove it, undefined to leave it alone.
 */
export function leaseStep({ lease, me, myName, hasTabs, now }) {
  const active = activeLease(lease, now);
  if (active && active.owner !== me) return { mine: false, other: active, next: undefined };
  if (active) {
    if (!hasTabs) return { mine: false, other: null, next: null };
    const since = typeof active.since === 'number' ? active.since : now;
    return { mine: now - since >= SETTLE_MS, other: null, next: { ...active, ownerName: myName, since, until: now + LEASE_MS } };
  }
  if (!hasTabs) return { mine: false, other: null, next: undefined };
  const lastRun = lease && typeof lease.lastRun === 'number' ? lease.lastRun : undefined;
  return {
    mine: false,
    other: null,
    next: { owner: me, ownerName: myName, since: now, until: now + LEASE_MS, ...(lastRun ? { lastRun } : {}) },
  };
}

/** The later of two run times (ms), either of which may be missing. */
export function latestRun(a, b) {
  const runs = [a, b].filter((t) => typeof t === 'number');
  return runs.length ? Math.max(...runs) : undefined;
}

/** A copy's name for showing: the one it was given, or "Computer" and the start of its id. */
export function instanceLabel(name, id) {
  return (typeof name === 'string' && name.trim()) || `Computer ${String(id).slice(1, 5)}`;
}
