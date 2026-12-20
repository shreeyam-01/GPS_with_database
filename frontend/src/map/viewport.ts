import { METRES_X, METRES_Y, type Point } from "@aayo/transit";

export type Size = { width: number; height: number };
export type Camera = { x: number; y: number; scale: number };
export type XY = { x: number; y: number };

export function world([lon, lat]: Point): XY {
  return { x: (lon - 85.325) * METRES_X, y: (27.7 - lat) * METRES_Y };
}
export function screen(point: Point, view: Camera, size: Size): XY {
  const { x, y } = world(point);
  return {
    x: (x - view.x) * view.scale + size.width / 2,
    y: (y - view.y) * view.scale + size.height / 2,
  };
}
const min = world([85.23, 27.79]);
const max = world([85.46, 27.615]);
const clamp = (x: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(x, hi));

export function constrain(view: Camera, size: Size): Camera {
  const minScale = Math.min(
    0.15,
    Math.max(size.width / (max.x - min.x), size.height / (max.y - min.y)),
  );
  const scale = clamp(view.scale, minScale, 1.5);
  const dx = size.width / (2 * scale);
  const dy = size.height / (2 * scale);
  return {
    x: clamp(view.x, min.x + dx, max.x - dx),
    y: clamp(view.y, min.y + dy, max.y - dy),
    scale,
  };
}

export function fit(points: Point[], size: Size, preferred = 0.17): Camera {
  const xy = points.length ? points.map(world) : [{ x: 0, y: 0 }];
  const xs = xy.map((p) => p.x),
    ys = xy.map((p) => p.y);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const padding = size.width < 650 ? 62 : 96;
  const scale = Math.min(
    preferred,
    Math.max(140, size.width - 2 * padding) / Math.max(right - left, 1),
    Math.max(120, size.height - 2 * padding) / Math.max(bottom - top, 1),
  );
  return constrain({ x: (left + right) / 2, y: (top + bottom) / 2, scale }, size);
}

/** Keep the street beneath the pointer fixed during wheel and pinch gestures. */
export function zoom(camera: Camera, size: Size, factor: number, anchor: XY): Camera {
  const { scale } = constrain({ ...camera, scale: camera.scale * factor }, size);
  const change = 1 / camera.scale - 1 / scale;
  return constrain(
    {
      scale,
      x: camera.x + (anchor.x - size.width / 2) * change,
      y: camera.y + (anchor.y - size.height / 2) * change,
    },
    size,
  );
}
