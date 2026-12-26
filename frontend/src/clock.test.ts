import { expect, test } from "bun:test";
import { EXPIRE_MS, FRESH_MS, SNAPSHOT_CACHE_MS } from "@aayo/transit";
import { serverNow, signalWindow, timeSnapshot } from "./clock";

const time = Date.UTC(2026, 0, 1);
const snapshot = { networkVersion: "pilot", time, vehicles: [] };
const received = time + 540_000; // The phone is nine minutes fast.
const first = timeSnapshot(snapshot, undefined, received, 20);

test("a shared GPS response keeps elapsed time without changing the source timestamp", () => {
  expect(serverNow(first.clock, received - 20)).toBe(time);
  const cached = { ...snapshot, time: time + 4300 };
  const second = timeSnapshot(cached, first, received + 5000, 30);
  expect(second.time).toBe(cached.time);
  expect(second.vehicles).toBe(cached.vehicles);
  expect(second.clock.server).toBe(time + 5000);
  expect(serverNow(second.clock, received + 6000)).toBe(time + 6000);
  // A later fix advances normally, even when the phone clock is offset.
  const fresh = { ...snapshot, time: time + 10_200 };
  expect(timeSnapshot(fresh, second, received + 10_000, 10).clock.server).toBe(fresh.time);
});

test("only cache and request delays can extend the previous GPS clock", () => {
  const later = { ...snapshot, time: time + 5000 };
  const slow = received + 5000 + SNAPSHOT_CACHE_MS + 1800;
  expect(timeSnapshot(later, first, slow, 1800).clock.server).toBe(time + slow - received);
  expect(timeSnapshot(later, first, slow, 1799).clock.server).toBe(later.time);
  const other = { ...later, networkVersion: "replacement" };
  expect(timeSnapshot(other, first, received + 5300, 30).clock.server).toBe(later.time);
  const corrected = { ...snapshot, time: time - 200 };
  expect(timeSnapshot(corrected, first, received + 100, 10).clock.server).toBe(corrected.time);
});

test("receiving a duplicate snapshot does not renew the GPS lifetime", () => {
  const repeated = timeSnapshot(snapshot, first, received + FRESH_MS + 1, 20);
  expect(repeated.clock.server).toBe(time + FRESH_MS + 1);
  expect(timeSnapshot(snapshot, repeated, received + EXPIRE_MS + 1, 20).clock.server).toBe(
    time + EXPIRE_MS + 1,
  );
});

test("clock updates preserve the visible fleet until a freshness boundary", () => {
  const signals = [time, time - 2300, time - EXPIRE_MS + 1000, time].map((recordedAt) => ({
    recordedAt,
  }));
  const cutoffs = signals.flatMap(({ recordedAt }) => [
    recordedAt + FRESH_MS,
    recordedAt + EXPIRE_MS,
  ]);
  for (const cutoff of cutoffs) {
    const before = signalWindow(signals, cutoff);
    const after = signalWindow(signals, cutoff + 1);
    expect(before.expires).toBe(cutoff + 1);
    expect(after.since).toBe(cutoff + 1);
    for (const lifetime of [FRESH_MS, EXPIRE_MS]) {
      const visible = (at: number) => signals.filter((v) => at - v.recordedAt <= lifetime);
      expect(visible(before.since)).toEqual(visible(cutoff));
    }
  }
  expect(signalWindow([], time)).toEqual({ since: -Infinity, expires: Infinity });
});
