import { compare, date, latency, ramp } from "./figure";
// Historical measurements transcribed from docs/capacity.md and docs/benchmarks/iterations.md.
export function history() {
  // capacity.md: Lossless feed experiments / Compression and traffic detail / A smaller full fleet.
  compare(
    "feed",
    "Feed replay",
    "A full fleet once, then only the changes",
    "Mean bytes · gzip level 4 · 60 frames after five minutes of simulated traffic",
    [
      ["300 GPS devices", 14023, 0],
      ["2,000 GPS devices", 79807, 0],
    ],
    [
      [
        "First visit or expired cursor · complete fleet",
        [
          ["Original JSON", 14023, 79807],
          ["Compact columns", 9725, 51159],
        ],
      ],
      [
        "Returning rider · five seconds since the last refresh",
        [
          ["First update format", 5054, 27529],
          ["Movement columns", 3717, 18419],
          ["+ Section changes", 3244, 17585],
        ],
      ],
    ],
    "Bars scale to each fleet’s original JSON. Every version restored the same public data.",
  );

  // capacity.md: Refreshing a visible map. Resource Timing in Chromium.
  compare(
    "phone",
    "Chromium · map refresh",
    "How long did the rider wait for a response?",
    "4× CPU slowdown · 100 ms latency · 250 kB/s down · 200 background reads/s",
    [
      ["Initial GET · ms", 850, 0],
      ["Update · ms", 400, 0],
      ["Update bytes", 70000, 0],
    ],
    [
      [
        "300 vehicles · one initial read and the median of three updates",
        [
          ["Earlier build", 231, 149, 10120],
          ["Incremental", 210, 119, 3011],
          ["Repeat", 211, 119, 3008],
        ],
      ],
      [
        "2,000 vehicles · same server binary, independent movements",
        [
          ["Earlier build", 806, 367, 66155],
          ["Incremental", 599, 179, 18362],
          ["Repeat", 590, 179, 18324],
        ],
      ],
    ],
    "Response times include simulated network delay. Drawing the updated map takes additional time.",
  );

  // capacity.md: Riders and a streaming GPS gateway.
  ramp(
    "riders",
    "Cold starts filled the client queue",
    "300 moving GPS trackers via gRPC · shared HTTPS connections · 20 seconds of polling",
    "Riders",
    "GET/s",
    5,
    "Bun + Caddy",
    [
      [
        "Open rider connections on arrival",
        [
          [10, 0.05, 4.8, 130.1, 2],
          [100, 0.49, 6.1, 137.94, 2],
          [1000, 4.84, 20.25, 143.95, 2],
          [10000, 48.06, 47.15, 167.92, 7],
          [20000, 96.9, 73.65, 181.83, 65],
          [60000, 292.34, 131.74, 211.52, 353],
          [80000, 389.72, 151.69, 220.95, 445],
          [100000, 512, 21],
          [120000, 512, 21],
        ],
      ],
      [
        "Prepare the TLS pool first · still one full initial read per rider",
        [
          [60000, 291.22, 127.79, 210.94, 48],
          [100000, 489.68, 181.49, 230.24, 163],
          [120000, 588.05, 207.68, 245.64, 148],
        ],
      ],
    ],
  );

  // capacity.md: Cost of the first snapshot / Retest with compact full fleets.
  ramp(
    "gps",
    "Ten slots left at 50,000 GPS devices",
    "1,000 riders · 200 GET/s · staggered GPS uploads · direct HTTP with gzip · 20 seconds",
    "GPS",
    "POST/s",
    10,
    "Bun + SQLite",
    [
      [
        "Original full JSON at startup",
        [
          [2000, 29.67, 7.65, 127.3, 5],
          [10000, 137.58, 16.65, 222.48, 32],
          [40000, 520.23, 34.45, 669.11, 393],
          [50000, 512, 21],
        ],
      ],
      [
        "Compact full fleet at startup · same reporting interval",
        [
          [2000, 29.73, 10.05, 134.11, 3],
          [10000, 137.37, 16.9, 214.43, 29],
          [40000, 519.64, 34.9, 630.5, 261],
          [50000, 644.86, 41.6, 929.42, 502],
        ],
      ],
    ],
  );

  // capacity.md: Riders and a streaming GPS gateway. Process RSS converted from KiB.
  compare(
    "resources",
    "Process costs",
    "Where CPU and memory went",
    "Two different one-minute workloads · shared rider connections · moving GPS streams",
    [
      ["Mean CPU · % of one core", 200, 2],
      ["Final RSS · MiB", 400, 1],
    ],
    [
      [
        "120,000 riders + 300 GPS · prepared rider pool · 24,000 GET/s",
        [
          ["Bun + SQLite", 29.23, 88.8],
          ["Caddy", 178.3, 109.2],
          ["Load generator", 48.0, 173.1],
        ],
      ],
      [
        "20,000 riders + 2,000 GPS · cold rider pool · 4,000 GET/s",
        [
          ["Bun + SQLite", 17.67, 103.3],
          ["Caddy", 69.08, 363.1],
          ["Load generator", 28.42, 147.6],
        ],
      ],
    ],
    "RSS can count shared pages twice. Group peaks were 292 and 540 MiB respectively.",
  );

  // capacity.md: Mutual TLS and connection reuse. Separate 10-second windows.
  latency(
    "connections",
    "A ten-second gap between GPS fixes",
    "HTTP/1.1 JSON · one connection per tracker · mutual TLS · no riders",
    "Trackers (rate)",
    [
      ["10 (1/s)", 3.039, 9.713],
      ["100 (10/s)", 3.474, 8.671],
      ["300 (30/s)", 3.047, 8.018],
      ["1,000 (100/s)", 2.5, 5.396],
      ["2,000 (200/s)", 2.215, 3.712],
    ],
    2,
    3,
    "Each pair compares the same Python sender with and without a fresh handshake.",
  );

  // capacity.md: Flow control on a dedicated tracker. Two warm 10-second windows.
  compare(
    "trackers",
    "GPS transport",
    "Streaming traded RAM for fewer bytes",
    "2,000 stationary trackers · one reused TLS connection each · same Go client · no riders",
    [
      ["Fix + reply · B", 350, 0],
      ["Server CPU %", 25, 2],
      ["Client RSS · MiB", 220, 1],
    ],
    [
      [
        "One fix and its reply · mean bytes in both directions, including TLS",
        [
          ["HTTP/2 JSON", 345, 21.2, 138.0],
          ["gRPC stream", 233, 13.2, 205.7],
          ["+ Fixed window", 142, 14.5, 204.5],
          ["Fixed + 4 KiB buffers", 142, 13.75, 173.1],
        ],
      ],
    ],
    "Server CPU includes Bun and Caddy (100% = one core). RSS is the final sender sample.",
  );

  // capacity.md: Bun and Go GPS senders. Slower of two p95s, not their mean.
  latency(
    "reconnect",
    "JSON saved 82 ms on a new connection",
    "100 devices per sender · 40 ms added each way · same Bun server · no rider traffic",
    "Sender",
    [
      ["Go · HTTP/2 JSON", 86.5, 167.6],
      ["Bun · HTTP/2 JSON", 85.9, 167.2],
      ["Go · gRPC stream", 85.6, 249.5],
      ["Go · tuned stream", 85.7, 249.6],
      ["Bun · gRPC stream", 85.9, 249.7],
    ],
    60,
    1,
    "Each value is the slower p95 of two rounds, from preparing a fix to decoding its reply.",
    date,
  );
  // capacity:replay --refresh uses the same database for each pair.
  compare(
    "refresh",
    "Fleet assembly",
    "Read only the changed GPS rows",
    "Median ms per frame · one update per second · 10% of vehicles moved",
    [
      ["Full SQL query", 34, 2],
      ["Live query", 34, 2],
    ],
    [
      [
        "Same ordered fleet, coordinates, traffic and times · 155 comparisons",
        [
          ["300 · full fallback", 0.23, 0.22],
          ["2,000", 1.32, 0.57],
          ["10,000", 6.02, 1.95],
          ["40,000", 26.61, 9.8],
          ["50,000", 33.63, 12.35],
        ],
      ],
    ],
    "Both columns use the same scale. Timing excludes encoding, HTTP and the equality check.",
    date,
  );
  compare(
    "compression",
    "Brotli replay",
    "Spend extra CPU once per popular frame",
    "Mean body bytes · 60 mature frames per fleet · five seconds between polls",
    [
      ["300 GPS devices", 9500, 0],
      ["2,000 GPS devices", 48000, 0],
    ],
    [
      [
        "First visit · compact fleet",
        [
          ["Immediate", 9203, 46968],
          ["Background", 8344, 43084],
        ],
      ],
      [
        "Returning rider · movement and traffic changes",
        [
          ["Immediate", 3191, 17131],
          ["Background", 2908, 15772],
        ],
      ],
    ],
    "Quality 5 is ready first. Quality 11 helps only readers who arrive after the job finishes.",
    date,
  );

  compare(
    "search",
    "Local search",
    "Reuse vehicle names and IDs while typing",
    "2,000 vehicles · median ms for a whole query · 30 pairs in Node 24",
    [
      ["Normalize per key", 3.2, 3],
      ["Reuse search keys", 3.2, 3],
    ],
    [
      [
        "One normalized query per change · includes the first keystroke",
        [
          ["No match · 3 keys", 1.1857, 0.4635],
          ["Vehicle ID · 8 keys", 3.1828, 0.6944],
          ["Name · 7 keys", 2.8065, 0.6537],
        ],
      ],
    ],
    "Measures vehicle ranking only. Stop and route matching, layout and drawing are separate.",
    date,
  );

  compare(
    "typing",
    "Chromium · local search",
    "The first key cost more; later keys cost less",
    "Median ms · 390 × 844 · 4× CPU slowdown · six pairs of the same two queries",
    [
      ["First key", 15, 2],
      ["Later keys", 6, 2],
      ["Second frame", 35, 2],
    ],
    [
      [
        "300 vehicles · 12 first keys and 60 later keys per build",
        [
          ["Before", 12.65, 4.35, 33.6],
          ["Reuse keys", 12.9, 3.9, 33.4],
        ],
      ],
      [
        "2,000 vehicles · 12 first keys and 60 later keys per build",
        [
          ["Before", 13.7, 5.35, 33.4],
          ["Reuse keys", 14.5, 4.6, 33.45],
        ],
      ],
    ],
    "First two columns: synchronous work. Last: time to the second animation callback, all keys.",
    date,
  );
}
