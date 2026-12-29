import assert from "node:assert/strict";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { estimate } from "./bandwidth";
import {
  amber,
  type Bar,
  bold,
  compare,
  count,
  date,
  end,
  Figure,
  forest,
  type Group,
  ink,
  last,
  muted,
  rendered,
  stop,
} from "./figure";
import { history } from "./history";
import { charts, metric, readTable, type Row, trials, type Trials } from "./trials";

function matched(a: Row, b: Row, keys: string[]) {
  for (const key of keys)
    assert.equal(a[key], b[key], `${a.trial} / ${b.trial}: mismatched ${key}`);
}

function comparisons(rows: Trials) {
  function pair(a: string, b: string) {
    matched(rows[a], rows[b], ["riders", "gps", "profile", "result"]);
    assert.equal(rows[a].result, "passed");
    return [rows[a], rows[b]];
  }
  function proxy(a: string, b: string): Bar[] {
    return pair(a, b).map((r, i) => [
      i ? "nginx + GPS Caddy" : "Caddy",
      +r.proxy_pct,
      +r.total_pct,
      +r.get_p95_ms,
    ]);
  }
  compare(
    "proxy",
    "Rider HTTPS",
    "The proxy used the most CPU",
    "300 moving GPS streams · same Bun server · same 96-request pool · 20 seconds",
    [
      ["Proxy CPU %", 180, 2],
      ["Group CPU %", 260, 2],
      ["GET p95 · ms", 1.3, 2],
    ],
    [
      ["60,000 riders · 12,000 GET/s", proxy("control60k", "edge60000")],
      ["120,000 riders · 24,000 GET/s", proxy("control120k", "edge120000")],
    ],
    "100% = one core. Group includes Bun, SQLite, both proxy roles and the generator.",
    date,
  );
  function tls(size: number): Bar[] {
    const [a, b] = pair(`caddy${size}`, `web${size}`);
    const [, c] = pair(`web${size}`, `native${size}`);
    return [a, b, c].map((r, i) => [
      ["Caddy", "nginx", "Direct Bun TLS"][i],
      +r.total_pct,
      +r.get_p95_ms,
      +r.gps_p95_ms,
    ]);
  }
  compare(
    "tls",
    "HTTPS · three paths",
    "How much does the TLS endpoint cost?",
    "Rider HTTPS changes · 300 GPS streams keep Caddy mTLS · 20 seconds after warmup",
    [
      ["Group CPU %", 260, 2],
      ["GET p95 · ms", 2, 2],
      ["GPS p95 · ms", 2, 2],
    ],
    [
      ["60,000 riders · 12,000 GET/s", tls(60000)],
      ["120,000 riders · 24,000 GET/s", tls(120000)],
    ],
    "The group includes the generator. The direct control has no rider access log or proxy.",
    date,
  );
  function dense(n: number): Bar[] {
    return pair(`oldrows${n}`, `fresh${n}`).map((r, i) => [
      i ? "Changed rows" : "Full query",
      +r.get_p95_ms,
      +r.gps_p95_ms,
      +r.gps_p99_ms,
    ]);
  }
  compare(
    "ingest",
    "GPS + map",
    "Shorter stalls at 5,000 reports/s",
    "1,000 riders · 200 GET/s · direct HTTP with gzip · staggered GPS reports · 20 seconds",
    [
      ["GET p95 · ms", 45, 2],
      ["GPS p95 · ms", 45, 2],
      ["GPS p99 · ms", 80, 2],
    ],
    [
      ["10,000 GPS · 1,000 POST/s", dense(10000)],
      ["40,000 GPS · 4,000 POST/s", dense(40000)],
      ["50,000 GPS · 5,000 POST/s", dense(50000)],
    ],
    "All six completed. The small 10,000-device p95 increased while the longer tail fell.",
    date,
  );
  function joint(n: number): Bar {
    const r = rows[`both${n}`];
    assert(+r.riders === n && +r.gps === n && r.result === "passed", "Expected equal populations");
    return [`${count(n)} / ${count(n)}`, +r.get_p95_ms, +r.gps_p95_ms, +r.peak_MiB];
  }
  compare(
    "joint",
    "Small fleets",
    "Add riders and trackers together",
    "Riders / GPS · nginx and gRPC · 20 s after warmup · zero misses, errors or throttles",
    [
      ["GET p95 · ms", 5, 2],
      ["GPS p95 · ms", 5, 2],
      ["Peak MiB", 210, 2],
    ],
    [
      [
        "Five-second polls and ten-second reports · 2 / 1 to 200 / 100 requests per second",
        [10, 100, 1000].map(joint),
      ],
    ],
    "More readers can share a cached frame. Each GPS report still needs its own receipt.",
    date,
  );
  function streams(n: number): Bar {
    const r = rows[n === 1000 ? "both1000" : `stress${n}`];
    assert(
      r.riders === "1000" && +r.gps === n && r.result === "passed",
      "Expected 1,000 readers with active GPS streams",
    );
    return [`${count(n)} · ${count(n / 10)}/s`, +r.total_pct, +r.peak_MiB, +r.gps_p99_ms];
  }
  compare(
    "streams",
    "GPS gateway",
    "Memory rose as more streams stayed open",
    "1,000 riders · 200 GET/s · nginx · one stream per moving device through a shared gateway",
    [
      ["Group CPU %", 60, 1],
      ["Peak MiB", 1200, 0],
      ["GPS p99 · ms", 9, 2],
    ],
    [
      [
        "Devices · receipts per second · 20 s after warmup · no missed slots or throttles",
        [1000, 2000, 5000, 10000].map(streams),
      ],
    ],
    "The memory peak includes both clients. Separate TLS connections have a different cost.",
    date,
  );
  function byLimit(riders: number): Bar[] {
    return ["socket", "pool64r"].map((prefix, i) => {
      const limit = i ? 64 : 96;
      const r = rows[prefix + riders];
      assert(
        r.result === "passed" &&
          +r.http_limit === limit &&
          +r.gps === 300 &&
          +r.riders === riders &&
          r.proxy === "nginx" &&
          r.profile === "https-grpc-preconnect",
        "Unexpected HTTP connection trial",
      );
      return [`Limit ${limit}`, metric(r, "new_connections"), +r.get_max_ms, +r.pending];
    });
  }
  compare(
    "reuse",
    "Load generator",
    "Fewer connections at the same polling rate",
    "nginx · 300 moving GPS devices · 96 health requests · 5 s of initial fleets · 20 s of updates",
    [
      ["Connections", 2200, 0],
      ["Slowest GET · ms", 40, 2],
      ["Peak jobs", 512, 0],
    ],
    [60000, 120000, 160000].map((n): Group => [
      `${count(n)} readers · ${count(n / 5)} GET/s`,
      byLimit(n),
    ]),
    "Connections include startup. GETs and jobs cover the timed phase. All six trials passed.",
    "27 DEC 2026",
  );
}

