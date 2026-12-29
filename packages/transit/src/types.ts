/** Geographic positions follow GeoJSON order. Distances along a line are in metres. */
export type Point = [longitude: number, latitude: number];
export type Mode = "bus" | "micro" | "tempo" | "minibus";
export type Direction = 1 | -1;
export type Stop = {
  id: string;
  name: string;
  nameNe: string;
  point: Point;
  aliases?: string[];
  /** Nearby OpenStreetMap transport node. It does not identify a boarding side. */
  nearbyNode?: number;
};
export type Boarding = {
  stopId: string;
  direction: Direction;
  kind: "fixed" | "request";
  note: string;
  noteNe: string;
  /** Optional entrance or bay. The stop area remains the transfer and ETA anchor. */
  point?: Point;
};
export type Route = {
  id: string;
  code: string;
  color: string;
  stops: string[];
  shape: Point[];
  mode: Mode;
  fare: number;
  speed: number;
  /** Typical daytime headway in minutes, not a timetable. */
  frequency?: { min: number; max: number; note: string; noteNe: string };
  boarding?: Boarding[];
};
export type Catalogue = { routes: Route[]; stops: Stop[]; source: "pilot" | "operator" };
export type Network = Catalogue & {
  demo: boolean;
  version: string;
  simulation?: true;
  pairingOnly?: true;
};

/** Wire format for one authenticated GPS fix. Other timestamps are Unix milliseconds. */
export type Telemetry = {
  deviceId: string;
  recordedAt: string;
  latitude: number;
  longitude: number;
  speedKmph: number;
  headingDegrees: number;
  /** Horizontal accuracy radius in metres, when the receiver reports it. */
  accuracyM?: number;
};
export type Vehicle = {
  id: string;
  name: string;
  routeId: string;
};
export type Fix = {
  point: Point;
  speed: number;
  heading: number;
  recordedAt: number;
  direction: Direction;
  distance: number;
  offRoute: boolean;
};
export type TrackedVehicle = Vehicle &
  Fix & {
    simulated?: boolean;
    /** Variable-speed telemetry has no known future turns, even in a demo. */
    unscheduled?: boolean;
    /** Recent km/h by lower stop index in this direction. */
    traffic?: Record<number, number>;
    /** A public opt-in link, never an account or a message count. */
    suggestionBox?: string;
    /** Known departure from a simulated dwell, in Unix milliseconds. */
    departAt?: number;
  };
export type Roster = {
  networkVersion: string;
  vehicles: { routeId: string; name: string; gps: boolean }[];
};

/** The static preview and live service publish the same public roster. */
export function readRoster(value: unknown, version: string): Roster {
  if (
    !value ||
    typeof value !== "object" ||
    !("networkVersion" in value) ||
    value.networkVersion !== version ||
    !("vehicles" in value) ||
    !Array.isArray(value.vehicles)
  )
    throw new Error("Invalid roster or catalogue version.");
  const vehicles = value.vehicles.map((v: unknown) => {
    if (
      !v ||
      typeof v !== "object" ||
      !("name" in v) ||
      typeof v.name !== "string" ||
      !("routeId" in v) ||
      typeof v.routeId !== "string" ||
      !("gps" in v) ||
      typeof v.gps !== "boolean"
    )
      throw new Error("Invalid roster entry.");
    return { name: v.name, routeId: v.routeId, gps: v.gps };
  });
  return { networkVersion: version, vehicles };
}

export function scheduledUnit(v: TrackedVehicle) {
  return v.simulated && !v.unscheduled;
}
export type Snapshot = {
  time: number;
  networkVersion: string;
  vehicles: TrackedVehicle[];
};
export type Device = {
  id: string;
  revision: string;
  vehicleId: string | null;
  enabled: boolean;
  simulated: boolean;
  lastFix: number | null;
  offRoute: boolean;
  /** Local operator view only. */
  managed?: true;
  rejected?: { at: number; reason: "accuracy" | "jump" };
  /** Non-secret status for operators monitoring a pairing or sender. */
  pairingExpiresAt?: number;
  senderExpiresAt?: number;
};
export type FleetVehicle = Vehicle & {
  simulated: boolean;
  revision: string;
  suggestions?: "pending" | "open";
};
export type SuggestionLink = {
  id: string;
  vehicle: Vehicle;
  /** A driver is identified only by the vehicle. */
  office: string | null;
};
export type SuggestionInvitation = SuggestionLink & { expiresAt: number | null };
export type SuggestionManager = SuggestionInvitation & { username: string };
export type SuggestionKey = { kty: "RSA"; n: string; e: "AQAB" };
export type SuggestionBox = SuggestionLink & { publicKey: SuggestionKey };
export type SuggestionNote = {
  id: string;
  boxId: string;
  vehicleId: string;
  routeId: string;
  day: string;
  envelope: string;
};
export type SuggestionPage = { notes: SuggestionNote[]; next: string | null };
export const NOTE_LIMIT = 500;
/** Private device setup responses. Never include these in public snapshots. */
export type PairingCode = { code: string; expiresAt: number; revision: string };
export type SenderAssignment = {
  deviceId: string;
  revision: string;
  vehicle: Vehicle;
  route: { code: string; mode: Mode; from: Stop; to: Stop };
  demo: boolean;
};
export type PairedSender = SenderAssignment & { token: string; expiresAt: number };
export type Fleet = {
  worker?: { enabled: boolean; state: "paused" | "starting" | "running" | "retrying" | "empty" };
  time: number;
  devices: Device[];
  vehicles: FleetVehicle[];
  events: { at: number; action: string; subject: string }[];
};
export type Preferences = {
  saved: string[];
  recent: string[];
  language: "en" | "ne";
  homeStop: string | null;
  mode: Mode | "all";
};
export type Account = {
  username: string;
  role: "admin" | "user";
  preferences: Preferences;
  preferenceRevision: string;
};
export type Session = { authenticated: boolean; demoLogin: boolean; user: Account | null };

/** Maximum age of a shared /api/live response when the server sends it. */
export const SNAPSHOT_CACHE_MS = 1000;
export const FRESH_MS = 45_000;
export const EXPIRE_MS = 300_000;
export const MAX_SAVED = 128;
