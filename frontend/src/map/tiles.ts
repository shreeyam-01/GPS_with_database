import type { Point } from "@aayo/transit";
import { type Camera, type Size, world } from "./viewport.ts";

export const LOCAL_SCALE = 0.038;
export const DETAIL_SCALE = 0.46;
export const CELL_METRES = 800;
type Bounds = { left: number; right: number; top: number; bottom: number };
export type Tile = Bounds & { url: string };

/** Keep each road whole, including the part beyond the 8 km square it starts in.
 * Align the squares to the smaller drawing cells so a cell never spans files. */
export function splitRoads(roads: Point[][]) {
  const span = CELL_METRES * 10;
  const groups = new Map<string, Bounds & { paths: Point[][] }>();
  for (const line of roads) {
    const start = world(line[0]);
    const key = `${Math.round(start.x / span)}:${Math.round(start.y / span)}`;
    let group = groups.get(key);
    if (!group) {
      group = { paths: [], left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      groups.set(key, group);
    }
    group.paths.push(line);
    for (const point of line) {
      const { x, y } = world(point);
      group.left = Math.min(group.left, Math.floor(x));
      group.right = Math.max(group.right, Math.ceil(x));
      group.top = Math.min(group.top, Math.floor(y));
      group.bottom = Math.max(group.bottom, Math.ceil(y));
    }
  }
  return Array.from(groups.values());
}

export function visibleArea(view: Camera, size: Size) {
  const dx = (size.width / 2 + 10) / view.scale;
  const dy = (size.height / 2 + 10) / view.scale;
  return (box: Bounds) =>
    box.left < view.x + dx &&
    box.right > view.x - dx &&
    box.top < view.y + dy &&
    box.bottom > view.y - dy;
}
