import type { Context } from "hono";
import { z } from "zod";
import { Problem } from "./errors";

export const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$/);
// Joiners carry meaning in Nepali conjuncts, e.g. भर्‍याङ.
export const displayText = z
  .string()
  .trim()
  .regex(/^(?:[^\p{Cc}\p{Cf}]|[\u200C\u200D])+$/u);
export const vehicleFields = z.strictObject({
  name: displayText
    .min(2)
    .max(48)
    .regex(/[\p{L}\p{N}]/u),
  routeId: identifier,
});
export const vehicleInput = vehicleFields.extend({ id: identifier });
export const deviceInput = z.strictObject({ id: identifier, vehicleId: identifier.nullable() });
export const senderInput = z.strictObject({ id: identifier, vehicleId: identifier });
export const senderId = z.strictObject({ deviceId: identifier });
export const pairingInput = z.strictObject({ code: z.string().regex(/^\d{10}$/) });
export const deviceFields = z.strictObject({
  enabled: z.boolean(),
  vehicleId: identifier.nullable(),
});
export const telemetry = z.strictObject({
  deviceId: identifier,
  recordedAt: z.iso.datetime({ offset: true }),
  latitude: z.number().min(27.5).max(27.9),
  longitude: z.number().min(85.1).max(85.6),
  speedKmph: z.number().min(0).max(140),
  headingDegrees: z.number().min(0).lt(360),
  accuracyM: z.number().positive().optional(),
});

export async function jsonBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  if (c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Problem(415, "Use application/json.");
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new Problem(400, "Invalid JSON body.");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const field = result.error.issues[0]?.path[0];
    throw new Problem(
      422,
      field ? `Invalid or missing ${String(field)}.` : "Unexpected request fields.",
    );
  }
  return result.data;
}
