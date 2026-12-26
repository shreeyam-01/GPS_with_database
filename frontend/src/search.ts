import type { Stop } from "@aayo/transit";

/** Route codes and vehicle numbers can be entered on either keyboard. */
export const normalizeQuery = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFC")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .replace(/[\s._-]|\u200c|\u200d/g, "");

export function rank(text: string, query: string) {
  const name = normalizeQuery(text);
  return name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3;
}

// Keep catalogue order within exact, prefix and substring matches.
export function ranked<T>(items: Iterable<T>, score: (item: T) => number) {
  const buckets: T[][] = [[], [], []];
  for (const item of items) buckets[score(item)]?.push(item);
  return buckets.flat();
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
