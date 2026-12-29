import { parseArgs } from "node:util";

// Mature replay sizes in bytes: HTTP/2 overhead, immediate delta/full, promoted delta/full.
const fleets = {
  300: [151, 3191, 9203, 2908, 8344],
  2000: [214, 17131, 46968, 15772, 43084],
};

const round = (n: number) => Number(n.toFixed(2));

/** Origin egress in decimal Mbit/s. Hits and new guests are percentages. */
export function estimate(
  riders: number,
  gps: number,
  link: number,
  hits = 0,
  guests = 2,
  promoted = false,
) {
  if (gps !== 300 && gps !== 2000) throw new Error("Choose 300 or 2000 GPS devices.");
  if (
    !Number.isSafeInteger(riders) ||
    riders < 1 ||
    !Number.isFinite(link) ||
    link <= 0 ||
    ![hits, guests].every((n) => n >= 0 && n <= 100)
  ) {
    throw new Error("Use a positive rider count and link, and percentages from 0 to 100.");
  }
  const [header, delta, fleet, smallDelta, smallFleet] = fleets[gps];
  const update = promoted ? smallDelta : delta;
  const full = promoted ? smallFleet : fleet;
  const polls = riders / 5;
  const arrivals = (polls * guests) / 100;
  const replies = (gps / 10) * 116;
  const immutable = arrivals * 471930;
  const live = replies + arrivals * (22693 + 5000);
  const other = live + immutable * (1 - hits / 100);
  const warm = other + polls * (header + update) + arrivals * (full - update);
  const recovery = other + polls * (header + full);
  const factor = (8 * 1.06) / 1_000_000;
  const budget = link * 0.7;
  // Even a perfect cache cannot reduce live or private traffic.
  const floor = (live + polls * (header + full)) * factor;
  let required: number | null = 0;
  if (floor > budget) required = null;
  else if (floor + immutable * factor > budget) {
    required = Math.ceil(1000 * (1 - (budget - floor) / (immutable * factor))) / 10;
  }
  return {
    polls_per_s: polls,
    gps_per_s: gps / 10,
    guests_per_s: arrivals,
    warm_Mbps: round(warm * factor),
    full_Mbps: round(recovery * factor),
    budget_Mbps: round(budget),
    spare_within_budget_Mbps: round(budget - recovery * factor),
    full_at_100_pct_hits_Mbps: round(floor),
    minimum_immutable_hit_pct: required,
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      hits: { type: "string", default: "0" },
      guests: { type: "string", default: "2" },
      promoted: { type: "boolean" },
    },
  });
  const args = [...positionals, values.hits, values.guests];
  if (positionals.length !== 3 || args.some((s) => !s.trim())) {
    throw new Error(
      "Usage: bun tools/benchmarks/bandwidth.ts RIDERS GPS Mbps [--hits %] [--guests %] [--promoted]",
    );
  }
  const [riders, gps, link, hits, guests] = args.map(Number);
  console.log(JSON.stringify(estimate(riders, gps, link, hits, guests, values.promoted), null, 2));
}