function singleProxy(rows: Trials) {
  function pair(split: string, single: string, order = ""): Group {
    const a = rows[split],
      b = rows[single];
    assert(
      a.proxy === "nginx" &&
        b.proxy === "nginx-only" &&
        a.result === "passed" &&
        a.server === "631371c",
      split,
    );
    matched(a, b, ["server", "driver", "result", "riders", "gps", "profile", "http_limit"]);
    const seconds = a.profile.endsWith("minute") ? 60 : 20;
    const caption = `${count(+a.riders)} rider schedules · ${count(+a.gps)} GPS streams · ${seconds} s timed${order}`;
    return [
      caption,
      [a, b].map((r, i): Bar => [
        i ? "nginx only" : "nginx + Caddy",
        +r.total_pct,
        +r.peak_MiB,
        +r.gps_p95_ms,
      ]),
    ];
  }
  compare(
    "single-proxy",
    "Managed GPS",
    "One nginx service for both sites",
    "Bun · up to 64 active GETs · client certificates and device tokens for GPS",
    [
      ["Group CPU %", 140, 1],
      ["Peak MiB", 1600, 0],
      ["GPS p95 · ms", 2, 2],
    ],
    [
      pair("controlAbaselinenginx", "controlAbaselinenginx-only"),
      pair("citySplit", "citySingle"),
      pair("gatewaySplit", "gatewaySingle", " · nginx first"),
      pair("tailASplit", "tailASingle", " · Caddy first"),
    ],
    "CPU and RAM include the generator. Each pair changes the GPS proxy.",
    "27 DEC 2026",
  );
}

