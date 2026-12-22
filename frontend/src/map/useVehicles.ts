import { FRESH_MS, type TrackedVehicle, type TransitIndex } from "@aayo/transit";
import { type RefObject, useLayoutEffect, useMemo, useRef } from "react";
import { type Clock, serverNow } from "../clock";
import {
  freeMotions,
  type pinLabels,
  place,
  type SymbolPoint,
  type Viewport,
  visible,
} from "./markers";
import { demoAt, demoMotion, observedMotion, turns } from "./motion";
import { type Camera, screen, type XY } from "./viewport";

type Last = {
  view: Camera;
  size: Viewport;
  index: TransitIndex;
  units: Map<string, TrackedVehicle>;
};

type Props = {
  container: RefObject<HTMLDivElement | null>;
  clock?: Clock;
  animate: boolean;
  dragging: boolean;
  enabled: boolean;
  index: TransitIndex;
  vehicles: TrackedVehicle[];
  vehicle?: TrackedVehicle;
  view: Camera;
  size: Viewport;
  pins: XY[];
  captions: ReturnType<typeof pinLabels>;
  symbols: SymbolPoint[];
};

/** Layout and animate on data or camera changes, without advancing React
 * or painting the street canvas on every frame. */
export function useVehicles({
  container,
  clock,
  animate,
  dragging,
  enabled,
  index,
  vehicles,
  vehicle,
  view,
  size,
  pins,
  captions,
  symbols,
}: Props) {
  const last = useRef<Last | undefined>(undefined);
  const layout = useMemo(() => {
    const now = clock ? serverNow(clock) : 0;
    const previous = last.current;
    const stable =
      previous &&
      previous.size === size &&
      previous.index === index &&
      previous.view.scale === view.scale &&
      previous.view.x === view.x &&
      previous.view.y === view.y;
    const smooth = animate && clock && !dragging;
    function position(unit: TrackedVehicle) {
      if (!index.demo || !unit.simulated || !clock) return unit;
      const line = index.lines.get(unit.routeId);
      return line ? demoAt(line, unit, now) : unit;
    }
    function motion(unit: TrackedVehicle) {
      if (!smooth || now - unit.recordedAt > FRESH_MS) return;
      const line = index.lines.get(unit.routeId);
      if (!line) return;
      if (index.demo && unit.simulated && !unit.unscheduled)
        return demoMotion(line, unit, now, view, size);
      const before = stable && previous.units.get(unit.id);
      if (before) return observedMotion(line, before, unit, view, size);
    }
    const selected = vehicle && position(vehicle);
    // Even at the maximum catalogue speed a simulator can cover only
    // 334 metres before its display estimate expires.
    const local = enabled
      ? vehicles
          .filter(
            (v) =>
              v.id !== vehicle?.id && visible(screen(v.point, view, size), size, -340 * view.scale),
          )
          .map(position)
      : [];
    const result = place(
      local,
      view,
      size,
      pins,
      captions,
      symbols,
      selected,
      selected && motion(selected),
    );
    const { movements, reserved } = freeMotions(
      result.markers,
      result.occupied,
      (unit) => (unit === selected ? undefined : motion(unit)),
      size,
    );
    return { ...result, occupied: reserved, movements };
  }, [
    clock,
    animate,
    dragging,
    enabled,
    index,
    vehicles,
    vehicle,
    view,
    size,
    pins,
    captions,
    symbols,
  ]);
  useLayoutEffect(() => {
    last.current = {
      view,
      size,
      index,
      units: new Map(layout.markers.filter((m) => !m.anchor).map((m) => [m.vehicle.id, m.vehicle])),
    };
    if (!layout.movements.size) return;
    const animations: Animation[] = [];
    for (const button of container.current?.querySelectorAll<HTMLElement>("[data-vehicle]") ?? []) {
      const move = layout.movements.get(button.dataset.vehicle ?? "");
      if (!move) continue;
      const frames = move.frames.map(({ x, y, offset }) => ({
        transform: `translate(${x}px,${y}px)`,
        offset,
      }));
      const options = { duration: move.duration, fill: "forwards" } as const;
      animations.push(button.animate(frames, options));
      if (button.dataset.vehicle === vehicle?.id && vehicle?.simulated && move.frames.length > 2) {
        const arrow = button.querySelector(".vehicle-arrow");
        if (arrow) animations.push(arrow.animate(turns(move.frames), options));
      }
    }
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [layout, container, view, size, index, vehicle]);
  return layout;
}
