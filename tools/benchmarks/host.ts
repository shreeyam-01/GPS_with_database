import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../live-server";

const gib = 1024 ** 3;
export const httpConcurrency = 96;
const read = (path: string) => readFileSync(path, "utf8").trim();
const counter = (path: string, key: string) =>
  Number(read(path).match(new RegExp(`^${key}:?\\s+(\\d+)`, "m"))?.[1]);

// Serialize runs by unit name. The client, GPS generator, server and file cache
// share one budget. A failed launch must never fall back to running on the host.
export async function bounded(script: string, input: string) {
  if (process.platform !== "linux" || !Bun.which("systemd-run")) {
    console.error("Capacity tests require Linux, cgroup v2 and systemd user services.");
    process.exit(1);
  }
  const single = input.endsWith(":--nginx-only");
  const usesNginx = single || input.endsWith(":--nginx");
  const caddy = !single && input.includes(":https") && Bun.which("caddy");
  const nginx = usesNginx && Bun.which("nginx");
  const probe = process.env.AAYO_NGINX_POOL;
  if (probe !== undefined && (!usesNginx || (probe !== "64" && probe !== "96"))) {
    console.error("AAYO_NGINX_POOL requires nginx and a limit of 64 or 96.");
    process.exit(1);
  }
  const child = Bun.spawn(
    [
      "systemd-run",
      "--user",
      "--wait",
      "--pipe",
      "--collect",
      "--unit=aayo-capacity",
      "--property=MemoryMax=8G",
      "--property=MemoryHigh=6G",
      "--property=MemorySwapMax=0",
      "--property=CPUQuota=400%",
      "--property=TasksMax=256",
      "--property=Nice=10",
      "--property=IOWeight=10",
      "--property=RuntimeMaxSec=120",
      // A cold TLS burst should queue in the measured client rather than
      // opening a fresh socket for every pending request. Only the generator
      // inherits this setting; the live process has its own clean environment.
      `--setenv=BUN_CONFIG_MAX_HTTP_REQUESTS=${probe ?? httpConcurrency}`,
      `--setenv=AAYO_NGINX_POOL=${probe ?? ""}`,
      `--working-directory=${process.cwd()}`,
      `--setenv=AAYO_CAPACITY=${input}`,
      ...(caddy ? [`--setenv=AAYO_TEST_CADDY=${caddy}`] : []),
      ...(nginx ? [`--setenv=AAYO_TEST_NGINX=${nginx}`] : []),
      process.execPath,
      "--no-env-file",
      script,
    ],
    { stdout: "inherit", stderr: "inherit" },
  );
  process.exit(await child.exited);
}

export function budget() {
  const group = join("/sys/fs/cgroup", read("/proc/self/cgroup").split("::")[1]);
  const [quota, interval] = read(join(group, "cpu.max")).split(" ").map(Number);
  const ticks = Number(Bun.spawnSync(["getconf", "CLK_TCK"]).stdout.toString());
  check(
    group.endsWith("/aayo-capacity.service") &&
      Number(read(join(group, "memory.max"))) === 8 * gib &&
      Number(read(join(group, "memory.high"))) === 6 * gib &&
      read(join(group, "memory.swap.max")) === "0" &&
      Number(read(join(group, "pids.max"))) === 256 &&
      quota / interval === 4 &&
      ticks > 0 &&
      counter("/proc/meminfo", "MemAvailable") > (12 * gib) / 1024,
    "Resource limits unavailable or insufficient memory.",
  );
  function cpu(pid: number) {
    const fields = read(`/proc/${pid}/stat`).split(") ")[1].split(" ");
    return (Number(fields[11]) + Number(fields[12])) / ticks;
  }
  const resident = (pid: number) => counter(`/proc/${pid}/status`, "VmRSS");
  return (pid: number, proxyPid?: number, secondProxyPid?: number) => ({
    at: performance.now(),
    cpu: cpu(pid),
    driver: cpu(process.pid),
    proxy: (proxyPid ? cpu(proxyPid) : 0) + (secondProxyPid ? cpu(secondProxyPid) : 0),
    groupUs: counter(join(group, "cpu.stat"), "usage_usec"),
    throttles: counter(join(group, "cpu.stat"), "nr_throttled"),
    peakMiB: Number(read(join(group, "memory.peak"))) / 1048576,
    written: counter(`/proc/${pid}/io`, "wchar"),
    writeBytes: counter(`/proc/${pid}/io`, "write_bytes"),
    rssKiB: resident(pid),
    driverRssKiB: resident(process.pid),
    proxyRssKiB: proxyPid
      ? resident(proxyPid) + (secondProxyPid ? resident(secondProxyPid) : 0)
      : undefined,
  });
}

export const round = (n: number) => Math.round(n * 100) / 100;

export function summary(samples: number[] | Float64Array) {
  if (Array.isArray(samples)) samples.sort((a, b) => a - b);
  else samples.sort();
  const p = (fraction: number) =>
    samples.length ? round(samples[Math.ceil(samples.length * fraction) - 1]) : null;
  return { count: samples.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) };
}
