import type { Telemetry } from "@aayo/transit";
import type { ServiceDefinition } from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import schema from "./telemetry.proto" with { type: "file" };

// Bun embeds this schema in the server and standalone worker executables.
export const service = loadSync(schema, { longs: Number, enums: String })[
  "aayo.gps.v1.Telemetry"
] as ServiceDefinition;

export type Fix = Omit<Telemetry, "recordedAt"> & { recordedAtMs: number };
export type Receipt = {
  recordedAtMs: number;
  result: "ACCEPTED" | "DUPLICATE" | "ACCURACY" | "JUMP";
};
