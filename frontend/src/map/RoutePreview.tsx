import type { Point } from "@aayo/transit";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStreets } from "./useStreets";
import { fit, screen } from "./viewport";
import "./preview.css";

/** Fixed north-up inset. Frame a corridor, or show one operator-supplied bay. */
export function RoutePreview({
  shape,
  color,
  bay,
  label,
}: {
  shape: Point[];
  color: string;
  bay?: Point;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    resize.observe(ref.current);
    return () => resize.disconnect();
  }, []);
  const view = useMemo(() => {
    // Fit uses padding for interactive controls. This inset has only attribution.
    const padded = { width: size.width + 70, height: size.height + 60 };
    return fit(bay ? [bay] : shape, padded, bay ? 1.4 : 0.45);
  }, [shape, size, bay]);
  const streets = useStreets(view, size);
  const points = shape.map((p) => screen(p, view, size));
  const ends = bay ? [screen(bay, view, size)] : [points[0], points[points.length - 1]];
  return (
    <div className="route-preview" ref={ref}>
      <canvas ref={streets.ref} style={{ transform: streets.transform }} />
      <svg width="100%" height="100%" role="img" aria-label={label}>
        <title>{label}</title>
        <polyline
          points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
          stroke={color}
          strokeWidth="4"
          strokeLinejoin="round"
          fill="none"
        />
        {ends.map((p, i) => (
          <circle
            key={i ? "end" : "start"}
            cx={p.x}
            cy={p.y}
            r={bay ? 9 : 6}
            fill={i ? "#152439" : color}
            stroke="white"
            strokeWidth="3"
          />
        ))}
      </svg>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
    </div>
  );
}
