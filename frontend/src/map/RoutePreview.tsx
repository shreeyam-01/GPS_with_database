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
  maxScale,
  label,
  children,
}: {
  shape: Point[];
  bay?: Point;
  padding?: number;
  maxScale?: number;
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
  const view = useMemo(
    () => preview(shape, size, bay, padding, maxScale),
    [shape, size, bay, padding, maxScale],
  );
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
  walking,
}: {
  shape: Point[];
  color: string;
  bay?: Point;
  label: string;
  walking?: boolean;
}) {
  const ends = bay ? [bay] : [shape[0], shape[shape.length - 1]];
  return (
    <MapPreview shape={shape} bay={bay} label={label} maxScale={walking ? 1.5 : undefined}>
      {(project) => (
        <>
          <polyline
            points={(walking ? shape.slice(1, -1) : shape)
              .map(project)
              .map(({ x, y }) => `${x},${y}`)
              .join(" ")}
            stroke={color}
            strokeWidth="4"
            strokeLinejoin="round"
            fill="none"
          />
          {walking &&
            [shape.slice(0, 2), shape.slice(-2)].map((pair, i) => (
              <polyline
                key={i ? "exit" : "entry"}
                points={pair
                  .map(project)
                  .map(({ x, y }) => `${x},${y}`)
                  .join(" ")}
                fill="none"
                stroke={color}
                strokeWidth="3"
                strokeDasharray="2 4"
                strokeLinecap="round"
              />
            ))}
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
