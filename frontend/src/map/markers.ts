import type { Stop, TrackedVehicle } from "@aayo/transit";
import type { Motion } from "./motion";
import { type Camera, type Size, screen, type XY } from "./viewport";

// Centre and half-extents in CSS pixels. Only vehicle transforms round to
// whole pixels, so reserve 20px for their 19px radius. Other edges can meet.
export type Box = XY & { w: number; h: number };
export type Viewport = Size & { controls: Box[] };
export type SymbolPoint = { stop: Stop; xy: XY };

export function visible({ x, y }: XY, size: Size, margin: number) {
  return x >= margin && x <= size.width - margin && y >= margin && y <= size.height - margin;
}

function square({ x, y }: XY, radius: number): Box {
  return { x, y, w: radius, h: radius };
}

function clear({ x, y, w, h }: Box, boxes: Box[], self?: Box) {
  return !boxes.some(
    (b) => b !== self && Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < b.h + h,
  );
}

type Caption = Box & { below: boolean };

// A terminal's name can sit on either side vertically. Move the text within
// the available row, keeping its pointer attached to the geographic point.
function caption(pin: XY, width: number, below: boolean, size: Viewport, occupied: Box[]) {
  const y = pin.y + (below ? 34 : -34);
  const h = 18;
  if (y - h < 0 || y + h > size.height) return;
  let left = 5;
  let right = size.width - 5;
  for (const box of occupied) {
    if (Math.abs(box.y - y) >= box.h + h + 3) continue;
    if (box.x < pin.x) left = Math.max(left, box.x + box.w + 4);
    else right = Math.min(right, box.x - box.w - 4);
  }
  if (pin.x < left || pin.x > right || right - left < 44) return;
  const w = Math.min(width, right - left) / 2;
  const x = Math.max(left + w, Math.min(pin.x, right - w));
  return { x, y, w, h, below };
}

/** There are at most two selected stops. Try placing either name first so
 * a long name can use the space left by a short one on a narrow screen. */
export function pinLabels(pins: XY[], widths: number[], size: Viewport) {
  const obstacles = [...size.controls, ...pins.map((p) => square(p, 12))];
  const options = (i: number, other?: Caption) => {
    if (!pins[i]) return [undefined];
    const occupied = other ? [...obstacles, other] : obstacles;
    return [false, true].map((below) => caption(pins[i], widths[i] ?? 180, below, size, occupied));
  };
  const cost = (label: Caption | undefined, i: number) => {
    if (!label) return 10_000;
    // Prefer a complete name outside the corridor, leaving the route visible.
    const clipped = (widths[i] ?? 180) - label.w * 2;
    const lower = pins.length === 2 && pins[i].y > pins[1 - i].y + 34;
    return clipped * 10 + Math.abs(pins[i].x - label.x) + Number(label.below !== lower);
  };
  let best: (Caption | undefined)[] = [];
  let bestCost = Infinity;
  for (const i of pins.keys()) {
    for (const first of options(i)) {
      for (const second of options(1 - i, first)) {
        const score = cost(first, i) + cost(second, 1 - i);
        if (score >= bestCost) continue;
        bestCost = score;
        best = i === 0 ? [first, second] : [second, first];
      }
    }
  }
  return best.slice(0, pins.length);
}

type Marker = {
  vehicle: TrackedVehicle;
  box: Box;
  anchor?: XY;
  tag?: "above" | "below";
  motion?: Motion;
};

function swept({ frames }: Motion) {
  const x = frames.map((f) => f.x);
  const y = frames.map((f) => f.y);
  const left = Math.min(...x);
  const top = Math.min(...y);
  const width = Math.max(...x) - left;
  const height = Math.max(...y) - top;
  return { x: left + width / 2, y: top + height / 2, w: 20 + width / 2, h: 20 + height / 2 };
}

/** A stop can become clickable the moment a bus departs. Only animate if the
 * entire area swept by the button is free, including other vehicles in motion. */
export function freeMotions(
  markers: Marker[],
  occupied: Box[],
  plan: (unit: TrackedVehicle) => Motion | undefined,
  size: Size,
) {
  const movements = new Map<string, Motion>();
  const reserved = [...occupied];
  for (const { vehicle, box, anchor, tag, motion } of markers) {
    // A followed vehicle and its name have priority over other targets.
    if (motion) {
      movements.set(vehicle.id, motion);
      continue;
    }
    if (anchor || tag) continue;
    const move = plan(vehicle);
    if (!move) continue;
    const path = swept(move);
    if (!inside(path, size) || !clear(path, reserved, box)) continue;
    reserved.push(path);
    movements.set(vehicle.id, move);
  }
  // Stop captions and street labels are placed after this pass. They must
  // avoid the entire movement of every bus, including unselected vehicles.
  return { movements, reserved };
}

