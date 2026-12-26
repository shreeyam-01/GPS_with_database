import { type Direction, type Line, type TrackedVehicle, travelMs } from "@aayo/transit";

const levels = {
  heavy: { label: "Heavy", ne: "जाम", stroke: "#ce3029", text: "#ad2828" },
  slow: { label: "Slow", ne: "सुस्त", stroke: "#dc8108", text: "#965100" },
  flowing: { label: "Flowing", ne: "सहज", stroke: "#07865b", text: "#146547" },
};

/** The map and the stop list share the same directed traffic sample.
 * Section keys always use the lower stop index, even on a return run. */
export function trafficSections(line: Line, direction: Direction, vehicles: TrackedVehicle[]) {
  const { route, offsets, stops } = line;
  const current = vehicles.find(
    (v) => v.routeId === route.id && !v.offRoute && v.direction === direction && v.traffic,
  );
  if (!current?.traffic) return [];
  return Object.entries(current.traffic)
    .map(([key, speed]) => {
      const i = Number(key);
      const from = direction === 1 ? i : i + 1;
      const span = offsets[i + 1] - offsets[i];
      const ms = travelMs(line, span, current, i);
      const ratio = speed / route.speed;
      return {
        i,
        from: stops[from],
        to: stops[from + direction],
        level: ratio < 0.5 ? levels.heavy : ratio < 0.8 ? levels.slow : levels.flowing,
        ms,
        delay: ms - travelMs(line, span),
      };
    })
    .sort((a, b) => (a.i - b.i) * direction);
}

export type TrafficSections = ReturnType<typeof trafficSections>;
