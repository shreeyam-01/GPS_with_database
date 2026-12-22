import { along, type DirectRoute, type Leg, metres, type Point } from "@aayo/transit";
import { type Box, pinLabels, type Viewport, visible } from "./markers";
import { type Camera, fit, screen } from "./viewport";

export function linePortion({ line, from, to }: Pick<Leg, "line" | "from" | "to">) {
  // The API decodes stops and geometry as separate coordinate arrays.
  const a = line.route.stops.indexOf(from.id);
  const b = line.route.stops.indexOf(to.id);
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  const vertex = (i: number) => line.vertices.indexOf(line.offsets[i]);
  return {
    line,
    points: line.route.shape.slice(vertex(start), vertex(end) + 1),
    stops: line.stops.slice(start, end + 1),
  };
}

/** Avoid painting a place name over the road into a change. Group adjacent
 * vertices on the same few pixels at overview scale. */
export function pathBoxes(paths: { points: Point[] }[], view: Camera, size: Viewport) {
  const boxes: Box[] = [];
  for (const { points } of paths) {
    for (const point of points) {
      const xy = screen(point, view, size);
      if (!visible(xy, size, -8)) continue;
      const last = boxes.at(-1);
      if (last && Math.abs(xy.x - last.x) < 6 && Math.abs(xy.y - last.y) < 6) continue;
      boxes.push({ ...xy, w: 8, h: 8 });
    }
  }
  return boxes;
}

/** Include the roads approaching the boarding stop without moving the camera
 * on every report. On short phones, prioritise both stop names over extra road. */
export function fitDirect(
  points: Point[],
  services: DirectRoute[],
  size: Viewport,
  widths: number[],
) {
  const { from, to } = services[0];
  const approach = Math.min(1000, metres(from.point, to.point));
  let best: Camera | undefined;
  let loss = Infinity;
  function consider(view: Camera) {
    const a = screen(from.point, view, size);
    const b = screen(to.point, view, size);
    if (Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 52) return;
    const labels = pinLabels([a, b], widths, size);
    const clipped = labels.reduce(
      (sum, label, i) => sum + (label ? (widths[i] ?? 180) - label.w * 2 : 1000),
      0,
    );
    if (clipped < loss) {
      best = view;
      loss = clipped;
    }
  }
  for (const distance of [approach, approach / 2]) {
    const incoming = services.map(({ line, direction }) => {
      const at = line.offsets[line.route.stops.indexOf(from.id)];
      return along(line, at - direction * distance).point;
    });
    consider(fit([...points, ...incoming], size, 0.36, true));
    if (!loss && best) return best;
  }
  const ride = fit(points, size, 0.36, true);
  consider(ride);
  // Two captions may not fit between the pins. Leave space for a name
  // above the upper pin, clear of the search field.
  if (loss && !size.clearTop && size.height < 350)
    consider(fit(points, { ...size, minTop: 115 }, 0.36, true));
  return best ?? ride;
}