async function independent() {
  const values = { caddy: new Map<string, Bar>(), nginx: new Map<string, Bar>() };
  for (const r of await readTable("connections.csv")) {
    const n = (key: string) => metric(r, key);
    const riders = n("riders"),
      gps = n("gps"),
      ramp = n("ramp_s"),
      run = n("run");
    assert(
      (ramp === 5 || ramp === 15) && [riders, gps, run].every(Number.isSafeInteger),
      "Invalid socket ramp",
    );
    let expected = 0;
    for (let t = 5; t < ramp; t += 5) expected += Math.ceil((riders * t) / ramp);
    assert(
      n("early") === expected &&
        n("throttles") === 0 &&
        n("first") === riders &&
        n("updates") === riders * 3 &&
        (r.gps_proxy === "caddy" || r.gps_proxy === "nginx") &&
        n("initial_p95_ms") > 0 &&
        n("get_p95_ms") > 0 &&
        n("get_p95_ms") <= Math.min(60, n("get_max_ms")) &&
        n("gps_p95_ms") > 0 &&
        n("gps_p95_ms") <= 100 &&
        n("up_bytes") > 0 &&
        n("down_bytes") > 0 &&
        n("reports") === gps * (1 + Math.floor((ramp + 15) / 10)),
      "Invalid independent connection totals",
    );
    const table = values[r.gps_proxy];
    const key = [riders, gps, ramp, run].join(",");
    assert(!table.has(key), "Duplicate socket trial");
    const label = `${count(riders)} / ${count(gps)}${run === 2 ? " · repeat" : ""}`;
    table.set(key, [label, n("get_p95_ms"), n("max_group_pct"), n("peak_MiB")]);
  }
  function group(proxy: keyof typeof values) {
    const cases = ["1000,300,5,1", "10000,300,15,1", "10000,300,15,2", "6000,2000,15,1"];
    assert.equal(values[proxy].size, cases.length);
    return cases.map((key) => {
      const row = values[proxy].get(key);
      assert(row, `Missing ${proxy} socket trial: ${key}`);
      return row;
    });
  }
  compare(
    "sockets",
    "Individual connections",
    "One TLS connection per rider and tracker",
    "Riders / GPS · HTTP/2 via nginx · three update cycles · stationary fixes",
    [
      ["GET p95 · ms", 2.5, 3],
      ["Group CPU %", 115, 1],
      ["Peak MiB", 1600, 0],
    ],
    [
      ["Caddy for GPS · highest 10-second group CPU with riders", group("caddy")],
      ["nginx for GPS · highest 10-second group CPU with riders", group("nginx")],
    ],
    "Peak includes both clients. Riders arrived over 5 seconds for 1,000 and 15 seconds otherwise.",
    "27 DEC 2026",
  );
}

function budgets() {
  function model(riders: number, gps: number, link: number, hits = 0): Bar {
    const r = estimate(riders, gps, link, hits);
    return [
      `${count(riders)} / ${count(gps)}`,
      r.warm_Mbps,
      r.full_Mbps,
      r.spare_within_budget_Mbps,
    ];
  }
  compare(
    "budget",
    "Model · origin egress",
    "Leave enough room for a full refresh",
    "Riders / GPS · mature Brotli · HTTP/2 · 2% new guests · Mbit/s · 30% of link reserved",
    [
      ["Warm", 700, 1],
      ["Full refresh", 700, 1],
      ["Spare in budget", 125, 1],
    ],
    [
      [
        "500 Mbit/s · 350 budget · all files from origin",
        [model(10000, 300, 500), model(3000, 2000, 500)],
      ],
      [
        "500 Mbit/s · 350 budget · 90% of immutable bytes served elsewhere",
        [model(18000, 300, 500, 90), model(4000, 2000, 500, 90)],
      ],
      [
        "1 Gbit/s · 700 budget · all files from origin",
        [model(20000, 300, 1000), model(6000, 2000, 1000)],
      ],
    ],
    "Warm and full share a scale. Spare = budget minus full. Offline downloads are extra.",
    "27 DEC 2026",
  );
}

