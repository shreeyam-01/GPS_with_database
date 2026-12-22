import { SNAPSHOT_CACHE_MS, type Snapshot } from "@aayo/transit";

export type Clock = { server: number; received: number };
export type TimedSnapshot = Snapshot & { clock: Clock };

export const serverNow = (clock: Clock, time = Date.now()) =>
  clock.server + Math.max(0, time - clock.received);

/** Keep the rider's clock moving when another reader filled the snapshot
 * cache just before a departure. Trust the new timestamp if the gap exceeds
 * the cache lifetime plus the request duration, or the service changed. */
export function timeSnapshot(
  snapshot: Snapshot,
  previous: TimedSnapshot | undefined,
  received: number,
  requestMs: number,
): TimedSnapshot {
  let server = snapshot.time;
  if (previous?.networkVersion === snapshot.networkVersion && snapshot.time >= previous.time) {
    const estimate = serverNow(previous.clock, received);
    if (estimate > server && estimate - server <= SNAPSHOT_CACHE_MS + requestMs) server = estimate;
  }
  return { ...snapshot, clock: { server, received } };
}
