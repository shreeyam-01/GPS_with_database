import { expect, test } from "bun:test";
import { estimate } from "./bandwidth";
import { command, series } from "./run";
import { checkPass, metric, parseTable, trials } from "./trials";

test("a missing measurement cannot silently become zero or shift the CSV columns", () => {
  const row = parseTable("trial,missed,failed\r\nsmall,0,\r\n", "test.csv")[0];
  expect(metric(row, "missed")).toBe(0);
  expect(() => metric(row, "failed")).toThrow();
  expect(() => metric(row, "late")).toThrow();
  for (const invalid of [" ", "0x10", "-1", "Infinity", "0.5ms"])
    expect(() => metric({ value: invalid }, "value")).toThrow();
  for (const invalid of ["x,x\n1,2", "x,y\n1", ",x\n1,2", 'x,y\n1,"2"', "x\n1,2"])
    expect(() => parseTable(invalid, "test.csv")).toThrow();
});

test("rider, GPS and joint ramps start small and keep the same connection profiles", () => {
  for (const [i, n] of [10, 100, 1000].entries()) {
    expect(series.single[i].slice(0, 2)).toEqual([n, n]);
    expect(series.shared[i].slice(0, 2)).toEqual([n, 300]);
    expect(series.fleet[i].slice(0, 2)).toEqual([1000, n]);
  }
  expect(command(series.edge.at(-1)!).join(" ")).toBe(
    "bun run capacity 20000 300 https-edge-bypass 500 --nginx",
  );
  expect(series.sustained.map((t) => t[2].endsWith("-minute"))).toEqual([
    false,
    true,
    true,
    false,
    true,
    true,
  ]);
});

test("the egress model reserves 30%, rounds required hit rates up and detects impossible loads", () => {
  const rates = estimate(18000, 300, 500, 90);
  expect(rates).toMatchObject({
    warm_Mbps: 151.45,
    full_Mbps: 331.31,
    budget_Mbps: 350,
    minimum_immutable_hit_pct: 83.6,
  });
  expect(estimate(18000, 300, 500, 83.5).full_Mbps).toBeGreaterThan(350);
  expect(estimate(18000, 300, 500, 83.6).full_Mbps).toBeLessThanOrEqual(350);
  expect(estimate(6000, 2000, 500, 100).minimum_immutable_hit_pct).toBeNull();
  expect(estimate(1, 300, 500, 0, 0).minimum_immutable_hit_pct).toBe(0);
  for (const value of [-1, 101, NaN, Infinity])
    expect(() => estimate(1, 300, 500, value)).toThrow();
  expect(() => estimate(0, 300, 500)).toThrow();
  expect(() => estimate(1, 301, 500)).toThrow();
  expect(() => estimate(1, 300, Infinity)).toThrow();
});

test("even a complete response set must meet timing, dispatch, connection and resource limits", async () => {
  const rows = await trials("single-proxy.csv");
  const row = rows.solo10;
  expect(row.result).toBe("passed");
  for (const [key, value] of Object.entries({
    missed: "1",
    failed: "1",
    late: "1",
    throttles: "1",
    reports: "19",
    reads: "39",
    matched: "9",
    elapsed_ms: "19998",
    new_connections: "0",
    dispatch_max_ms: "101",
    dispatch_p95_ms: "16",
    peak_MiB: "3001",
    warmup_pct: "326",
    total_pct: "",
    get_p95_ms: "NaN",
    gps_p99_ms: "0",
    pending: "513",
    warmup_pending: "2.5",
    bun_pct: "",
    initial_p95_ms: "",
    deltas: "39",
  })) {
    expect(() => checkPass({ ...row, [key]: value })).toThrow();
  }
  const missed = Object.values(rows).filter((r) => r.result === "missed");
  expect(missed.length).toBeGreaterThan(0);
  for (const r of missed) expect(() => checkPass(r)).toThrow();
});

test("cache misses and immutable bytes must reconcile with the number of new guests", async () => {
  const rows = await trials("trials.csv");
  const row = rows.waitA20000;
  expect(row.cache_misses).toBe("7");
  for (const key of [
    "guest_requests",
    "guests",
    "cache_hits",
    "cache_misses",
    "immutable_bytes",
    "hit_bytes",
    "bypasses",
    "deltas",
  ]) {
    expect(() => checkPass({ ...row, [key]: String(Number(row[key]) + 1) })).toThrow();
  }
});

test("the toolchain comparison and release runs preserve the ramps, minutes and misses", async () => {
  const rows = Object.values(await trials("bun-tools.csv"));
  for (const server of ["ebe627f", "native", "ada2619"]) {
    const group = rows.filter((row) => row.server === server);
    for (const name of ["single", "fleet", "shared"]) {
      const ramp = group.filter((row) => row.trial.startsWith(`${server}-${name}-`));
      expect(ramp.map((row) => [+row.riders, +row.gps, row.result])).toEqual(
        series[name].slice(0, 3).map(([r, g]) => [r, g, "passed"]),
      );
    }
    const minutes = group.filter((row) => row.profile.endsWith("minute") && row.gps === "2000");
    const failures = group.filter((row) => row.result === "missed");
    const passed = minutes.filter((row) => row.result === "passed");
    expect(passed.map((row) => [+row.reads, +row.reports])).toEqual([
      [480000, 12000],
      [480000, 12000],
    ]);
    if (server === "ada2619") {
      expect(failures).toEqual([minutes[0]]);
      expect(failures[0]).toMatchObject({
        reads: "479994",
        reports: "12000",
        pending: "512",
        missed: "6",
        matched: "2000",
        failed: "0",
        throttles: "0",
      });
      continue;
    }
    expect(failures.length).toBe(2);
    for (const row of failures)
      expect(row).toMatchObject({
        riders: "170000",
        gps: "300",
        pending: "512",
        missed: "21",
        failed: "0",
        throttles: "0",
      });
  }
});