function pressure(rows: Trials) {
  const fig = new Figure(
    "Limit · 300 GPS",
    "Good p95, but the queue still filled",
    "Prepared rider connections · 512 pending jobs maximum · 20 s scheduled",
    date,
  );
  const cols = [110, 216, 310, 428, 544, 736, 848];
  fig.headings(
    cols,
    ["Riders", "GET/s¹", "CPU %", "Peak MiB", "p95 ms", "Timed peak", "Missed"],
    166,
  );
  let y = 202;
  for (const [caption, names] of [
    [
      "nginx · original server and driver · first ramp",
      ["edge120000", "edge140000", "edge160000", "edge180000", "edge200000"],
    ],
    [
      "nginx · preallocated timings · original server · first attempt and repeat",
      ["alloc120000", "allocB120000"],
    ],
    [
      "nginx · background compression · 96 active HTTP requests allowed",
      ["packed60000", "packed120000", "packed160000", "packed180000"],
    ],
    [
      "Direct Bun TLS · background compression · 96 active HTTP requests allowed",
      ["native60000", "native120000", "native160000", "native180000", "native200000"],
    ],
    [
      "nginx · background compression · 64 active HTTP requests allowed",
      ["pool64r60000", "pool64r120000", "fixedSmall160000", "fixedSmall180000", "fixedSmall200000"],
    ],
  ] as const) {
    fig.section(y, caption);
    for (const name of names) {
      const r = rows[name],
        riders = +r.riders,
        peak = +r.pending;
      const color = r.result === "passed" ? forest : stop;
      y += 34;
      const values = [
        count(riders),
        count(riders / 5),
        r.total_pct,
        r.peak_MiB,
        r.get_p95_ms,
        peak,
        r.missed,
      ];
      values.forEach((v, i) =>
        fig.text(cols[i], y, v, 18, i >= 5 ? color : ink, i === 0 || i === 6 ? last : end),
      );
      fig.bar(568, y, 115, peak, 512, color, true);
      fig.description.push(
        `${count(riders)} riders: ${peak} pending jobs, ${r.missed} missed, ${r.failed} failed`,
      );
    }
    y += 48;
  }
  fig.text(
    32,
    y,
    "¹ Offered GET/s. CPU and RAM cover the whole group. p95 covers completed GETs.",
    18,
    muted,
  );
  fig.save(
    "pressure",
    y + 20,
    "Zero HTTP failures throughout. A missed slot fails a trial even if the server never saw it.",
  );
}

