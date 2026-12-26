import type { Catalogue, Mode, Route } from "@aayo/transit";
import { pilot, pilotFrequency } from "./catalogue";

// Operator and OSM references describe the corridor. Shapes and stop areas
// remain approximate. Codes, fares and operating assumptions are local.
function segment(id: string, a: string, b: string) {
  const route = pilot.routes.find((r) => r.id === id);
  if (!route) throw new Error(`Missing corridor ${id}`);
  const section = <T>(items: T[], i: number, j: number) => {
    if (i < 0 || j < 0 || i === j) throw new Error(`Invalid section ${id} ${a} ${b}`);
    return i < j ? items.slice(i, j + 1) : items.slice(j, i + 1).reverse();
  };
  const vertex = (stop: string) => {
    const point = pilot.stops.find((s) => s.id === stop)?.point;
    return route.shape.findIndex(([x, y]) => point && x === point[0] && y === point[1]);
  };
  return {
    stops: section(route.stops, route.stops.indexOf(a), route.stops.indexOf(b)),
    shape: section(route.shape, vertex(a), vertex(b)),
  };
}

function corridor(
  id: string,
  mode: Mode,
  fare: number,
  ...parts: ReturnType<typeof segment>[]
): Route {
  const route: Route = {
    id,
    code: id,
    mode,
    fare,
    frequency: pilotFrequency(mode),
    stops: [],
    shape: [],
    speed: mode === "tempo" ? 16 : 21,
    color:
      mode === "bus"
        ? "#176149"
        : mode === "micro"
          ? "#274996"
          : mode === "tempo"
            ? "#985013"
            : "#78398c",
  };
  for (const part of parts) {
    const skip = route.stops.length ? 1 : 0;
    if (skip && route.stops.at(-1) !== part.stops[0]) throw new Error(`Broken corridor ${id}`);
    route.stops.push(...part.stops.slice(skip));
    route.shape.push(...part.shape.slice(skip));
  }
  return route;
}

// See docs/network.md for the individual sources and omitted intermediate stops.
export function practiceCatalogue(): Catalogue {
  const south = segment("B17", "lagankhel", "jamal");
  // The through road misses the pilot Ring Road stop by about 100 m.
  // Keep the junction separate instead of inventing a spur and U-turn.
  const east = segment("M3", "kalimati", "kalanki");
  const west = segment("B7", "kalanki", "thankot");
  east.shape.pop();
  west.shape.shift();
  const crossing = {
    id: "kalanki-junction",
    name: "Kalanki Junction",
    nameNe: "कलङ्की चोक",
    point: west.shape[0],
  };
  east.stops[east.stops.length - 1] = crossing.id;
  west.stops[0] = crossing.id;
  return {
    ...pilot,
    stops: [...pilot.stops, crossing],
    routes: [
      ...pilot.routes,
      corridor(
        "J1",
        "bus",
        39,
        south,
        segment("B2", "jamal", "maharajgunj"),
        segment("B5", "maharajgunj", "gongabu"),
      ),
      corridor("J2", "bus", 44, south, segment("B2", "jamal", "budhanilkantha")),
      corridor(
        "J4",
        "bus",
        44,
        segment("S3", "lamatar", "lagankhel"),
        segment("B18", "lagankhel", "ratna-park"),
      ),
      corridor("M10", "micro", 39, segment("B14", "ratna-park", "kalimati"), east, west),
      corridor("T3", "tempo", 25, segment("B1", "koteshwor", "ratna-park")),
      corridor(
        "S11",
        "minibus",
        44,
        segment("B1", "ratna-park", "suryabinayak"),
        segment("S5", "suryabinayak", "kamal-binayak"),
      ),
    ],
  };
}
