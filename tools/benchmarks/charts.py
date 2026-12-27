"""Redraw the local Aayo trials with Python 3. No network or benchmark runs."""

import argparse
from csv import DictReader
from html import escape
from pathlib import Path

from bandwidth import estimate


OUT = Path(__file__).resolve().parents[2] / "docs" / "benchmarks"
PAPER, INK, MUTED = "#fcfbf6", "#152439", "#465b60"
FOREST, TEAL, AMBER, STOP = "#145942", "#0b777b", "#984c0b", "#a03521"
RAIL, TINT = "#dfe6e1", "#e9f1ea"


class Figure:
    rendered = {}

    def __init__(self, topic, title, subtitle, date="26 DEC 2026"):
        self.title = title
        self.shapes = []
        self.description = [subtitle]
        self.rect(32, 26, 26, 5, FOREST)
        self.text(70, 34, f"AAYO   /   {topic.upper()}", 16, FOREST, bold=True)
        self.text(848, 34, date, 16, MUTED, anchor="end")
        self.text(32, 80, title, 36, bold=True, serif=True)
        self.text(32, 113, subtitle, 19, MUTED)
        self.rect(32, 132, 816, 1, MUTED)

    def rect(self, x, y, width, height, fill):
        self.shapes.append(f'<rect x="{x:g}" y="{y:g}" width="{width:.3f}" '
                           f'height="{height}" fill="{fill}"/>')

    def text(self, x, y, label, size=19, color=INK, *, bold=False, anchor="", serif=False):
        font = ' font-family="Georgia, Liberation Serif, serif"' if serif else ""
        weight = ' font-weight="bold"' if bold else ""
        align = f' text-anchor="{anchor}"' if anchor else ""
        self.shapes.append(f'<text x="{x:g}" y="{y:g}" fill="{color}" font-size="{size}"'
                           f'{font}{weight}{align}>{escape(str(label))}</text>')

    def bar(self, x, y, width, value, maximum, color, *, track=False):
        if not 0 <= value <= maximum:
            raise ValueError(f"{value} outside 0–{maximum}")
        if track:
            self.rect(x, y - 12, width, 12, RAIL)
        self.rect(x, y - 12, width * value / maximum, 12, color)

    def section(self, y, caption):
        self.rect(22, y - 23, 836, 34, TINT)
        self.text(32, y, caption, 18, FOREST, bold=True)
        self.description.append(caption)

    def save(self, name, y, note):
        self.rect(32, y, 816, 1, RAIL)
        self.text(32, y + 30, note, 18, MUTED)
        self.description.append(note)
        height = y + 54
        lines = [
            '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="title desc"'
            f' width="880" height="{height}" viewBox="0 0 880 {height}">',
            f'<title id="title">{escape(self.title)}</title>',
            f'<desc id="desc">{escape(". ".join(self.description))}</desc>',
            f'<rect width="880" height="{height}" fill="{PAPER}"/>',
            '<g font-family="Arial, Liberation Sans, sans-serif" style="font-variant-numeric:tabular-nums">',
            *self.shapes, "</g>", "</svg>", "",
        ]
        if name in self.rendered:
            raise ValueError(f"Duplicate figure: {name}")
        self.rendered[name] = "\n".join(lines).encode()


def compare(name, topic, title, subtitle, columns, groups, note, date="26 DEC 2026"):
    """Two or three zero-based bar columns: (label, scale maximum, number format)."""
    fig = Figure(topic, title, subtitle, date)
    width = 600 / len(columns)
    for i, (heading, _, _) in enumerate(columns):
        fig.text(248 + i * width, 164, heading, 18, MUTED, bold=True)
    y = 201
    for caption, rows in groups:
        fig.section(y, caption)
        for label, *values in rows:
            y += 40
            fig.text(32, y, label)
            if len(values) != len(columns):
                raise ValueError(label)
            for i, (heading, maximum, fmt) in enumerate(columns):
                x = 248 + i * width
                fig.bar(x, y, width - 96, values[i], maximum, (FOREST, TEAL, AMBER)[i])
                value = format(values[i], fmt)
                fig.text(x + width - 16, y, value, bold=True, anchor="end")
                fig.description.append(f"{label}, {heading}: {value}")
        y += 50
    fig.save(name, y - 22, note)


def ramp(name, title, subtitle, population, method, interval, server, groups, date="26 DEC 2026"):
    """Population, rider body Mbit/s, server CPU %, group peak MiB, peak startup jobs.

    A stopped row gives only population, startup jobs and missed slots.
    """
    fig = Figure(f"{population} · load test", title, subtitle, date)
    headings = (population, method, "Bodies · Mbit/s", "CPU %", "Peak MiB", "Startup peak / 512")
    for x, heading in zip((109, 214, 417, 512, 622, 848), headings):
        fig.text(x, 164, heading, 17, MUTED, bold=True, anchor="end")
    y = 201
    for caption, rows in groups:
        fig.section(y, caption)
        for row in rows:
            y += 34
            count = row[0]
            fig.text(109, y, f"{count:,}", bold=True, anchor="end")
            if len(row) == 3:
                _, jobs, misses = row
                status = f"Stopped during warmup · {misses} missed slots"
                fig.text(155, y, status, 18, STOP, bold=True)
                fig.description.append(f"{count:,} {population}: {status}, {jobs} startup jobs")
            else:
                _, mbps, cpu, peak, jobs = row
                if count % interval:
                    raise ValueError("Expected a whole number of requests per second")
                values = (f"{count // interval:,}", f"{mbps:.2f}", f"{cpu:.2f}", f"{peak:.2f}")
                for x, value in zip((214, 417, 512, 622), values):
                    fig.text(x, y, value, 18, anchor="end")
                fig.bar(240, y, 104, mbps, 700, TEAL)
                fig.description.append(f"{count:,} {population}: {values[0]} {method}, "
                                       f"{mbps:.2f} Mbit/s, {cpu:.2f}% CPU, {peak:.2f} MiB peak, "
                                       f"{jobs} of 512 jobs at startup")
            color = STOP if jobs == 512 else AMBER if jobs >= 500 else FOREST
            fig.bar(650, y, 145, jobs, 512, color, track=True)
            fig.text(848, y, jobs, 18, color, bold=True, anchor="end")
        y += 46
    fig.save(name, y - 22, f"CPU: {server} (100% = one core). Peak memory includes the load generator.")


