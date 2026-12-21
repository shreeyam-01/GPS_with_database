import type { Point } from "@aayo/transit";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStreets } from "./useStreets";
import { preview, type Size, screen, type XY } from "./viewport";
import "./preview.css";

/** Fixed north-up street inset, with space for map attribution. */
export function MapPreview({
  shape,
  bay,
  padding,
  label,
  children,
}: {
  shape: Point[];
  bay?: Point;
  padding?: number;
  label: string;
  children: (project: (point: Point) => XY, size: Size) => ReactNode;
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
  const view = useMemo(() => preview(shape, size, bay, padding), [shape, size, bay, padding]);
  const streets = useStreets(view, size);
  return (
    <div className="route-preview" ref={ref}>
      <canvas ref={streets.ref} style={{ transform: streets.transform }} />
      <svg width="100%" height="100%" role="img" aria-label={label}>
        <title>{label}</title>
        {children((p) => screen(p, view, size), size)}
      </svg>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
    </div>
  );
}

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
  const ends = bay ? [bay] : [shape[0], shape[shape.length - 1]];
  return (
    <MapPreview shape={shape} bay={bay} label={label}>
      {(project) => (
        <>
          <polyline
            points={shape
              .map(project)
              .map(({ x, y }) => `${x},${y}`)
              .join(" ")}
            stroke={color}
            strokeWidth="4"
            strokeLinejoin="round"
            fill="none"
          />
          {ends.map(project).map((p, i) => (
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
        </>
      )}
    </MapPreview>
  );
}