function minutes(rows: Trials, single: Trials) {
  const fig = new Figure(
    "Repeat trials · 300 GPS",
    "Did all twelve updates reach each rider?",
    "60 s scheduled · verified HTTPS and streaming GPS · 512 pending jobs maximum",
    date,
  );
  fig.headings(
    [130, 251, 377, 648, 751, 848],
    ["Riders", "CPU %", "Peak MiB", "Reads / offered", "Jobs", "Missed"],
  );
  let y = 202;
  const candidates = [...Object.values(rows), ...Object.values(single)].filter(
    (r) => r.profile.endsWith("-minute") && r.gps === "300",
  );
  for (const [caption, proxy, limit, driver] of [
    ["nginx + Caddy · 96 active requests allowed", "nginx", "96"],
    ["Direct Bun TLS · 96 active requests allowed", "direct", "96"],
    ["nginx + Caddy · 64 active requests allowed", "nginx", "64"],
    [
      "nginx only · original generator · 180,000 used the discarded server change",
      "nginx-only",
      "64",
      "original",
    ],
    [
      "nginx only · 64 active requests · shared request headers and timers",
      "nginx-only",
      "64",
      "deadline",
    ],
    ["nginx + Caddy · 64 active requests · shared headers and timers", "nginx", "64", "deadline"],
  ]) {
    const selected = candidates.filter(
      (r) => r.proxy === proxy && r.http_limit === limit && r.driver === driver,
    );
    if (!selected.length) continue;
    fig.section(y, caption);
    for (const r of selected.sort((a, b) => +a.riders - +b.riders || +b.reads - +a.reads)) {
      const n = +r.riders,
        reads = +r.reads,
        ok = r.result === "passed",
        color = ok ? forest : stop;
      y += 40;
      fig.text(130, y, count(n), 19, ink, last);
      fig.text(251, y, ok ? r.total_pct : "—", 19, ink, end);
      fig.text(377, y, r.peak_MiB, 19, ink, end);
      fig.bar(403, y, 129, reads, 12 * n, color, true);
      fig.text(648, y, count(reads), 19, color, last);
      fig.text(751, y, r.pending, 19, ink, end);
      fig.text(848, y, r.missed, 19, color, last);
      fig.description.push(
        `${count(n)} riders: ${count(reads)} of ${count(n * 12)} reads; ${r.missed} missed slots`,
      );
    }
    y += 50;
  }
  fig.text(
    32,
    y,
    "Bar = completed fraction. Jobs = peak outstanding during timing. CPU shown for passes.",
    18,
    muted,
  );
  fig.save(
    "minutes",
    y + 21,
    "Red means the trial missed work. More than 20 misses or failures stop the trial early.",
  );
}

function recovery() {
  const fig = new Figure(
    "Fleet edit",
    "A fleet edit filled the 500 Mbit/s link",
    "300 GPS devices · 2% new guests · first five seconds of outbound HTTPS traffic",
  );
  fig.text(32, 168, "Riders", 17, muted, bold);
  fig.text(132, 168, "Static assets", 17, muted, bold);
  fig.text(284, 168, "0", 17, muted);
  fig.text(606, 168, "350 budget", 17, amber, { anchor: "middle", bold: true });
  fig.text(744, 168, "500", 17, muted, end);
  fig.text(848, 168, "Mbit/s", 17, muted, last);
  fig.rect(606, 181, 138, 280, "#f9ecd6");
  fig.rect(606, 181, 2, 280, amber);
  const rates = [
    [10000, 314.12, 168.88],
    [15000, 471.85, 254.44],
    [20000, null, 339.34],
  ] as const;
  rates.forEach(([riders, origin, cached], i) => {
    let y = 214 + 100 * i;
    fig.text(32, y + 18, count(riders), 19, ink, bold);
    for (const [label, rate, color] of [
      ["All at origin", origin, ink],
      ["90% cached", cached, forest],
    ] as const) {
      fig.text(132, y, label, 18, color);
      let result: string;
      if (rate === null) {
        result = "Stopped at 2.35 s · 21 missed slots";
        fig.text(284, y, result, 18, stop, bold);
      } else {
        fig.rect(284, y - 15, (rate / 500) * 460, 17, color);
        result = `${rate.toFixed(2)} Mbit/s`;
        fig.text(848, y, rate.toFixed(2), 19, color, last);
      }
      fig.description.push(`${count(riders)} riders, ${label}: ${result}`);
      y += 36;
    }
  });
  fig.save(
    "recovery",
    475,
    "The cache model moves 90% of immutable bytes off the origin. Live data stays on it.",
  );
}

