import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { type Camera, constrain, type Size, type XY, zoom } from "./viewport";

function center(pointers: Map<number, XY>) {
  const [a, b] = pointers.values();
  if (!b) return { ...a, gap: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
}

const touchEvents = ["touchmove", "touchend", "touchcancel"];

export function usePreventClickAfterDrag() {
  const moved = useRef(false);
  const onTouch = useCallback(function handle(event: Event) {
    if (event.target !== event.currentTarget) return;
    // WebView may start a fling despite touch-action: none and consume
    // the next tap to stop it. Cancel native motion once we own the drag.
    if (moved.current && event.cancelable) event.preventDefault();
    if (event.type === "touchmove" || (event as TouchEvent).targetTouches?.length) return;
    for (const type of touchEvents) event.currentTarget?.removeEventListener(type, handle);
  }, []);
  return {
    moved,
    onTouchStart: (event: React.TouchEvent) => {
      // A pan can remove a pin before touchend bubbles to the map.
      for (const type of touchEvents) {
        event.target.addEventListener(type, onTouch, { passive: false });
      }
    },
    onClickCapture: (event: React.MouseEvent) => {
      // Keyboard activation has no preceding pointerdown to reset the flag.
      if (moved.current && event.detail > 0) {
        event.stopPropagation();
        event.preventDefault();
      }
      moved.current = false;
    },
  };
}

export function useGestures(size: Size, change: (fn: (view: Camera) => Camera) => void) {
  const surface = useRef<HTMLDivElement>(null);
  const points = useRef(new Map<number, XY>());
  const { moved, ...dragEvents } = usePreventClickAfterDrag();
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

  useEffect(() => {
    // A GPS update can remove the button holding pointer capture. A release
    // over another control then bypasses the map's own pointerup handler.
    const finishOutside = (event: globalThis.PointerEvent) => {
      if (!points.current.delete(event.pointerId)) return;
      moved.current = true;
      if (points.current.size === 0) setDragging(false);
    };
    window.addEventListener("pointerup", finishOutside);
    window.addEventListener("pointercancel", finishOutside);
    return () => {
      window.removeEventListener("pointerup", finishOutside);
      window.removeEventListener("pointercancel", finishOutside);
    };
  }, [moved]);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (points.current.size >= 2) return;
    if (points.current.size === 0) moved.current = false;
    else moved.current = true;
    const target = (event.target as Element).closest("button") ?? event.currentTarget;
    target.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, pos(event));
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const previous = points.current.get(event.pointerId);
    if (!previous) return;
    const point = pos(event);
    if (point.x === previous.x && point.y === previous.y) return;
    const before = center(points.current);
    if (!moved.current && Math.hypot(point.x - before.x, point.y - before.y) < 5) return;
    if (event.type === "pointermove") {
      if (!event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    moved.current = true;
    points.current.set(event.pointerId, point);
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
    if (event.type === "lostpointercapture" && event.target !== event.currentTarget) return;
    // WebView may skip the last pointermove. Only a real release supplies
    // a final position; cancellation and capture loss just retire the pointer.
    if (event.type === "pointerup") move(event);
    points.current.delete(event.pointerId);
    if (points.current.size === 0) setDragging(false);
  };
  return {
    ...dragEvents,
    ref: surface,
    dragging,
    onPointerDown: down,
    onPointerMove: move,
    onLostPointerCapture: up,
    onPointerCancel: up,
    onPointerUp: up,
  };
}
