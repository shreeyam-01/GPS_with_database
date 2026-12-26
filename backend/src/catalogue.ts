import { statSync } from "node:fs";
import { type Catalogue, indexNetwork, type Mode, metres, type Point } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { z } from "zod";
import { displayText, identifier } from "./validation";

export function pilotFrequency(mode: Mode) {
  return {
    min: mode === "tempo" ? 5 : 8,
    max: mode === "tempo" ? 12 : 20,
    note: "Daytime service in both directions. Allow longer outside busy hours.",
    noteNe: "दुवै दिशामा दिनको सेवा। कम चापको समयमा बढी समय लाग्न सक्छ।",
  };
}

export const pilot: Catalogue = {
  source: "pilot",
  routes: routes.map((route) => ({
    ...route,
    frequency: pilotFrequency(route.mode),
  })),
  stops,
};

// The bundled map bounds are narrower than the allowed GPS reporting area.
const point = z.tuple([z.number().min(85.17).max(85.57), z.number().min(27.54).max(27.83)]);
const label = displayText.max(80);
const stop = z.strictObject({
  id: identifier,
  name: label.regex(/[A-Za-z]/),
  nameNe: label.regex(/[\u0900-\u097f]/),
  point,
  aliases: z.array(label.min(1)).min(1).max(12).optional(),
  nearbyNode: z.number().int().positive().optional(),
});
const boarding = z.strictObject({
  stopId: identifier,
  direction: z.union([z.literal(1), z.literal(-1)]),
  kind: z.enum(["fixed", "request"]),
  note: displayText.max(160).regex(/[A-Za-z]/),
  noteNe: displayText.max(160).regex(/[\u0900-\u097f]/),
  point: point.optional(),
});

function readable(color: string) {
  // The white badge text and map symbols need at least 4.5:1 contrast.
  const luminance = [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const channel = Number.parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + weight * linear;
  }, 0);
  return 1.05 / (luminance + 0.05) >= 4.5;
}

const route = z.strictObject({
  id: identifier,
  code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,4}$/),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .refine(readable, "Use a darker color for white text."),
  stops: z.array(identifier).min(2).max(100),
  shape: z.array(point).min(2).max(1200),
  mode: z.enum(["bus", "micro", "tempo", "minibus"]),
  fare: z.number().int().min(0).max(5000),
  speed: z.number().min(5).max(80),
  frequency: z
    .strictObject({
      min: z.number().int().min(1).max(1440),
      max: z.number().int().min(1).max(1440),
      note: displayText.max(160).regex(/[A-Za-z]/),
      noteNe: displayText.max(160).regex(/[\u0900-\u097f]/),
    })
    .refine((f) => f.max >= f.min, "Maximum interval must be at least the minimum.")
    .optional(),
  boarding: z.array(boarding).min(1).max(198).optional(),
});
const schema = z.strictObject({
  source: z.enum(["pilot", "operator"]),
  routes: z.array(route).min(1).max(128),
  stops: z.array(stop).min(2).max(2000),
});

function unique(values: string[], field: string) {
  const seen = new Set<string>();
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate ${field}: ${value}`);
    seen.add(key);
  }
}

function side([x, y]: Point, [u, v]: Point, [p, q]: Point) {
  return Math.sign((u - x) * (q - y) - (v - y) * (p - x));
}

function retraces([a, b]: Point, [c, d]: Point, [e, f]: Point) {
  const x = c - a;
  const y = d - b;
  const u = e - c;
  const v = f - d;
  // Opposite collinear vectors overlap even if no vertex is repeated.
  return x * u + y * v < 0 && Math.abs(x * v - y * u) <= 1e-9 * Math.hypot(x, y) * Math.hypot(u, v);
}

// Crossings on a single line can give one GPS position several route distances.
function crosses(a: Point, b: Point, c: Point, d: Point) {
  for (const i of [0, 1] as const) {
    if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i]))
      return false;
  }
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

export function validateCatalogue(data: unknown, demo: boolean) {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid catalogue ${issue.path.join(".") || "root"}: ${issue.message}`);
  }
  const { routes, stops } = parsed.data;
  unique(
    stops.map((s) => s.id),
    "stop ID",
  );
  unique(
    stops.map((s) => s.point.join(",")),
    "stop coordinates",
  );
  unique(
    routes.map((r) => r.id),
    "route ID",
  );
  unique(
    routes.map((r) => r.code),
    "route code",
  );
  for (const line of routes) {
    unique(line.stops, `stop on ${line.id}`);
    unique(
      line.shape.map((p) => p.join(",")),
      `shape point on ${line.id}`,
    );
  }
  const version = Bun.hash(JSON.stringify([parsed.data, demo])).toString(16);
  const network = indexNetwork({ ...parsed.data, demo, version });
  for (const s of stops) {
    if (!network.serving.has(s.id)) throw new Error(`Stop ${s.id} has no route.`);
    if (s.aliases) unique(s.aliases, `alias at ${s.id}`);
  }
  for (const { route, vertices, offsets } of network.lines.values()) {
    const { id, shape } = route;
    if (route.boarding) {
      unique(
        route.boarding.map((b) => `${b.stopId}:${b.direction}`),
        `boarding direction on ${id}`,
      );
      for (const b of route.boarding) {
        const i = route.stops.indexOf(b.stopId);
        if (i < 0 || !route.stops[i + b.direction])
          throw new Error(`No departure on ${id} at ${b.stopId} in direction ${b.direction}.`);
        const area = network.stops.get(b.stopId);
        if (b.point && area && metres(b.point, area.point) > 250)
          throw new Error(`Boarding point on ${id} must be within 250 m of ${b.stopId}.`);
      }
    }
    if (offsets.some((d, i) => i > 0 && d - offsets[i - 1] < 60))
      throw new Error(`Stops on ${id} must be at least 60 m apart along the route.`);
    for (let i = 1; i < shape.length; i++) {
      if (vertices[i] - vertices[i - 1] > 1200)
        throw new Error(`Gap over 1.2 km at ${id} shape point ${i}. Include the road bends.`);
      if (i > 1 && retraces(shape[i - 2], shape[i - 1], shape[i]))
        throw new Error(`Route ${id} retraces a segment at shape point ${i - 1}.`);
      for (let j = 1; j < i - 1; j++)
        if (crosses(shape[j - 1], shape[j], shape[i - 1], shape[i]))
          throw new Error(`Route ${id} crosses itself at segments ${j} and ${i}.`);
    }
  }
  return network;
}

export async function loadCatalogue(path: string | undefined, demo: boolean) {
  if (!path) return validateCatalogue(pilot, demo);
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024)
    throw new Error("NETWORK_PATH must be a regular JSON file of at most 4 MiB.");
  let data: unknown;
  try {
    data = await Bun.file(path).json();
  } catch {
    throw new Error(`Could not read valid JSON from ${path}.`);
  }
  return validateCatalogue(data, demo);
}
