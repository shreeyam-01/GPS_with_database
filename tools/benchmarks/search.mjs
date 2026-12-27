// Node 24. Compare ranking alone; DOM, network and GPS updates are separate tests.
import assert from "node:assert/strict";
import { normalizeQuery, rank, ranked, vehicleSearch } from "../../frontend/src/search.ts";

const original = (fleet) => (key) =>
  ranked(fleet, (v) => Math.min(rank(v.name, key), rank(v.id, key)));
const warmups = 6;
const pairs = 30;

function sample(make, fleet, keys) {
  const start = performance.now();
  const search = make(fleet);
  let count = search(keys[0]).length;
  const first = performance.now() - start;
  for (let i = 1; i < keys.length; i++) count += search(keys[i]).length;
  const total = performance.now() - start;
  return { first, rest: total - first, total, count };
}

function median(rows, metric) {
  const sorted = rows.map((row) => row[metric]).sort((a, b) => a - b);
  const i = sorted.length / 2;
  return Number(((sorted[i - 1] + sorted[i]) / 2).toFixed(4));
}

function summary(rows) {
  return {
    firstMs: median(rows, "first"),
    restMs: median(rows, "rest"),
    totalMs: median(rows, "total"),
  };
}

console.log({ node: process.version, warmups, pairs });
for (const size of [300, 2000]) {
  const fleet = Array.from({ length: size }, (_, i) => {
    const n = String(i + 1).padStart(4, "0");
    return { id: `demo-${n}`, name: `KTM ${n}` };
  });
  for (const input of ["B१२", "demo-०००१", "KTM 0100"]) {
    // Punctuation that leaves the normalized query unchanged skips ranking.
    const keys = [...new Set(Array.from(input, (_, i) => normalizeQuery(input.slice(0, i + 1))))];
    const reference = original(fleet);
    const candidate = vehicleSearch(fleet);
    for (const key of keys) {
      const a = reference(key);
      const b = candidate(key);
      assert.equal(a.length, b.length);
      assert.ok(a.every((v, i) => v === b[i]));
    }
    const runs = [[], []];
    const methods = [original, vehicleSearch];
    for (let i = 0; i < warmups + pairs; i++) {
      for (const j of i % 2 ? [1, 0] : [0, 1]) {
        const row = sample(methods[j], fleet, keys);
        if (i >= warmups) runs[j].push(row);
      }
      if (i >= warmups) assert.equal(runs[0].at(-1).count, runs[1].at(-1).count);
    }
    console.log(
      JSON.stringify({
        size,
        input,
        keys: keys.length,
        base: summary(runs[0]),
        candidate: summary(runs[1]),
      }),
    );
  }
}