function edits(rows: Trials) {
  const fig = new Figure(
    "Bandwidth · operator edit",
    "A rename can travel with the next fix",
    "First 5 seconds at the origin · 2% new guests · encrypted bytes plus 6% · nginx",
    date,
  );
  fig.headings(
    [147, 236, 411, 595, 731, 848],
    ["Riders", "GPS", "Full fleet", "Name update", "Saved", "Patches"],
  );
  let y = 202;
  for (const [caption, ids] of [
    ["500 Mbit/s · all guest requests at origin", "bc"],
    ["500 Mbit/s · 90% of immutable requests served elsewhere", "fg"],
    ["1,000 Mbit/s · all guest requests at origin", "de"],
  ]) {
    fig.section(y, caption);
    for (const suffix of ids) {
      const full = rows["ng" + suffix],
        patch = rows["patch" + suffix];
      matched(full, patch, ["link_Mbps", "riders", "gps", "guest_requests", "result"]);
      assert.equal(full.result, "passed");
      y += 42;
      const riders = count(+full.riders),
        devices = count(+full.gps);
      const a = +full.first_Mbps,
        b = +patch.first_Mbps;
      fig.text(147, y, riders, 19, ink, last);
      fig.text(236, y, devices, 19, ink, end);
      for (const [x, value, color] of [
        [411, a, ink],
        [595, b, forest],
      ] as const) {
        fig.bar(x - 150, y, 80, value, 700, color, true);
        fig.text(x, y, value.toFixed(2), 18, color, end);
      }
      fig.text(731, y, `${(((a - b) / a) * 100).toFixed(1)}%`, 18, forest, last);
      fig.text(848, y, count(+patch.name_patches), 18, ink, end);
      fig.description.push(
        `${riders} riders / ${devices} GPS: ${a.toFixed(2)} to ${b.toFixed(2)} Mbit/s`,
      );
    }
    y += 50;
  }
  fig.save(
    "rename",
    y - 20,
    "Rates in Mbit/s. Older clients, expired cursors and new arrivals still get the full fleet.",
  );
}

function cache(rows: Trials) {
  const fig = new Figure(
    "500 Mbit/s · measured",
    "Which change saves more bandwidth?",
    "15,000 riders · 300 moving GPS · 60 new guests/s · encrypted traffic plus 6%",
    date,
  );
  fig.text(32, 166, "First five seconds after a rename", 18, muted, bold);
  fig.text(714, 166, "350 budget", 17, stop, last);
  fig.text(848, 166, "Mbit/s", 18, muted, last);
  let y = 204;
  for (const [caption, suffix] of [
    ["Every page request reaches the origin", "h"],
    ["90% of immutable assets served elsewhere", "i"],
  ]) {
    fig.section(y, caption);
    for (const [key, label] of [
      ["ng", "Full fleet"],
      ["patch", "Name update"],
    ]) {
      const r = rows[key + suffix];
      assert(
        r.result === "passed" &&
          r.riders === "15000" &&
          r.gps === "300" &&
          r.link_Mbps === "500" &&
          r.proxy === "nginx",
        r.trial,
      );
      y += 43;
      const rate = +r.first_Mbps;
      fig.text(32, y, label);
      fig.bar(212, y, 520, rate, 500, key === "ng" ? ink : forest, true);
      fig.rect(212 + 520 * 0.7 - 1, y - 19, 2, 26, stop);
      fig.text(848, y, rate.toFixed(2), 19, ink, last);
      fig.description.push(`${label}: ${rate.toFixed(2)} Mbit/s`);
    }
    y += 50;
  }
  fig.save(
    "cache",
    y - 20,
    "Red mark = 70% of the link. Offload is simulated. Every rider still receives live data.",
  );
}