def latency(name, title, subtitle, label, rows, step, fmt, note, date="26 DEC 2026"):
    """Join two upload p95s for each client on the same millisecond axis."""
    fig = Figure("GPS · upload p95", title, subtitle, date)
    fig.text(32, 169, label, 18, MUTED, bold=True)
    fig.text(302, 169, "Reused", 18, FOREST, bold=True, anchor="end")
    fig.text(848, 169, "Reopened", 18, AMBER, bold=True, anchor="end")
    for i in range(6):
        x = 340 + i * 72
        fig.text(x, 169, f"{i * step}" + (" ms" if i == 5 else ""), 16, MUTED, anchor="middle")
        fig.rect(x, 184, 1, len(rows) * 46, RAIL)
    for i, (client, reused, reopened) in enumerate(rows):
        y = 213 + i * 46
        a, b = (340 + value / step * 72 for value in (reused, reopened))
        fig.text(32, y, client)
        fig.text(302, y, format(reused, fmt), color=FOREST, bold=True, anchor="end")
        fig.text(848, y, format(reopened, fmt), color=AMBER, bold=True, anchor="end")
        fig.rect(min(a, b), y - 8, abs(a - b), 3, MUTED)
        fig.shapes.append(f'<circle cx="{a:.3f}" cy="{y-6}" r="7" fill="{FOREST}"/>')
        fig.rect(b - 7, y - 13, 14, 14, AMBER)
        fig.description.append(f"{client}: reused p95 {reused} ms, reopened p95 {reopened} ms")
    fig.save(name, 198 + len(rows) * 46, note)


def recovery():
    fig = Figure("Fleet edit", "A fleet edit filled the 500 Mbit/s link",
                 "300 GPS devices · 2% new guests · first five seconds of outbound HTTPS traffic")
    fig.text(32, 168, "Riders", 17, MUTED, bold=True)
    fig.text(132, 168, "Static assets", 17, MUTED, bold=True)
    fig.text(284, 168, "0", 17, MUTED)
    fig.text(606, 168, "350 budget", 17, AMBER, bold=True, anchor="middle")
    fig.text(744, 168, "500", 17, MUTED, anchor="end")
    fig.text(848, 168, "Mbit/s", 17, MUTED, bold=True, anchor="end")
    fig.rect(606, 181, 138, 280, "#f9ecd6")
    fig.rect(606, 181, 2, 280, AMBER)
    # capacity.md: Limiting outbound traffic / Serving immutable assets elsewhere.
    # The incomplete cycle has no five-second rate.
    for i, (riders, origin, cached) in enumerate([(10000, 314.12, 168.88),
                                                  (15000, 471.85, 254.44),
                                                  (20000, None, 339.34)]):
        y = 214 + 100 * i
        fig.text(32, y + 18, f"{riders:,}", bold=True)
        for label, rate, color in (("All at origin", origin, INK), ("90% cached", cached, FOREST)):
            fig.text(132, y, label, 18, color)
            if rate is None:
                result = "Stopped at 2.35 s · 21 missed slots"
                fig.text(284, y, result, 18, STOP, bold=True)
            else:
                fig.rect(284, y - 15, rate / 500 * 460, 17, color)
                result = f"{rate:.2f} Mbit/s"
                fig.text(848, y, f"{rate:.2f}", color=color, bold=True, anchor="end")
            fig.description.append(f"{riders:,} riders, {label}: {result}")
            y += 36
    fig.save("recovery", 475, "The cache model moves 90% of immutable bytes off the origin. Live data stays on it.")


