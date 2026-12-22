import { expect, test } from "bun:test";
import { along, departures, rideMs, upcoming } from "@aayo/transit";
import { pilot, validateCatalogue } from "../src/catalogue";
import { openDatabase } from "../src/database";
import { FleetStore } from "../src/fleet";
import { roadService } from "../src/road-service";
import { conditions, trafficRetention } from "../src/traffic";

const index = validateCatalogue(pilot, true);
const now = Date.UTC(2026, 11, 22, 3, 15);

test("fixed registrations survive zero, partial and complete tracking; no predicted return trips", () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, index);
  for (const percent of [0, 50, 100, undefined]) {
    const { registered, senders } = roadService(index, 530, percent);
    store.provision(registered);
    const list = store.roster().vehicles;
    expect(list.length).toBe(530);
    expect(list.filter((v) => v.gps).length).toBe(senders.length);
    if (percent === 0 || percent === 100) expect(senders.length).toBe(percent ? 530 : 0);
    if (percent === undefined) {
      expect(senders.length).toBe(307);
      expect(list.filter((v) => v.routeId === "B20").every((v) => !v.gps)).toBe(true);
    }
    for (const unit of senders) {
      if (!unit.reading) throw new Error("Missing driver");
      store.ingest(unit.reading(now), unit.token, now);
    }
    const { vehicles } = store.snapshot(now);
    expect(vehicles.length).toBe(senders.length);
    expect(vehicles.every((v) => v.unscheduled && !v.offRoute && !v.departAt)).toBe(true);
    for (const entries of departures(index, vehicles, now).values())
      expect(entries.some((e) => e.repeatMs || e.afterTurn)).toBe(false);
  }
});

test("the road service slows, stops and turns on the same line across missed updates", () => {
  const [unit] = roadService(index, 1).senders;
  const read = unit.reading;
  if (!read) throw new Error("No driver");
  const observed = new Set<number>();
  const line = unit.schedule.line;
  const ends = new Set<number>();
  for (let time = now; time < now + 4 * 3600000; time += 10000) {
    const fix = read(time);
    observed.add(fix.speedKmph);
    const terminal = line.stops.findIndex(
      (s) => s.point[0] === fix.longitude && s.point[1] === fix.latitude,
    );
    if (!fix.speedKmph && terminal >= 0) ends.add(terminal);
  }
  expect(ends.has(0)).toBe(true);
  expect(ends.has(line.stops.length - 1)).toBe(true);
  expect(ends.size).toBeGreaterThan(4);
  expect(observed.size).toBeGreaterThan(50);
});

test("authenticated progress informs only its directed section, with bounded history and no duplicate weighting", () => {
  using db = openDatabase(":memory:", true);
  const store = new FleetStore(db, index);
  const { registered, senders } = roadService(index, 1);
  store.provision(registered);
  const [unit] = senders;
  const { line } = unit.schedule;
  const i = line.offsets.findIndex((d, j) => line.offsets[j + 1] - d > 400);
  expect(i).toBeGreaterThanOrEqual(0);
  for (let j = 0; j < 4; j++) {
    const { point, heading } = along(line, line.offsets[i] + 100 + j * 15);
    const time = now + j * 10000;
    const fix = {
      deviceId: unit.deviceId,
      longitude: point[0],
      latitude: point[1],
      speedKmph: 5.4,
      headingDegrees: heading,
      recordedAt: new Date(time).toISOString(),
    };
    expect(store.ingest(fix, unit.token, time)).toBe("accepted");
    expect(store.ingest(fix, unit.token, time)).toBe("duplicate");
    if (j < 3) expect(conditions(db, index.version, time).size).toBe(0);
  }
  const time = now + 30000;
  const [v] = store.snapshot(time).vehicles;
  expect(v.traffic).toEqual({ [i]: 5.4 });
  expect(rideMs(line, i, i + 1, v)).toBeGreaterThan(rideMs(line, i, i + 1));
  const next = upcoming(line, v, time)[0];
  expect(next.at).toBeGreaterThan(upcoming(line, { ...v, traffic: undefined }, time)[0].at);
  expect(conditions(db, index.version, time).size).toBe(1);
  expect(conditions(db, "changed", time).size).toBe(0);
  expect(conditions(db, index.version, time + 600000).size).toBe(0);
  expect(db.query("SELECT samples FROM traffic").all()).toEqual([{ samples: 3 }]);
  store.prune(time + trafficRetention);
  expect(db.query("SELECT * FROM traffic").all()).toEqual([]);
});