function edge(rows: Trials) {
  const fig = new Figure(
    "Local asset cache",
    "An empty cache and a full guest download",
    "One nginx cache · 500 Mbit/s origin link · 300 GPS · same seven public files per guest",
    date,
  );
  fig.text(32, 164, "Guest files", 17, muted, bold);
  fig.headings(
    [402, 522, 624, 747, 848],
    ["First 5 s · Mbit/s", "All · Mbit/s", "Hits", "Guest p95", "Missed"],
  );
  let y = 202;
  for (const n of [1000, 15000, 20000]) {
    fig.section(y, `${count(n)} riders · ${count(n / 5)} reads/s · ${n / 250} new guests/s`);
    for (const [profile, label] of [
      ["https-edge-bypass", "Bypass"],
      ["https-edge", "Cached"],
      ["https-rename-edge", "Cached + rename"],
    ]) {
      const cases = Object.values(rows).filter(
        (r) => r.trial.startsWith("real") && r.profile === profile && +r.riders === n,
      );
      assert.equal(cases.length, 1, profile);
      const [r] = cases;
      assert(r.link_Mbps === "500" && r.gps === "300" && r.proxy === "nginx", r.trial);
      y += 42;
      const hit = `${((+r.hit_bytes / +r.immutable_bytes) * 100).toFixed(2)}%`;
      const color = r.result !== "passed" ? stop : label === "Bypass" ? ink : forest;
      fig.text(32, y, label, 18, color);
      let first: string;
      if (r.first_Mbps) {
        fig.bar(197, y, 130, +r.first_Mbps, 500, color, true);
        fig.text(402, y, r.first_Mbps, 18, color, last);
        first = `first five seconds ${r.first_Mbps} Mbit/s`;
      } else {
        first = `Stopped at ${(+r.elapsed_ms / 1000).toFixed(2)} s`;
        fig.text(402, y, first, 18, stop, last);
      }
      [r.timed_Mbps, hit, r.guest_p95_ms, r.missed].forEach((value, i) =>
        fig.text([522, 624, 747, 848][i], y, value, 18, color, end),
      );
      fig.description.push(
        `${label}: ${first}, overall ${r.timed_Mbps} Mbit/s, ${hit} of immutable bytes cached, guest p95 ${r.guest_p95_ms} ms, ${r.missed} missed slots`,
      );
    }
    y += 50;
  }
  fig.text(
    32,
    y,
    "Hits = share of immutable bytes served from cache. Guest p95 = 11 extra requests in ms.",
    18,
    muted,
  );
  fig.save(
    "edge",
    y + 20,
    "All = origin rate over elapsed time. Each trial starts cold. Only the last mode sends name updates.",
  );
}

function cacheWait(rows: Trials) {
  const values = Array.from("ABCD", (letter): Bar => {
    const short = letter === "B" || letter === "C";
    const r = rows[`wait${letter}20000`];
    assert(
      r.profile === (short ? "https-edge-25ms" : "https-edge") &&
        r.riders === "20000" &&
        r.gps === "300" &&
        r.proxy === "nginx" &&
        r.link_Mbps === "500" &&
        r.result === "passed" &&
        [+r.max_miss_ms, +r.max_hit_ms].every((v) => v > 0 && v <= +r.guest_max_ms),
      r.trial,
    );
    return [
      `${letter} · ${short ? "25 ms" : "Default"}`,
      +r.guest_p95_ms,
      +r.max_hit_ms,
      +r.guest_max_ms,
    ];
  });
  compare(
    "wait",
    "nginx · cold cache",
    "A cache hit could still take half a second",
    "20,000 riders · 300 GPS · 80 new guests/s · 500 Mbit/s link · fresh cache per run",
    [
      ["Guest p95 · ms", 5, 2],
      ["Slowest hit · ms", 510, 2],
      ["Slowest guest · ms", 510, 2],
    ],
    [
      ["Cache lock timeout · first pair", values.slice(0, 2)],
      ["Repeat in reverse order", values.slice(2)],
    ],
    "Each run: 1,600 guests, 11,193 hits and seven fills. Each guest made eleven extra requests.",
    "27 DEC 2026",
  );
}

const { values } = parseArgs({ args: Bun.argv.slice(2), options: { check: { type: "boolean" } } });
const rows = await trials("trials.csv");
const single = await trials("single-proxy.csv");
const repeats = await trials("bun-tools.csv");
history();
recovery();
comparisons(rows);
singleProxy(single);
pressure(rows);
edits(rows);
await independent();
budgets();
minutes(rows, single);
cache(rows);
edge(rows);
cacheWait(rows);

// Finish validation and rendering before replacing any figures.
const changed: string[] = [];
for (const [name, content] of rendered) {
  const file = Bun.file(join(charts, `${name}.svg`));
  if ((await file.exists()) && (await file.text()) === content) continue;
  changed.push(`${name}.svg`);
  if (!values.check) await Bun.write(file, content);
}
if (values.check && changed.length)
  throw new Error(`Missing or outdated figures: ${changed.join(", ")}`);
console.log(
  `${rendered.size} charts checked against ${Object.keys(rows).length + Object.keys(single).length} trials and the historical measurements. Verified ${Object.keys(repeats).length} repeat trials separately.`,
);
