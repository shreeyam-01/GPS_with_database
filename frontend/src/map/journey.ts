import { along, type DirectRoute, type Leg, metres, type Point } from "@aayo/transit";
import { pinLabels, type Viewport } from "./markers";
import { type Camera, fit, screen } from "./viewport";

export function linePortion({ line, from, to }: Pick<Leg, "line" | "from" | "to">) {
  // The API decodes stops and geometry as separate coordinate arrays.
  const vertex = (id: string) => line.vertices.indexOf(line.offsets[line.route.stops.indexOf(id)]);
  const a = vertex(from.id);
  const b = vertex(to.id);
  return { line, points: line.route.shape.slice(Math.min(a, b), Math.max(a, b) + 1) };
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
