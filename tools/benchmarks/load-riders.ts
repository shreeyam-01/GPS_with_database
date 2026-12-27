import { roadService } from "../../backend/src/road-service";
import { indexNetwork, type Snapshot } from "../../packages/transit/src";
import { check, isolated, live, signIn } from "../live-server";

// Use a separate compiled sender process and only the live HTTP interfaces.
await isolated("load-riders", async (dir) =>
  live(dir, async (request, network, origin) => {
    const { headers } = await signIn(request);
    const { registered } = roadService(indexNetwork({ ...network, demo: true }), 530);
    const devices: { deviceId: string; routeId: string; token: string }[] = [];
    for (const [i, unit] of registered.entries()) {
      const vehicle = { ...unit.vehicle, id: `load-${i}` };
      await (await request("/api/admin/vehicles", 201, vehicle, headers)).arrayBuffer();
      if (unit.untracked) continue;
      const deviceId = `gps-${i}`;
      const { token } = (await (
        await request("/api/admin/devices", 201, { id: deviceId, vehicleId: vehicle.id }, headers)
      ).json()) as { token: string };
      devices.push({ deviceId, routeId: vehicle.routeId, token });
    }
    const child = Bun.spawn(["./dist/aayo-gps"], {
      env: {},
      stdin: new TextEncoder().encode(
        JSON.stringify({ origin, version: network.version, devices }),
      ),
      stdout: "pipe",
      stderr: "inherit",
    });
    const deadline = setTimeout(() => child.kill("SIGKILL"), 90000);
    try {
      const first = await child.stdout.getReader().read();
      check(
        new TextDecoder().decode(first.value).includes(`Reporting: ${devices.length} devices`),
        "Worker failed to register",
      );
      const samples: number[] = [];
      const initial = new Map<string, number>();
      const updated = new Set<string>();
      const sections = new Set<string>();
      const started = performance.now();
      let oldest = 0;
      // 500 riders, one refresh every five seconds. Include simultaneous arrivals.
      for (let round = 0; round < 9; round++) {
        await Bun.sleep(Math.max(0, started + round * 5000 - performance.now()));
        await Promise.all(
          Array.from({ length: 500 }, async (_, i) => {
            const before = performance.now();
            const response = await fetch(`${origin}/api/live`, {
              proxy: false,
              signal: AbortSignal.timeout(4500),
            });
            const bytes = await response.arrayBuffer();
            samples.push(performance.now() - before);
            check(response.ok && bytes.byteLength > 1000, "Feed unavailable");
            if (i !== 0) return;
            const snapshot = JSON.parse(new TextDecoder().decode(bytes)) as Snapshot;
            check(snapshot.vehicles.length === devices.length, "Wrong vehicle count");
            for (const v of snapshot.vehicles) {
              check(!v.simulated && !v.offRoute && !v.departAt, "Expected matched GPS only");
              oldest = Math.max(oldest, snapshot.time - v.recordedAt);
              if (!round) initial.set(v.id, v.recordedAt);
              else if (v.recordedAt > (initial.get(v.id) ?? Infinity)) updated.add(v.id);
              for (const k in v.traffic) sections.add(`${v.routeId}:${v.direction}:${k}`);
            }
          }),
        );
      }
      samples.sort((a, b) => a - b);
      console.log({
        registered: registered.length,
        devices: devices.length,
        updated: updated.size,
        sections: sections.size,
        oldestMs: oldest,
        reads: samples.length,
        p95Ms: Math.ceil(samples[Math.ceil(0.95 * samples.length) - 1]),
        maxMs: Math.ceil(samples[samples.length - 1]),
      });
      check(
        updated.size === devices.length && sections.size > 0 && oldest < 18000,
        "Missing or late reports",
      );
    } finally {
      child.kill("SIGTERM");
      const code = await child.exited;
      clearTimeout(deadline);
      check(code === 0, "Worker exited abnormally");
    }
  }),
);