def trials(filename="trials.csv"):
    """Read the small, reviewed table. Check counts before plotting any successes."""
    rows = {}
    with (OUT / filename).open(encoding="utf8", newline="") as source:
        for row in DictReader(source):
            name = row["trial"]
            if name in rows:
                raise ValueError(f"Duplicate trial: {name}")
            seconds = 60 if row["profile"].endswith("minute") else 20
            if filename == "single-proxy.csv":
                profile, driver = row["profile"], row["driver"]
                if (row["server"] not in ("631371c", "offers")
                        or row["proxy"] not in ("nginx", "nginx-only")
                        or profile not in ("https-mtls", "https-grpc-preconnect", "https-grpc-preconnect-minute",
                                           "https-grpc-preconnect-shared", "https-grpc-preconnect-shared-minute")
                        or driver not in ("original", "reuse", "deadline")
                        or ("-shared" in profile and driver != "deadline")
                        or row["http_limit"] != "64" or row["link_Mbps"]
                        or int(row["new_connections"]) < (1 if profile == "https-mtls" else 64)
                        or int(row["proxy_RSS_KiB"]) <= 0):
                    raise ValueError(f"Unexpected one-proxy trial: {name}")
            if row["result"] == "passed":
                readers, gps = int(row["riders"]), int(row["gps"])
                reads = readers * seconds // 5
                checks = [
                    int(row["initial_reads"]) == readers,
                    int(row["reads"]) == reads,
                    int(row["reports"]) == gps * seconds // 10,
                    row["gps"] == row["matched"],
                    all(int(row[k]) == 0 for k in ("failed", "missed", "late", "throttles")),
                    max(int(row[k]) for k in ("pending", "warmup_pending")) <= 512,
                    max(float(row[k]) for k in ("total_pct", "warmup_pct")) <= 325,
                    float(row["peak_MiB"]) <= 3000,
                    int(row["http_limit"]) in (64, 96),
                    not row["new_connections"] or (row["proxy"] in ("nginx", "nginx-only")
                                                   and int(row["new_connections"]) > 0),
                    float(row["elapsed_ms"]) >= seconds * 1000 - 1,
                    float(row["get_p95_ms"]) <= 60 and float(row["gps_p95_ms"]) <= 100,
                    0 <= float(row["dispatch_p95_ms"]) <= 15,
                    float(row["dispatch_p95_ms"]) <= float(row["dispatch_max_ms"]) <= 100,
                ]
                for side in ("get", "gps"):
                    p50, p95, p99, peak = (float(row[f"{side}_{p}_ms"]) for p in ("p50", "p95", "p99", "max"))
                    checks.append(0 <= p50 <= p95 <= p99 <= peak)
                if filename == "single-proxy.csv":
                    checks.append(0 <= int(row["oldest_ms"]) < 18000)
                if row["link_Mbps"]:
                    # Guest positions rotate across the four cycles.
                    guests = [sum((i + cycle * (readers + 1)) % 50 == 0
                                  for i in range(readers)) for cycle in range(seconds // 5)]
                    patches = readers - guests[0] if "rename" in row["profile"] else 0
                    count = sum(guests)
                    offloaded = count - (count + 9) // 10 if row["profile"].endswith("offload") else 0
                    checks.extend([
                        int(row["guests"]) == count,
                        0 <= float(row["guest_p95_ms"]) <= float(row["guest_max_ms"]),
                        int(row["guest_requests"]) == count * 11 - offloaded * 7,
                        int(row["immutable_bytes"]) > 0,
                        int(row["name_patches"]) == patches,
                        int(row["deltas"]) == reads - readers + patches - sum(guests[1:]),
                        max(float(row[k]) for k in ("first_Mbps", "timed_Mbps"))
                        <= 1.01 * int(row["link_Mbps"]),
                    ])
                    if "edge" in row["profile"]:
                        bypass = row["profile"].endswith("bypass")
                        checks.extend([
                            int(row["cache_hits"]) == (0 if bypass else 7 * (count - 1)),
                            int(row["cache_misses"]) == (0 if bypass else 7),
                            int(row["bypasses"]) == (count * 7 if bypass else 0),
                            int(row["hit_bytes"]) * count == (0 if bypass else int(row["immutable_bytes"]) * (count - 1)),
                        ])
                else:
                    checks.append(int(row["deltas"]) == reads)
                if not all(checks):
                    raise ValueError(f"Inconsistent pass: {name}")
            elif row["result"] != "missed" or int(row["missed"]) <= 0:
                raise ValueError(f"Unknown outcome: {name}")
            elif filename == "single-proxy.csv" and (
                    int(row["reads"]) + int(row["missed"]) > int(row["riders"]) * seconds // 5
                    or int(row["reports"]) > int(row["gps"]) * seconds // 10
                    or int(row["pending"]) != 512):
                raise ValueError(f"Inconsistent stopped trial: {name}")
            rows[name] = row
    return rows


def recent(rows):
    def pair(a, b):
        left, right = rows[a], rows[b]
        for key in ("riders", "gps", "profile", "result"):
            if left[key] != right[key]:
                raise ValueError(f"Unmatched pair: {a} / {b}")
        return left, right

    def proxy(a, b):
        return [(label, float(r["proxy_pct"]), float(r["total_pct"]), float(r["get_p95_ms"]))
                for label, r in zip(("Caddy", "nginx + GPS Caddy"), pair(a, b))]

    date = "27 DEC 2026"
    compare("proxy", "Rider HTTPS", "The proxy used the most CPU",
            "300 moving GPS streams · same Bun server · same 96-request pool · 20 seconds",
            [("Proxy CPU %", 180, ".2f"), ("Group CPU %", 260, ".2f"), ("GET p95 · ms", 1.3, ".2f")], [
                ("60,000 riders · 12,000 GET/s", proxy("control60k", "edge60000")),
                ("120,000 riders · 24,000 GET/s", proxy("control120k", "edge120000")),
            ], "100% = one core. Group includes Bun, SQLite, both proxy roles and the generator.", date)

    def tls(size):
        a, b = pair(f"caddy{size}", f"web{size}")
        _, c = pair(f"web{size}", f"native{size}")
        return [(label, float(r["total_pct"]), float(r["get_p95_ms"]), float(r["gps_p95_ms"]))
                for label, r in zip(("Caddy", "nginx", "Direct Bun TLS"), (a, b, c))]

    compare("tls", "HTTPS · three paths", "How much does the TLS endpoint cost?",
            "Rider HTTPS changes · 300 GPS streams keep Caddy mTLS · 20 seconds after warmup",
            [("Group CPU %", 260, ".2f"), ("GET p95 · ms", 2, ".2f"), ("GPS p95 · ms", 2, ".2f")], [
                ("60,000 riders · 12,000 GET/s", tls(60000)),
                ("120,000 riders · 24,000 GET/s", tls(120000)),
            ], "The group includes the generator. The direct control has no rider access log or proxy.", date)

    # capacity:replay --refresh uses the same database for each pair.
    compare("refresh", "Fleet assembly", "Read only the changed GPS rows",
            "Median ms per frame · one update per second · 10% of vehicles moved",
            [("Full SQL query", 34, ".2f"), ("Live query", 34, ".2f")], [
                ("Same ordered fleet, coordinates, traffic and times · 155 comparisons", [
                    ("300 · full fallback", 0.23, 0.22),
                    ("2,000", 1.32, 0.57),
                    ("10,000", 6.02, 1.95),
                    ("40,000", 26.61, 9.80),
                    ("50,000", 33.63, 12.35)]),
            ], "Both columns use the same scale. Timing excludes encoding, HTTP and the equality check.", date)

    def dense(n):
        return [(label, float(r["get_p95_ms"]), float(r["gps_p95_ms"]), float(r["gps_p99_ms"]))
                for label, r in zip(("Full query", "Changed rows"), pair(f"oldrows{n}", f"fresh{n}"))]

    compare("ingest", "GPS + map", "Shorter stalls at 5,000 reports/s",
            "1,000 riders · 200 GET/s · direct HTTP with gzip · staggered GPS reports · 20 seconds",
            [("GET p95 · ms", 45, ".2f"), ("GPS p95 · ms", 45, ".2f"), ("GPS p99 · ms", 80, ".2f")], [
                ("10,000 GPS · 1,000 POST/s", dense(10000)),
                ("40,000 GPS · 4,000 POST/s", dense(40000)),
                ("50,000 GPS · 5,000 POST/s", dense(50000)),
            ], "All six completed. The small 10,000-device p95 increased while the longer tail fell.", date)

    compare("compression", "Brotli replay", "Spend extra CPU once per popular frame",
            "Mean body bytes · 60 mature frames per fleet · five seconds between polls",
            [("300 GPS devices", 9500, ","), ("2,000 GPS devices", 48000, ",")], [
                ("First visit · compact fleet", [
                    ("Immediate", 9203, 46968), ("Background", 8344, 43084)]),
                ("Returning rider · movement and traffic changes", [
                    ("Immediate", 3191, 17131), ("Background", 2908, 15772)]),
            ], "Quality 5 is ready first. Quality 11 helps only readers who arrive after the job finishes.", date)

    compare("search", "Local search", "Reuse vehicle names and IDs while typing",
            "2,000 vehicles · median ms for a whole query · 30 pairs in Node 24",
            [("Normalize per key", 3.2, ".3f"), ("Reuse search keys", 3.2, ".3f")], [
                ("One normalized query per change · includes the first keystroke", [
                    ("No match · 3 keys", 1.1857, 0.4635),
                    ("Vehicle ID · 8 keys", 3.1828, 0.6944),
                    ("Name · 7 keys", 2.8065, 0.6537)]),
            ], "Measures vehicle ranking only. Stop and route matching, layout and drawing are separate.", date)

    compare("typing", "Chromium · local search", "The first key cost more; later keys cost less",
            "Median ms · 390 × 844 · 4× CPU slowdown · six pairs of the same two queries",
            [("First key", 15, ".2f"), ("Later keys", 6, ".2f"), ("Second frame", 35, ".2f")], [
                ("300 vehicles · 12 first keys and 60 later keys per build", [
                    ("Before", 12.65, 4.35, 33.60), ("Reuse keys", 12.90, 3.90, 33.40)]),
                ("2,000 vehicles · 12 first keys and 60 later keys per build", [
                    ("Before", 13.70, 5.35, 33.40), ("Reuse keys", 14.50, 4.60, 33.45)]),
            ], "First two columns: synchronous work. Last: time to the second animation callback, all keys.", date)

    fig = Figure("Limit · 300 GPS", "Good p95, but the queue still filled",
                 "Prepared rider connections · 512 pending jobs maximum · 20 s scheduled", date)
    cols = (110, 216, 310, 428, 544, 736, 848)
    for x, text in zip(cols, ("Riders", "GET/s¹", "CPU %", "Peak MiB", "p95 ms", "Timed peak", "Missed")):
        fig.text(x, 166, text, 17, MUTED, bold=True, anchor="end")
    y = 202
    for caption, names in [
        ("nginx · original server and driver · first ramp",
         ["edge120000", "edge140000", "edge160000", "edge180000", "edge200000"]),
        ("nginx · preallocated timings · original server · first attempt and repeat",
         ["alloc120000", "allocB120000"]),
        ("nginx · background compression · 96 active HTTP requests allowed",
         ["packed60000", "packed120000", "packed160000", "packed180000"]),
        ("Direct Bun TLS · background compression · 96 active HTTP requests allowed",
         ["native60000", "native120000", "native160000", "native180000", "native200000"]),
        ("nginx · background compression · 64 active HTTP requests allowed",
         ["pool64r60000", "pool64r120000", "fixedSmall160000", "fixedSmall180000", "fixedSmall200000"]),
    ]:
        fig.section(y, caption)
        for name in names:
            r = rows[name]
            riders = int(r["riders"])
            peak = int(r["pending"])
            color = FOREST if r["result"] == "passed" else STOP
            y += 34
            values = (f"{riders:,}", f"{riders // 5:,}", r["total_pct"], r["peak_MiB"],
                      r["get_p95_ms"], peak, r["missed"])
            for i, (x, value) in enumerate(zip(cols, values)):
                fig.text(x, y, value, 18, color if i >= 5 else INK, anchor="end", bold=i in (0, 6))
            fig.bar(568, y, 115, peak, 512, color, track=True)
            fig.description.append(f"{riders:,} riders: {peak} pending jobs, "
                                   f"{r['missed']} missed, {r['failed']} failed")
        y += 48
    fig.text(32, y, "¹ Offered GET/s. CPU and RAM cover the whole group. p95 covers completed GETs.", 18, MUTED)
    fig.save("pressure", y + 20, "Zero HTTP failures throughout. A missed slot fails a trial even if the server never saw it.")

    def joint(n):
        r = rows[f"both{n}"]
        if r["riders"] != r["gps"] or n != int(r["gps"]):
            raise ValueError("Expected equal populations")
        return (f"{n:,} / {n:,}", float(r["get_p95_ms"]), float(r["gps_p95_ms"]), float(r["peak_MiB"]))

    compare("joint", "Small fleets", "Add riders and trackers together",
            "Riders / GPS · nginx and gRPC · 20 s after warmup · zero misses, errors or throttles",
            [("GET p95 · ms", 5, ".2f"), ("GPS p95 · ms", 5, ".2f"), ("Peak MiB", 210, ".2f")], [
                ("Five-second polls and ten-second reports · 2 / 1 to 200 / 100 requests per second",
                 [joint(n) for n in (10, 100, 1000)]),
            ], "More readers can share a cached frame. Each GPS report still needs its own receipt.", date)

    def streams(n):
        r = rows["both1000" if n == 1000 else f"stress{n}"]
        if r["riders"] != "1000" or int(r["gps"]) != n or r["result"] != "passed":
            raise ValueError("Expected 1,000 readers with active GPS streams")
        return (f"{n:,} · {n // 10:,}/s", float(r["total_pct"]), float(r["peak_MiB"]),
                float(r["gps_p99_ms"]))

    compare("streams", "GPS gateway", "Memory rose as more streams stayed open",
            "1,000 riders · 200 GET/s · nginx · one stream per moving device through a shared gateway",
            [("Group CPU %", 60, ".1f"), ("Peak MiB", 1200, ",.0f"), ("GPS p99 · ms", 9, ".2f")], [
                ("Devices · receipts per second · 20 s after warmup · no missed slots or throttles",
                 [streams(n) for n in (1000, 2000, 5000, 10000)]),
            ], "The memory peak includes both clients. Separate TLS connections have a different cost.", date)


def single_proxy(rows):
    """Pair each single-nginx trial with its matching Caddy hardware control."""
    def pair(split, single, order=""):
        a, b = rows[split], rows[single]
        if (a["proxy"] != "nginx" or b["proxy"] != "nginx-only"
                or a["result"] != "passed" or a["server"] != "631371c"
                or any(a[key] != b[key] for key in ("server", "driver", "result", "riders", "gps",
                                                     "profile", "http_limit"))):
            raise ValueError(f"Unmatched proxy trials: {split}, {single}")
        seconds = 60 if a["profile"].endswith("minute") else 20
        caption = (f'{int(a["riders"]):,} rider schedules · {int(a["gps"]):,} GPS streams · '
                   f'{seconds} s timed{order}')
        return caption, [(label, float(row["total_pct"]), float(row["peak_MiB"]),
                          float(row["gps_p95_ms"]))
                         for label, row in zip(("nginx + Caddy", "nginx only"), (a, b))]

    compare("single-proxy", "Managed GPS", "One nginx service for both sites",
            "Bun · up to 64 active GETs · client certificates and device tokens for GPS",
            [("Group CPU %", 140, ".1f"), ("Peak MiB", 1600, ",.0f"), ("GPS p95 · ms", 2, ".2f")], [
                pair("controlAbaselinenginx", "controlAbaselinenginx-only"),
                pair("citySplit", "citySingle"),
                pair("gatewaySplit", "gatewaySingle", " · nginx first"),
                pair("tailASplit", "tailASingle", " · Caddy first"),
            ], "CPU and RAM include the generator. Each pair changes the GPS proxy.",
            "27 DEC 2026")


def independent():
    values = {"caddy": {}, "nginx": {}}
    with (OUT / "connections.csv").open(encoding="utf8", newline="") as source:
        for r in DictReader(source):
            riders, gps, ramp = (int(r[k]) for k in ("riders", "gps", "ramp_s"))
            expected = sum((riders * t + ramp - 1) // ramp for t in range(5, ramp, 5))
            if (ramp not in (5, 15) or int(r["early"]) != expected or int(r["throttles"])
                    or int(r["first"]) != riders or int(r["updates"]) != riders * 3
                    or r["gps_proxy"] not in values
                    or not 0 < float(r["get_p95_ms"]) <= min(60, float(r["get_max_ms"]))
                    or not 0 < float(r["gps_p95_ms"]) <= 100
                    or not 0 < float(r["up_bytes"]) or not 0 < float(r["down_bytes"])
                    or int(r["reports"]) != gps * (1 + (ramp + 15) // 10)):
                raise ValueError("Invalid independent connection totals")
            group = values[r["gps_proxy"]]
            run = int(r["run"])
            key = (riders, gps, ramp, run)
            if key in group:
                raise ValueError("Duplicate socket trial")
            label = f"{riders:,} / {gps:,}" + (" · repeat" if run == 2 else "")
            group[key] = (label, float(r["get_p95_ms"]), float(r["max_group_pct"]), float(r["peak_MiB"]))
    cases = [(1000, 300, 5, 1), (10000, 300, 15, 1), (10000, 300, 15, 2), (6000, 2000, 15, 1)]
    if any(set(group) != set(cases) for group in values.values()):
        raise ValueError("Expected matching independent connection tests per proxy")
    compare("sockets", "Individual connections", "One TLS connection per rider and tracker",
            "Riders / GPS · HTTP/2 via nginx · three update cycles · stationary fixes",
            [("GET p95 · ms", 2.5, ".3f"), ("Group CPU %", 115, ".1f"), ("Peak MiB", 1600, ",.0f")], [
                ("Caddy for GPS · highest 10-second group CPU with riders", [values["caddy"][k] for k in cases]),
                ("nginx for GPS · highest 10-second group CPU with riders", [values["nginx"][k] for k in cases]),
            ], "Peak includes both clients. Riders arrived over 5 seconds for 1,000 and 15 seconds otherwise.",
            "27 DEC 2026")


def budgets():
    def model(riders, gps, link, hits=0):
        r = estimate(riders, gps, link, hits)
        return (f"{riders:,} / {gps:,}", r["warm_Mbps"], r["full_Mbps"], r["spare_within_budget_Mbps"])

    compare("budget", "Model · origin egress", "Leave enough room for a full refresh",
            "Riders / GPS · mature Brotli · HTTP/2 · 2% new guests · Mbit/s · 30% of link reserved",
            [("Warm", 700, ".1f"), ("Full refresh", 700, ".1f"), ("Spare in budget", 125, ".1f")], [
                ("500 Mbit/s · 350 budget · all files from origin",
                 [model(10000, 300, 500), model(3000, 2000, 500)]),
                ("500 Mbit/s · 350 budget · 90% of immutable bytes served elsewhere",
                 [model(18000, 300, 500, 90), model(4000, 2000, 500, 90)]),
                ("1 Gbit/s · 700 budget · all files from origin",
                 [model(20000, 300, 1000), model(6000, 2000, 1000)]),
            ], "Warm and full share a scale. Spare = budget minus full. Offline downloads are extra.",
            "27 DEC 2026")


def cache(rows):
    fig = Figure("500 Mbit/s · measured", "Which change saves more bandwidth?",
                 "15,000 riders · 300 moving GPS · 60 new guests/s · encrypted traffic plus 6%",
                 "27 DEC 2026")
    fig.text(32, 166, "First five seconds after a rename", 18, MUTED, bold=True)
    fig.text(714, 166, "350 budget", 17, STOP, anchor="end", bold=True)
    fig.text(848, 166, "Mbit/s", 18, MUTED, anchor="end", bold=True)
    y = 204
    for caption, suffix in [("Every page request reaches the origin", "h"),
                            ("90% of immutable assets served elsewhere", "i")]:
        fig.section(y, caption)
        for key, label in [("ng", "Full fleet"), ("patch", "Name update")]:
            r = rows[key + suffix]
            if (r["result"] != "passed" or r["riders"] != "15000" or r["gps"] != "300"
                    or r["link_Mbps"] != "500" or r["proxy"] != "nginx"):
                raise ValueError("Unexpected cache experiment")
            y += 43
            rate = float(r["first_Mbps"])
            fig.text(32, y, label)
            fig.bar(212, y, 520, rate, 500, INK if key == "ng" else FOREST, track=True)
            fig.rect(212 + 520 * .7 - 1, y - 19, 2, 26, STOP)
            fig.text(848, y, f"{rate:.2f}", anchor="end", bold=True)
            fig.description.append(f"{label}: {rate:.2f} Mbit/s")
        y += 50
    fig.save("cache", y - 20, "Red mark = 70% of the link. Offload is simulated. Every rider still receives live data.")


def edge(rows):
    fig = Figure("Local asset cache", "An empty cache and a full guest download",
                 "One nginx cache · 500 Mbit/s origin link · 300 GPS · same seven public files per guest",
                 "27 DEC 2026")
    fig.text(32, 164, "Guest files", 17, MUTED, bold=True)
    for x, label in [(402, "First 5 s · Mbit/s"), (522, "All · Mbit/s"), (624, "Hits"),
                     (747, "Guest p95"), (848, "Missed")]:
        fig.text(x, 164, label, 17, MUTED, bold=True, anchor="end")
    y = 202
    for n in (1000, 15000, 20000):
        fig.section(y, f"{n:,} riders · {n // 5:,} reads/s · {n // 250} new guests/s")
        for profile, label in [("https-edge-bypass", "Bypass"), ("https-edge", "Cached"),
                               ("https-rename-edge", "Cached + rename")]:
            r, = [r for name, r in rows.items() if name.startswith("real")
                  and r["profile"] == profile and int(r["riders"]) == n]
            if r["link_Mbps"] != "500" or r["gps"] != "300" or r["proxy"] != "nginx":
                raise ValueError("Unmatched cache trial")
            y += 42
            hit = int(r["hit_bytes"]) / int(r["immutable_bytes"])
            color = (INK if label == "Bypass" else FOREST) if r["result"] == "passed" else STOP
            fig.text(32, y, label, 18, color)
            if r["first_Mbps"]:
                fig.bar(197, y, 130, float(r["first_Mbps"]), 500, color, track=True)
                fig.text(402, y, r["first_Mbps"], 18, color, anchor="end", bold=True)
                first = f"first five seconds {r['first_Mbps']} Mbit/s"
            else:
                first = f"Stopped at {float(r['elapsed_ms']) / 1000:.2f} s"
                fig.text(402, y, first, 18, STOP, anchor="end", bold=True)
            for x, value in [(522, r["timed_Mbps"]), (624, f"{hit:.2%}"),
                             (747, r["guest_p95_ms"]), (848, r["missed"])]:
                fig.text(x, y, value, 18, color, anchor="end")
            fig.description.append(f"{label}: {first}, overall {r['timed_Mbps']} Mbit/s, "
                                   f"{hit:.2%} of immutable bytes cached, guest p95 "
                                   f"{r['guest_p95_ms']} ms, {r['missed']} missed slots")
        y += 50
    fig.text(32, y, "Hits = share of immutable bytes served from cache. Guest p95 = 11 extra requests in ms.", 18, MUTED)
    fig.save("edge", y + 20, "All = origin rate over elapsed time. Each trial starts cold. Only the last mode sends name updates.")


def cache_wait(rows):
    values = []
    for letter, short in zip("ABCD", (False, True, True, False)):
        r = rows[f"wait{letter}20000"]
        if (r["profile"] != ("https-edge-25ms" if short else "https-edge")
                or r["riders"] != "20000" or r["gps"] != "300" or r["proxy"] != "nginx"
                or r["link_Mbps"] != "500" or r["result"] != "passed"
                or not 0 < float(r["max_miss_ms"]) <= float(r["guest_max_ms"])
                or not 0 < float(r["max_hit_ms"]) <= float(r["guest_max_ms"])):
            raise ValueError("Unmatched cache wait comparison")
        label = f"{letter} · " + ("25 ms" if short else "Default")
        values.append((label, float(r["guest_p95_ms"]), float(r["max_hit_ms"]), float(r["guest_max_ms"])))
    compare("wait", "nginx · cold cache", "A cache hit could still take half a second",
            "20,000 riders · 300 GPS · 80 new guests/s · 500 Mbit/s link · fresh cache per run",
            [("Guest p95 · ms", 5, ".2f"), ("Slowest hit · ms", 510, ".2f"), ("Slowest guest · ms", 510, ".2f")],
            [("Cache lock timeout · first pair", values[:2]), ("Repeat in reverse order", values[2:])],
            "Each run: 1,600 guests, 11,193 hits and seven fills. Each guest made eleven extra requests.",
            "27 DEC 2026")


def minutes(rows, single):
    fig = Figure("Repeat trials · 300 GPS", "Did all twelve updates reach each rider?",
                 "60 s scheduled · verified HTTPS and streaming GPS · 512 pending jobs maximum",
                 "27 DEC 2026")
    for x, label in [(130, "Riders"), (251, "CPU %"), (377, "Peak MiB"), (648, "Reads / offered"),
                     (751, "Jobs"), (848, "Missed")]:
        fig.text(x, 164, label, 17, MUTED, bold=True, anchor="end")
    y = 202
    groups = [
        ("nginx + Caddy · 96 active requests allowed", "nginx", "96", None),
        ("Direct Bun TLS · 96 active requests allowed", "direct", "96", None),
        ("nginx + Caddy · 64 active requests allowed", "nginx", "64", None),
        ("nginx only · original generator · 180,000 used the discarded server change", "nginx-only", "64", "original"),
        ("nginx only · 64 active requests · shared request headers and timers", "nginx-only", "64", "deadline"),
        ("nginx + Caddy · 64 active requests · shared headers and timers", "nginx", "64", "deadline"),
    ]
    candidates = [r for r in (*rows.values(), *single.values())
                  if r["profile"].endswith("-minute") and r["gps"] == "300"]
    for caption, proxy, limit, driver in groups:
        selected = [r for r in candidates if r["proxy"] == proxy and r["http_limit"] == limit
                    and r.get("driver") == driver]
        if not selected:
            continue
        fig.section(y, caption)
        for r in sorted(selected, key=lambda r: (int(r["riders"]), -int(r["reads"]))):
            n, reads = int(r["riders"]), int(r["reads"])
            fraction = reads / (12 * n)
            ok = r["result"] == "passed"
            y += 40
            color = FOREST if ok else STOP
            fig.text(130, y, f"{n:,}", bold=True, anchor="end")
            fig.text(251, y, r["total_pct"] if ok else "—", anchor="end")
            fig.text(377, y, r["peak_MiB"], anchor="end")
            fig.bar(403, y, 129, fraction, 1, color, track=True)
            fig.text(648, y, f"{reads:,}", 19, color, anchor="end", bold=True)
            fig.text(751, y, r["pending"], anchor="end")
            fig.text(848, y, r["missed"], 19, color, bold=True, anchor="end")
            fig.description.append(f"{n:,} riders: {reads:,} of {n * 12:,} reads; {r['missed']} missed slots")
        y += 50
    fig.text(32, y, "Bar = completed fraction. Jobs = peak outstanding during timing. CPU shown for passes.", 18, MUTED)
    fig.save("minutes", y + 21, "Red means the trial missed work. More than 20 misses or failures stop the trial early.")


def reuse(rows):
    def by_limit(riders):
        values = []
        for prefix, limit in [("socket", 96), ("pool64r", 64)]:
            r = rows[f"{prefix}{riders}"]
            if (r["result"] != "passed" or int(r["http_limit"]) != limit or r["gps"] != "300"
                    or int(r["riders"]) != riders or r["proxy"] != "nginx"
                    or r["profile"] != "https-grpc-preconnect"):
                raise ValueError("Unexpected HTTP connection trial")
            values.append((f"Limit {limit}", int(r["new_connections"]), float(r["get_max_ms"]),
                           int(r["pending"])))
        return values

    compare("reuse", "Load generator", "Fewer connections at the same polling rate",
            "nginx · 300 moving GPS devices · 96 health requests · 5 s of initial fleets · 20 s of updates",
            [("Connections", 2200, ","), ("Slowest GET · ms", 40, ".2f"), ("Peak jobs", 512, ",")],
            [(f"{n:,} readers · {n // 5:,} GET/s", by_limit(n)) for n in (60000, 120000, 160000)],
            "Connections include startup. GETs and jobs cover the timed phase. All six trials passed.",
            "27 DEC 2026")


def edits(rows):
    fig = Figure("Bandwidth · operator edit", "A rename can travel with the next fix",
                 "First 5 seconds at the origin · 2% new guests · encrypted bytes plus 6% · nginx",
                 "27 DEC 2026")
    for x, label in [(147, "Riders"), (236, "GPS"), (411, "Full fleet"), (595, "Name update"),
                     (731, "Saved"), (848, "Patches")]:
        fig.text(x, 164, label, 17, MUTED, bold=True, anchor="end")
    y = 202
    for caption, ids in [("500 Mbit/s · all guest requests at origin", "bc"),
                         ("500 Mbit/s · 90% of immutable requests served elsewhere", "fg"),
                         ("1,000 Mbit/s · all guest requests at origin", "de")]:
        fig.section(y, caption)
        for suffix in ids:
            full, patch = rows["ng" + suffix], rows["patch" + suffix]
            if (any(full[k] != patch[k] for k in ("link_Mbps", "riders", "gps", "guest_requests"))
                    or full["result"] != "passed" or patch["result"] != "passed"):
                raise ValueError("Unmatched edit trial " + suffix)
            y += 42
            riders, devices = int(full["riders"]), int(full["gps"])
            a, b = (float(r["first_Mbps"]) for r in (full, patch))
            saving = (a - b) / a
            fig.text(147, y, f"{riders:,}", bold=True, anchor="end")
            fig.text(236, y, f"{devices:,}", anchor="end")
            for x, value, color in [(411, a, INK), (595, b, FOREST)]:
                fig.bar(x - 150, y, 80, value, 700, color, track=True)
                fig.text(x, y, f"{value:.2f}", 18, color, anchor="end")
            fig.text(731, y, f"{saving:.1%}", 18, FOREST, bold=True, anchor="end")
            fig.text(848, y, f"{int(patch['name_patches']):,}", 18, anchor="end")
            fig.description.append(f"{riders:,} riders / {devices:,} GPS: {a:.2f} to {b:.2f} Mbit/s")
        y += 50
    fig.save("rename", y - 20, "Rates in Mbit/s. Older clients, expired cursors and new arrivals still get the full fleet.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify all charts without writing files")
    args = parser.parse_args()
    Figure.rendered.clear()
    # capacity.md: Lossless feed experiments / Compression and traffic detail / A smaller full fleet.
    compare("feed", "Feed replay", "A full fleet once, then only the changes",
            "Mean bytes · gzip level 4 · 60 frames after five minutes of simulated traffic",
            [("300 GPS devices", 14023, ","), ("2,000 GPS devices", 79807, ",")], [
                ("First visit or expired cursor · complete fleet", [
                    ("Original JSON", 14023, 79807),
                    ("Compact columns", 9725, 51159)]),
                ("Returning rider · five seconds since the last refresh", [
                    ("First update format", 5054, 27529),
                    ("Movement columns", 3717, 18419),
                    ("+ Section changes", 3244, 17585)]),
            ], "Bars scale to each fleet’s original JSON. Every version restored the same public data.")

    # capacity.md: Refreshing a visible map. Resource Timing in Chromium.
    compare("phone", "Chromium · map refresh", "How long did the rider wait for a response?",
            "4× CPU slowdown · 100 ms latency · 250 kB/s down · 200 background reads/s",
            [("Initial GET · ms", 850, ","), ("Update · ms", 400, ","), ("Update bytes", 70000, ",")], [
                ("300 vehicles · one initial read and the median of three updates", [
                    ("Earlier build", 231, 149, 10120), ("Incremental", 210, 119, 3011),
                    ("Repeat", 211, 119, 3008)]),
                ("2,000 vehicles · same server binary, independent movements", [
                    ("Earlier build", 806, 367, 66155), ("Incremental", 599, 179, 18362),
                    ("Repeat", 590, 179, 18324)]),
            ], "Response times include simulated network delay. Drawing the updated map takes additional time.")

    # capacity.md: Riders and a streaming GPS gateway.
    ramp("riders", "Cold starts filled the client queue",
         "300 moving GPS trackers via gRPC · shared HTTPS connections · 20 seconds of polling",
         "Riders", "GET/s", 5, "Bun + Caddy", [
             ("Open rider connections on arrival", [
                 (10, 0.05, 4.80, 130.10, 2),
                 (100, 0.49, 6.10, 137.94, 2),
                 (1000, 4.84, 20.25, 143.95, 2),
                 (10000, 48.06, 47.15, 167.92, 7),
                 (20000, 96.90, 73.65, 181.83, 65),
                 (60000, 292.34, 131.74, 211.52, 353),
                 (80000, 389.72, 151.69, 220.95, 445),
                 (100000, 512, 21),
                 (120000, 512, 21)]),
             ("Prepare the TLS pool first · still one full initial read per rider", [
                 (60000, 291.22, 127.79, 210.94, 48),
                 (100000, 489.68, 181.49, 230.24, 163),
                 (120000, 588.05, 207.68, 245.64, 148)]),
         ])

    # capacity.md: Cost of the first snapshot / Retest with compact full fleets.
    ramp("gps", "Ten slots left at 50,000 GPS devices",
         "1,000 riders · 200 GET/s · staggered GPS uploads · direct HTTP with gzip · 20 seconds",
         "GPS", "POST/s", 10, "Bun + SQLite", [
             ("Original full JSON at startup", [
                 (2000, 29.67, 7.65, 127.30, 5),
                 (10000, 137.58, 16.65, 222.48, 32),
                 (40000, 520.23, 34.45, 669.11, 393),
                 (50000, 512, 21)]),
             ("Compact full fleet at startup · same reporting interval", [
                 (2000, 29.73, 10.05, 134.11, 3),
                 (10000, 137.37, 16.90, 214.43, 29),
                 (40000, 519.64, 34.90, 630.50, 261),
                 (50000, 644.86, 41.60, 929.42, 502)]),
         ])

    # capacity.md: Riders and a streaming GPS gateway. Process RSS converted from KiB.
    compare("resources", "Process costs", "Where CPU and memory went",
            "Two different one-minute workloads · shared rider connections · moving GPS streams",
            [("Mean CPU · % of one core", 200, ".2f"), ("Final RSS · MiB", 400, ".1f")], [
                ("120,000 riders + 300 GPS · prepared rider pool · 24,000 GET/s", [
                    ("Bun + SQLite", 29.23, 88.8), ("Caddy", 178.30, 109.2), ("Load generator", 48.00, 173.1)]),
                ("20,000 riders + 2,000 GPS · cold rider pool · 4,000 GET/s", [
                    ("Bun + SQLite", 17.67, 103.3), ("Caddy", 69.08, 363.1), ("Load generator", 28.42, 147.6)]),
            ], "RSS can count shared pages twice. Group peaks were 292 and 540 MiB respectively.")

    # capacity.md: Mutual TLS and connection reuse. Separate 10-second windows.
    latency("connections", "A ten-second gap between GPS fixes",
            "HTTP/1.1 JSON · one connection per tracker · mutual TLS · no riders",
            "Trackers (rate)", [
                ("10 (1/s)", 3.039, 9.713), ("100 (10/s)", 3.474, 8.671),
                ("300 (30/s)", 3.047, 8.018), ("1,000 (100/s)", 2.500, 5.396),
                ("2,000 (200/s)", 2.215, 3.712),
            ], 2, ".3f", "Each pair compares the same Python sender with and without a fresh handshake.")

    # capacity.md: Flow control on a dedicated tracker. Two warm 10-second windows.
    compare("trackers", "GPS transport", "Streaming traded RAM for fewer bytes",
            "2,000 stationary trackers · one reused TLS connection each · same Go client · no riders",
            [("Fix + reply · B", 350, ","), ("Server CPU %", 25, ".2f"), ("Client RSS · MiB", 220, ".1f")], [
                ("One fix and its reply · mean bytes in both directions, including TLS", [
                    ("HTTP/2 JSON", 345, 21.20, 138.0),
                    ("gRPC stream", 233, 13.20, 205.7),
                    ("+ Fixed window", 142, 14.50, 204.5),
                    ("Fixed + 4 KiB buffers", 142, 13.75, 173.1)]),
            ], "Server CPU includes Bun and Caddy (100% = one core). RSS is the final sender sample.")

    # capacity.md: Bun and Go GPS senders. Slower of two p95s, not their mean.
    latency("reconnect", "JSON saved 82 ms on a new connection",
            "100 devices per sender · 40 ms added each way · same Bun server · no rider traffic",
            "Sender", [
                ("Go · HTTP/2 JSON", 86.5, 167.6), ("Bun · HTTP/2 JSON", 85.9, 167.2),
                ("Go · gRPC stream", 85.6, 249.5), ("Go · tuned stream", 85.7, 249.6),
                ("Bun · gRPC stream", 85.9, 249.7),
            ], 60, ".1f", "Each value is the slower p95 of two rounds, from preparing a fix to decoding its reply.",
            date="27 DEC 2026")
    recovery()
    rows = trials()
    single = trials("single-proxy.csv")
    single_proxy(single)
    recent(rows)
    edits(rows)
    independent()
    budgets()
    minutes(rows, single)
    cache(rows)
    edge(rows)
    cache_wait(rows)
    reuse(rows)

    # Validate the complete data set before replacing any figure.
    changed = []
    for name, content in Figure.rendered.items():
        path = OUT / f"{name}.svg"
        if not path.exists() or path.read_bytes() != content:
            changed.append(path.name)
            if not args.check:
                path.write_bytes(content)
    if args.check and changed:
        raise SystemExit("Missing or outdated figures: " + ", ".join(changed))
    print(f"{len(Figure.rendered)} charts checked against {len(rows) + len(single)} trials and the historical measurements.")


if __name__ == "__main__":
    main()
