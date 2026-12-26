import { EXPIRE_MS, type FeedSnapshot, FRESH_MS, SNAPSHOT_CACHE_MS } from "@aayo/transit";

export const POLL_MS = 5_000;

export type Clock = { server: number; received: number };
export type TimedSnapshot = FeedSnapshot & { clock: Clock };

export const serverNow = (clock: Clock, time = Date.now()) =>
  clock.server + Math.max(0, time - clock.received);

/** A repeated snapshot must keep ageing. For a new snapshot, correct only
 * for the shared cache and request delay; the phone clock can jump. */
export function timeSnapshot(
  snapshot: FeedSnapshot,
  previous: TimedSnapshot | undefined,
  received: number,
  requestMs: number,
): TimedSnapshot {
  let server = snapshot.time;
  if (previous?.networkVersion === snapshot.networkVersion && snapshot.time >= previous.time) {
    const estimate = serverNow(previous.clock, received);
    if (snapshot.time === previous.time || estimate - server <= SNAPSHOT_CACHE_MS + requestMs)
      server = Math.max(server, estimate);
  }
  return { ...snapshot, clock: { server, received } };
}

/** Membership changes a millisecond after either inclusive age limit.
 * Between those boundaries a departure can expire without moving any GPS pins. */
export function signalWindow(vehicles: readonly { recordedAt: number }[], now: number) {
  let since = -Infinity;
  let expires = Infinity;
  for (const { recordedAt } of vehicles) {
    const stale = recordedAt + FRESH_MS + 1;
    const hidden = recordedAt + EXPIRE_MS + 1;
    if (now < stale) expires = Math.min(expires, stale);
    else if (now < hidden) {
      since = Math.max(since, stale);
      expires = Math.min(expires, hidden);
    } else since = Math.max(since, hidden);
  }
  return { since, expires };
}
