import type { Point } from "@aayo/transit";
import { METRES_X, METRES_Y } from "@aayo/transit/geometry";

export type Size = { width: number; height: number; clearTop?: boolean };
export type Camera = { x: number; y: number; scale: number };
export type XY = { x: number; y: number };

const center: Point = [85.325, 27.7];
export function world([lon, lat]: Point): XY {
  return { x: (lon - center[0]) * METRES_X, y: (center[1] - lat) * METRES_Y };
}
export function coordinates({ x, y }: XY): Point {
  return [center[0] + x / METRES_X, center[1] - y / METRES_Y];
}
export function screen(point: Point, view: Camera, size: Size): XY {
  const { x, y } = world(point);
  return {
    x: (x - view.x) * view.scale + size.width / 2,
    y: (y - view.y) * view.scale + size.height / 2,
  };
}
const min = world([85.17, 27.83]);
const max = world([85.57, 27.54]);

/** The GPS service accepts a wider area than the locally drawn streets. */
export function inMap(point: Point) {
  const { x, y } = world(point);
  return x >= min.x && x <= max.x && y >= min.y && y <= max.y;
}

const clamp = (x: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(x, hi));

export function constrain(view: Camera, size: Size): Camera {
  const minScale = Math.min(0.15, size.width / (max.x - min.x), size.height / (max.y - min.y));
  const scale = clamp(view.scale, minScale, 1.5);
  const dx = size.width / (2 * scale);
  const dy = size.height / (2 * scale);
  return {
    x: clamp(view.x, min.x + dx, max.x - dx),
    y: clamp(view.y, min.y + dy, max.y - dy),
    scale,
  };
}

function bounds(points: Point[]) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const point of points) {
    const { x, y } = world(point);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, right, top, bottom };
}

/** Reserve a strip below the line for map attribution, even on a short preview. */
export function preview(
  shape: Point[],
  size: Size,
  bay?: Point,
  padding = 18,
  maxScale = bay ? 1.4 : 0.45,
): Camera {
  const { left, right, top, bottom } = bounds(bay ? [bay] : shape);
  const scale = Math.min(
    maxScale,
    Math.max(1, size.width - 2 * padding) / Math.max(1, right - left),
    Math.max(1, size.height - 24 - 2 * padding) / Math.max(1, bottom - top),
  );
  return { x: (left + right) / 2, y: (top + bottom) / 2 + 12 / scale, scale };
}

export function fit(
  points: Point[],
  size: Size & { minTop?: number },
  preferred = 0.17,
  labels = false,
): Camera {
  if (!points.length) return constrain({ x: 0, y: 0, scale: preferred }, size);
  const { left, right, top, bottom } = bounds(points);
  // Leave room for the right-hand tools and the 24px terminal buttons.
  const padding = size.width < 650 ? (labels ? 84 : 62) : 96;
  // The search bar or count covers the first 65 px. Pin labels sit 53 px above
  // their coordinates. Keep that headroom when fitting a line automatically.
  // On a short map with no search overlay, shift the route up to leave
  // room for the lower terminal's name above the 24px attribution link.
  const sideBySide = labels && size.clearTop && size.height < 350;
  const topInset = Math.max(
    size.minTop ?? 0,
    sideBySide ? 58 : labels ? (size.height < 350 ? 85 : 126) : padding,
  );
  const bottomInset = sideBySide ? 82 : labels ? clamp(size.height * 0.19, 55, 65) : padding;
  // Only raise the zoom ceiling for a selected path shorter than 150 screen
  // pixels. Keep the usual framing for longer routes and respect both insets.
  const shortPathScale = labels ? 150 / Math.max(right - left, bottom - top, 1) : 0;
  const scale = Math.min(
    Math.min(1.5, Math.max(preferred, shortPathScale)),
    Math.max(100, size.width - 2 * padding) / Math.max(right - left, 1),
    Math.max(labels ? 40 : 120, size.height - topInset - bottomInset) / Math.max(bottom - top, 1),
  );
  const y = (top + bottom) / 2 - (topInset - bottomInset) / (2 * scale);
  const fitted = { x: (left + right) / 2, y, scale };
  const view = constrain(fitted, size);
  // A corridor spanning the whole extract needs a wider frame than a
  // manually zoomed map, or a terminal can end up outside the viewport.
  if (labels && scale < view.scale) return fitted;
  if (labels || (points.length === 1 && inMap(points[0]))) {
    // At the extract boundary, prioritise the selected fix or route over
    // filling the viewport. Keep pins inside the control-free rectangle.
    const dx = Math.max(0, size.width / 2 - (labels ? padding : 100)) / view.scale;
    const above = Math.max(0, size.height / 2 - (labels ? topInset : 125)) / view.scale;
    const below = Math.max(0, size.height / 2 - (labels ? bottomInset : 125)) / view.scale;
    view.x = clamp(view.x, right - dx, left + dx);
    view.y = clamp(view.y, bottom - below, top + above);
  }
  return view;
}

export function scaleBar(scale: number, maxWidth = 85) {
  const value =
    [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]
      .filter((n) => n * scale <= maxWidth)
      .at(-1) ?? 10;
  return { label: value >= 1000 ? `${value / 1000} km` : `${value} m`, width: value * scale };
}

/** Keep the street beneath the pointer fixed during wheel and pinch gestures. */
export function zoom(camera: Camera, size: Size, factor: number, anchor: XY): Camera {
  const { scale } = constrain({ ...camera, scale: camera.scale * factor }, size);
  if (factor < 1 && scale >= camera.scale) return camera;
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
