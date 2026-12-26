import { type Network, SNAPSHOT_CACHE_MS } from "@aayo/transit";
import { Hono } from "hono";
import { z } from "zod";
import { protectAdmin } from "./auth";
import { communityRoutes } from "./community";
import type { Settings } from "./config";
import { Problem } from "./errors";
import type { FleetStore } from "./fleet";
import type { PracticeWorker } from "./practice";
import { jsonResource } from "./responses";
import { suggestionRoutes } from "./suggestions";
import {
  deviceFields,
  deviceInput,
  jsonBody,
  pairingInput,
  senderId,
  senderInput,
  telemetry,
  vehicleFields,
  vehicleInput,
} from "./validation";

function bearer(header: string | undefined) {
  const match = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i);
  if (!match) throw new Problem(401, "Device token required.");
  return match[1];
}

export function createApi(
  store: FleetStore,
  config: Settings,
  clock = Date.now,
  maintenanceReady = () => true,
  worker?: PracticeWorker,
) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    c.header("Permissions-Policy", "geolocation=(self), microphone=(), camera=()");
    await next();
    if (worker && c.req.method !== "GET" && c.req.path !== "/api/telemetry") worker.sync();
  });
  app.onError((err, c) => {
    if (err instanceof Problem) return c.json({ message: err.message, code: err.code }, err.status);
    console.error("Request failed", c.req.method, err.name);
    return c.json({ message: "The service could not complete this request." }, 500);
  });
  app.notFound((c) => c.json({ message: "Not found." }, 404));

  const network: Network = {
    routes: store.network.routes,
    stops: [...store.network.stops.values()],
    demo: store.network.demo,
    source: store.network.source,
    version: store.network.version,
    simulation: store.network.simulation,
  };
  const catalogue = jsonResource(network);
  let cached: { at: number; revision: number; send: ReturnType<typeof jsonResource> } | undefined;
  app.get("/healthz", (c) => {
    c.header("Cache-Control", "no-store");
    try {
      if (
        maintenanceReady() &&
        store.db.query<{ demo: number }, []>("SELECT demo FROM settings WHERE singleton=1").get()
          ?.demo === Number(config.demo)
      ) {
        return c.json({
          status: "ok",
          mode: config.practice ? "practice" : config.demo ? "demo" : "live",
        });
      }
    } catch {
      // A failed read and an invalid mode expose the same public response.
    }
    return c.json({ status: "unavailable" }, 503);
  });
  app.get("/api/network", (c) => catalogue(c));
  let roster: { revision: number; send: ReturnType<typeof jsonResource> } | undefined;
  app.get("/api/services", (c) => {
    if (!roster || roster.revision !== store.revision)
      roster = { revision: store.revision, send: jsonResource(store.roster(), "no-store") };
    return roster.send(c);
  });
  app.get("/api/live", (c) => {
    const now = clock();
    if (
      !cached ||
      cached.revision !== store.revision ||
      now < cached.at ||
      now - cached.at >= SNAPSHOT_CACHE_MS
    ) {
      cached = {
        at: now,
        revision: store.revision,
        send: jsonResource(store.snapshot(now), "no-store"),
      };
    }
    return cached.send(c);
  });
  app.post("/api/telemetry", async (c) => {
    const token = bearer(c.req.header("Authorization"));
    const input = await jsonBody(c, telemetry);
    const status = store.ingest(input, token, clock(), c.req.header("If-Match"));
    return c.json({ status }, 202);
  });

  const required = protectAdmin(app, config, clock, store);
  communityRoutes(app, store.db, config.origin, clock);
  suggestionRoutes(app, store, clock, required);
  app.post("/api/sender/pair", async (c) => {
    const { code } = await jsonBody(c, pairingInput);
    return c.json(store.redeem(code, clock()));
  });
  app.post("/api/sender/verify", async (c) => {
    const token = bearer(c.req.header("Authorization"));
    const { deviceId } = await jsonBody(c, senderId);
    return c.json(store.pairing.verify(deviceId, token));
  });
  app.post("/api/sender/stop", async (c) => {
    const token = bearer(c.req.header("Authorization"));
    const { deviceId } = await jsonBody(c, senderId);
    store.pairing.stop(deviceId, token);
    return c.json({ ok: true });
  });
  app.get("/api/admin/fleet", (c) => jsonResource((worker ?? store).fleet(clock()), "no-store")(c));
  if (worker) {
    app.put("/api/admin/worker", async (c) => {
      const { enabled } = await jsonBody(c, z.strictObject({ enabled: z.boolean() }));
      worker.set(enabled);
      return c.json(worker.status());
    });
    app.post("/api/admin/vehicles/:id/simulate", async (c) => {
      await jsonBody(c, z.strictObject({}));
      return c.json(worker.add(c.req.param("id"), clock(), c.req.header("If-Match")), 201);
    });
  }
  app.post("/api/admin/vehicles", async (c) => {
    store.saveVehicle(await jsonBody(c, vehicleInput), true, clock());
    return c.json({ ok: true }, 201);
  });
  app.put("/api/admin/vehicles/:id", async (c) => {
    const fields = await jsonBody(c, vehicleFields);
    store.saveVehicle(
      { ...fields, id: c.req.param("id") },
      false,
      clock(),
      c.req.header("If-Match"),
    );
    return c.json({ ok: true });
  });
  app.delete("/api/admin/vehicles/:id", (c) => {
    store.removeVehicle(c.req.param("id"), clock(), c.req.header("If-Match"));
    return c.json({ ok: true });
  });
  app.post("/api/admin/devices", async (c) => {
    const { id, vehicleId } = await jsonBody(c, deviceInput);
    return c.json(store.addDevice(id, vehicleId, clock()), 201);
  });
  app.post("/api/admin/senders", async (c) => {
    const { id, vehicleId } = await jsonBody(c, senderInput);
    return c.json(store.addSender(id, vehicleId, clock()), 201);
  });
  app.post("/api/admin/devices/:id/pair", (c) =>
    c.json(store.pairDevice(c.req.param("id"), clock(), c.req.header("If-Match"))),
  );
  app.post("/api/admin/devices/:id/cancel", async (c) => {
    const { code } = await jsonBody(c, pairingInput);
    store.cancelPairing(c.req.param("id"), code, clock(), c.req.header("If-Match"));
    return c.json({ ok: true });
  });
  app.put("/api/admin/devices/:id", async (c) => {
    const { enabled, vehicleId } = await jsonBody(c, deviceFields);
    store.updateDevice(c.req.param("id"), vehicleId, enabled, clock(), c.req.header("If-Match"));
    return c.json({ ok: true });
  });
  app.post("/api/admin/devices/:id/rotate", (c) =>
    c.json(store.rotate(c.req.param("id"), clock(), c.req.header("If-Match"))),
  );
  app.delete("/api/admin/devices/:id", (c) => {
    store.removeDevice(c.req.param("id"), clock(), c.req.header("If-Match"));
    return c.json({ ok: true });
  });
  return app;
}
