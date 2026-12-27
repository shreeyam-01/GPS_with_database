import type { Stop, TrackedVehicle } from "@aayo/transit";

/** Route codes and vehicle numbers can be entered on either keyboard. */
export const normalizeQuery = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFC")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .replace(/[\s._-]|\u200c|\u200d/g, "");

function rankKey(name: string, query: string) {
  return name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3;
}

export function rank(text: string, query: string) {
  return rankKey(normalizeQuery(text), query);
}

// Keep catalogue order within exact, prefix and substring matches.
export function ranked<T>(items: Iterable<T>, score: (item: T, index: number) => number) {
  const buckets: T[][] = [[], [], []];
  let i = 0;
  for (const item of items) buckets[score(item, i++)]?.push(item);
  return buckets.flat();
}

// Reuse both search keys across keystrokes, returning the original GPS fixes.
export function vehicleSearch(vehicles: TrackedVehicle[]) {
  const names = vehicles.map((v) => normalizeQuery(v.name));
  const ids = vehicles.map((v) => normalizeQuery(v.id));
  return (query: string) =>
    ranked(vehicles, (_, i) => Math.min(rankKey(names[i], query), rankKey(ids[i], query)));
}

export function matchingStops(stops: Stop[], query: string) {
  return ranked(stops, (stop) =>
    Math.min(
      rank(stop.id, query),
      rank(stop.name, query),
      rank(stop.nameNe, query),
      ...(stop.aliases?.map((alias) => rank(alias, query)) ?? []),
    ),
  );
}
