import { type PointerEvent, useEffect, useRef, useState } from "react";
import { type Camera, constrain, type Size, type XY, zoom } from "./viewport";

function center(pointers: Map<number, XY>) {
  const [a, b] = pointers.values();
  if (!b) return { ...a, gap: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
}

export function useGestures(size: Size, change: (fn: (view: Camera) => Camera) => void) {
  const surface = useRef<HTMLDivElement>(null);
  const points = useRef(new Map<number, XY>());
  const [dragging, setDragging] = useState(false);
  const pos = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = Math.exp(
        -Math.min(150, Math.max(-150, event.deltaY)) * (event.ctrlKey ? 0.012 : 0.0025),
      );
      change((view) =>
        zoom(view, size, factor, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [change, size]);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("a,button,input")) return;
    if (points.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, pos(event));
    setDragging(true);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!points.current.has(event.pointerId)) return;
    const before = center(points.current);
    points.current.set(event.pointerId, pos(event));
    const after = center(points.current);
    change((view) => {
      const moved = {
        ...view,
        x: view.x - (after.x - before.x) / view.scale,
        y: view.y - (after.y - before.y) / view.scale,
      };
      return before.gap > 1 && after.gap > 1
        ? zoom(moved, size, after.gap / before.gap, after)
        : constrain(moved, size);
    });
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    points.current.delete(event.pointerId);
    if (points.current.size === 0) setDragging(false);
  };
  return {
    ref: surface,
    dragging,
    onPointerDown: down,
    onPointerMove: move,
    onLostPointerCapture: up,
    onPointerCancel: up,
    onPointerUp: up,
  };
}
