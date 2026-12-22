import type { Point } from "@aayo/transit";

type Kind = "city" | "district" | "place" | "airport" | "landmark" | "road";
export type Label = { name: string; lat: number; lon: number; kind: Kind; angle?: number };
type Roads = "major" | "primary" | "secondary" | "local";
export type Valley<T> = {
  bounds: number[];
  roads: Record<Roads, T[]>;
  rivers: T[];
  parks: T[];
  airport: T[];
  water: T[];
  labels: Label[];
};
export type Streets<T> = { roads: T[]; labels: Label[] };

// Keep boundaries between paths. Each group starts with an absolute coordinate,
// then uses differences in hundred-thousandths of a degree across all its paths.
const scale = 100_000;
export function encode(paths: Point[][]): number[][] {
  let x = 0;
  let y = 0;
  return paths.map((path) => {
    const result: number[] = [];
    for (const [lon, lat] of path) {
      const u = Math.round(lon * scale);
      const v = Math.round(lat * scale);
      if (u / scale !== lon || v / scale !== lat) throw new Error("Map coordinate lost precision");
      result.push(u - x, v - y);
      x = u;
      y = v;
    }
    return result;
  });
}

export function decode(paths: number[][]): Point[][] {
  let x = 0;
  let y = 0;
  return paths.map((path) => {
    const result: Point[] = [];
    for (let i = 0; i < path.length; i += 2) {
      x += path[i];
      y += path[i + 1];
      result.push([x / scale, y / scale]);
    }
    return result;
  });
}

export function valleyPaths<T, U>(data: Valley<T>, convert: (paths: T[]) => U[]): Valley<U> {
  const { major, primary, secondary, local } = data.roads;
  return {
    ...data,
    roads: {
      major: convert(major),
      primary: convert(primary),
      secondary: convert(secondary),
      local: convert(local),
    },
    rivers: convert(data.rivers),
    parks: convert(data.parks),
    airport: convert(data.airport),
    water: convert(data.water),
  };
}