function inside({ x, y, w, h }: Box, size: Size) {
  return x >= w && y >= h && x + w <= size.width && y + h <= size.height;
}

function vehicleTag({ x, y, w, h }: Box, size: Size, occupied: Box[]) {
  for (const side of ["below", "above"] as const) {
    const box = { x, y: y + (side === "below" ? 49 : -49), w: 96 + w - 20, h: 17 + h - 20 };
    if (x < box.w || x > size.width - box.w || box.y < box.h || box.y > size.height - box.h)
      continue;
    if (!clear(box, occupied)) continue;
    occupied.push(box);
    return side;
  }
}

// Move only the transparent hit area. Even the largest 12px stop dot must
// fit entirely inside its 24px button, at the original map coordinate.
const offsets = [
  [0, 0],
  [6, 0],
  [-6, 0],
  [0, 6],
  [0, -6],
  [4, 4],
  [4, -4],
  [-4, 4],
  [-4, -4],
];

/** Reserve the toolbars and selected pins first, then the visible fleet.
 * Leave the route dots in place even where a separate button won't fit. */
export function place(
  vehicles: TrackedVehicle[],
  view: Camera,
  size: Viewport,
  pins: XY[],
  labels: (Caption | undefined)[],
  stops: SymbolPoint[],
  selected?: TrackedVehicle,
  priority?: Motion,
) {
  const occupied = [...size.controls];
  // Panning can put a selected point behind a control. Keep its dot on
  // the map without leaving a covered button in the keyboard tab order.
  const pinButtons = pins.map((pin, i) => {
    const dot = square(pin, 12);
    const available = visible(pin, size, 13) && clear(dot, occupied);
    occupied.push(dot);
    if (available && labels[i]) occupied.push(labels[i]);
    return available;
  });
  const stopButtons = new Map<Stop, XY>();
  function addStop({ stop, xy }: SymbolPoint) {
    for (const [dx, dy] of offsets) {
      const button = square({ x: xy.x + dx, y: xy.y + dy }, 12);
      if (!visible(button, size, 13) || !clear(button, occupied)) continue;
      occupied.push(button);
      stopButtons.set(stop, button);
      return true;
    }
    return false;
  }
  const markers: Marker[] = [];
  const gap = size.width < 600 ? 62 : 75;
  const candidates = selected ? [selected, ...vehicles] : vehicles;
  let hidden: { vehicle: TrackedVehicle; xy: XY } | undefined;
  for (const vehicle of candidates) {
    const xy = screen(vehicle.point, view, size);
    if (!visible(xy, size, 21)) continue;
    const box = square(xy, 20);
    if (!clear(box, occupied)) {
      if (pins.length && !markers.length) hidden ??= { vehicle, xy };
      continue;
    }
    if (
      markers.some(({ box: p }) => Math.abs(xy.x - p.x) < gap && Math.abs(xy.y - p.y) < gap * 0.8)
    )
      continue;
    const trail = vehicle === selected && priority ? swept(priority) : undefined;
    const moving = trail && clear(trail, occupied) && inside(trail, size);
    const reserved = moving ? trail : box;
    const tag = vehicle === selected ? vehicleTag(reserved, size, occupied) : undefined;
    markers.push({ vehicle, box, tag, motion: moving ? priority : undefined });
    occupied.push(reserved);
    // On short corridors, keep room for one intermediate stop or transfer
    // before additional vehicles fill the gap between the terminals.
    if (markers.length === 1 && pins.length === 2) stops.some(addStop);
    if (markers.length >= 48) break;
  }
  // At a busy stop the pin and name can cover every nearby vehicle.
  // Offset just one symbol in that case and tether it to its actual fix.
  if (!markers.length && hidden) {
    const { vehicle, xy: anchor } = hidden;
    let nearest: XY | undefined;
    let distance = Infinity;
    for (const dx of [0, 40, -40, 80, -80, 120, -120]) {
      for (const dy of [0, 40, -40, 80, -80]) {
        const xy = {
          x: anchor.x + dx,
          y: Math.max(21, Math.min(size.height - 21, anchor.y + dy)),
        };
        const squared = dx * dx + (xy.y - anchor.y) ** 2;
        if (squared >= distance || !visible(xy, size, 21) || !clear(square(xy, 20), occupied))
          continue;
        nearest = xy;
        distance = squared;
      }
    }
    if (nearest) {
      const box = square(nearest, 20);
      markers.push({ vehicle, box, anchor });
      occupied.push(box);
    }
  }
  for (const symbol of stops) if (!stopButtons.has(symbol.stop)) addStop(symbol);
  return { markers, pinButtons, stopButtons, occupied };
}
