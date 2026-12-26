import {
  along,
  DWELL_SECONDS,
  FRESH_MS,
  type Line,
  metres,
  SIM_STOP_EPSILON,
  scheduledUnit,
  type TrackedVehicle,
  TURN_SECONDS,
} from "@aayo/transit";
import { POLL_MS } from "../clock";
import { type Camera, fit, type Size, screen, type XY } from "./viewport";

// One simulator reporting interval plus one rider polling interval.
const horizon = 10_000 + POLL_MS;

function ahead(line: Line, distance: number, direction: number, tolerance: number) {
  if (direction === 1) return line.offsets.find((p) => p > distance + tolerance);
  return line.offsets.findLast((p) => p < distance - tolerance);
}

/** Only simulator units have a known speed, dwell and path between reports.
 * Keep the actual fix time; never feed a display position back into the planner. */
export function demoAt(line: Line, fix: TrackedVehicle, time: number): TrackedVehicle {
  if (
    !scheduledUnit(fix) ||
    fix.offRoute ||
    time <= fix.recordedAt ||
    time - fix.recordedAt > FRESH_MS
  )
    return fix;
  // A late poll must not rewind a fresh vehicle to its last reported stop.
  const now = Math.min(time, fix.recordedAt + horizon);
  const { direction } = fix;
  const speed = line.route.speed;
  let distance = fix.distance;
  const start = fix.speed > 0 ? fix.recordedAt : fix.departAt;
  if (start === undefined || now <= start) return fix;
  let leave = start;
  let moving = true;
  while (true) {
    const next = ahead(line, distance, direction, SIM_STOP_EPSILON);
    if (next === undefined) return fix;
    const arrival = leave + (Math.abs(next - distance) * 3600) / speed;
    if (now < arrival) {
      distance += (direction * (now - leave) * speed) / 3600;
      break;
    }
    distance = next;
    const terminal = next === 0 || next === line.length;
    leave = arrival + (terminal ? TURN_SECONDS : DWELL_SECONDS) * 1000;
    if (terminal || now < leave) {
      moving = false;
      break;
    }
  }
  const { point, heading } = along(line, distance);
  return {
    ...fix,
    point,
    heading: (heading + (direction === -1 ? 180 : 0)) % 360,
    speed: moving ? speed : 0,
    distance,
    departAt: moving ? undefined : leave,
  };
}

export type Frame = XY & { offset: number };
export type Motion = { frames: Frame[]; duration: number };

/** Rotate at each bend. Skip time spent standing still at either end. */
export function turns(frames: Frame[]) {
  const result = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (a.x === b.x && a.y === b.y) continue;
    const bearing = Math.atan2(b.x - a.x, a.y - b.y);
    result.push({
      transform: `rotate(${bearing}rad)`,
      offset: result.length ? a.offset : 0,
      easing: "step-end",
    });
  }
  if (result.length) result.push({ ...result[result.length - 1], offset: 1 });
  return result;
}

/** Trace each bend between the two distances. The first and last offsets
 * can include time stationary at a stop. All distances follow the line. */
function trace(
  line: Line,
  from: TrackedVehicle,
  to: TrackedVehicle,
  view: Camera,
  size: Size,
  start: number,
  end: number,
  duration: number,
): Motion | undefined {
  const span = to.distance - from.distance;
  if (Math.abs(span) < 0.01 || end <= start) return;
  const first = screen(from.point, view, size);
  const last = screen(to.point, view, size);
  const frames: Frame[] = [{ ...first, offset: 0 }];
  if (start > 0) frames.push({ ...first, offset: start });
  const step = Math.sign(span);
  for (
    let i = step > 0 ? 0 : line.vertices.length - 1;
    i >= 0 && i < line.vertices.length;
    i += step
  ) {
    const progress = (line.vertices[i] - from.distance) / span;
    if (progress <= 0) continue;
    if (progress >= 1) break;
    frames.push({
      ...screen(line.route.shape[i], view, size),
      offset: start + progress * (end - start),
    });
  }
  frames.push({ ...last, offset: end });
  if (end < 1) frames.push({ ...last, offset: 1 });
  return { frames, duration };
}

/** Each motion ends before a second dwell is possible. */
export function demoMotion(
  line: Line,
  unit: TrackedVehicle,
  now: number,
  view: Camera,
  size: Size,
) {
  const until = Math.min(now + POLL_MS, unit.recordedAt + horizon);
  if (!scheduledUnit(unit) || unit.offRoute || until <= now || now < unit.recordedAt) return;
  const leave = unit.speed ? now : Math.max(now, unit.departAt ?? until);
  if (leave >= until) return;
  // An interpolated position can be arbitrarily close to the next stop.
  // Only a stationary fix needs the rounding allowance to leave its stop.
  const next = ahead(line, unit.distance, unit.direction, unit.speed ? 0 : SIM_STOP_EPSILON);
  if (next === undefined) return;
  const arrival = leave + (Math.abs(next - unit.distance) * 3600) / line.route.speed;
  const finish = Math.min(arrival, until);
  const distance = unit.distance + (unit.direction * (finish - leave) * line.route.speed) / 3600;
  const to = { ...unit, distance, point: along(line, distance).point };
  return trace(
    line,
    unit,
    to,
    view,
    size,
    (leave - now) / POLL_MS,
    (finish - now) / POLL_MS,
    POLL_MS,
  );
}

/** Real GPS: animate only between two confirmed, nearby readings. A jump,
 * detour, signal gap or turn at the terminal should update immediately. */
export function observedMotion(
  line: Line,
  from: TrackedVehicle,
  to: TrackedVehicle,
  view: Camera,
  size: Size,
) {
  const elapsed = to.recordedAt - from.recordedAt;
  if (
    scheduledUnit(from) ||
    scheduledUnit(to) ||
    from.offRoute ||
    to.offRoute ||
    from.id !== to.id ||
    from.routeId !== to.routeId ||
    from.direction !== to.direction ||
    elapsed <= 0 ||
    elapsed > 20_000 ||
    (to.distance - from.distance) * from.direction <= 0 ||
    Math.abs(to.distance - from.distance) > 20 + (elapsed * 140) / 3600 ||
    metres(from.point, along(line, from.distance).point) > 15 ||
    metres(to.point, along(line, to.distance).point) > 15
  )
    return;
  return trace(line, from, to, view, size, 0, 1, Math.min(1800, elapsed * 0.4));
}

/** Keep the street still while a vehicle crosses the middle of the map.
 * The user can always override this framing by panning or zooming. */
export function follow(unit: TrackedVehicle, size: Size, previous?: Camera) {
  if (previous) {
    const { x, y } = screen(unit.point, previous, size);
    if (
      Math.abs(x - size.width / 2) < Math.min(size.width * 0.22, size.width / 2 - 110) &&
      Math.abs(y - size.height / 2) < Math.min(size.height * 0.24, size.height / 2 - 95)
    )
      return previous;
  }
  return fit([unit.point], size, 0.52);
}
