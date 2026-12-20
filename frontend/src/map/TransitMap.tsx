import type { Journey, Line, Point, Stop, TrackedVehicle } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { BusFront, Check, Crosshair, Focus, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { loadGeography, paintBase, path, setup } from "./geography";
import { useGestures } from "./gestures";
import { type Camera, constrain, fit, type Size, screen, type XY, zoom } from "./viewport";
import "./map.css";

type Props = {
  lines: Line[];
  vehicles: TrackedVehicle[];
  stop?: Stop;
  line?: Line;
  vehicle?: TrackedVehicle;
  journey?: Journey;
  origin?: Stop;
  destination?: Stop;
  location?: Point;
  focusKey: string;
  onStop: (stop: Stop) => void;
  onVehicle: (vehicle: TrackedVehicle) => void;
  onLocate: () => void;
};

function linePortion(journey: Journey) {
  return journey.legs.map((leg) => {
    const { route } = leg.line;
    const start = route.shape.indexOf(leg.from.point);
    // The API decodes stops and geometry as separate coordinate arrays.
    const vertex = (stop: Stop) =>
      leg.line.vertices.indexOf(leg.line.offsets[route.stops.indexOf(stop.id)]);
    const from = start < 0 ? vertex(leg.from) : start;
    const to = vertex(leg.to);
    return {
      line: leg.line,
      points: route.shape.slice(Math.min(from, to), Math.max(from, to) + 1),
    };
  });
}

function visible({ x, y }: XY, size: Size, margin: number) {
  return x >= margin && x <= size.width - margin && y >= margin && y <= size.height - margin;
}

/** Rank the selected unit first, then keep symbols separated while zoomed out. */
function place(
  vehicles: TrackedVehicle[],
  view: Camera,
  size: Size,
  station: XY | undefined,
  selected?: TrackedVehicle,
) {
  const symbols: { vehicle: TrackedVehicle; xy: XY }[] = [];
  const gap = size.width < 600 ? 53 : 67;
  const candidates = selected ? [selected, ...vehicles] : vehicles;
  for (const vehicle of candidates) {
    const xy = screen(vehicle.point, view, size);
    if (!visible(xy, size, 8)) continue;
    if (
      vehicle !== selected &&
      station &&
      Math.abs(xy.x - station.x) < 85 &&
      xy.y - station.y < 30 &&
      xy.y - station.y > -82
    )
      continue;
    if (
      symbols.some(
        (other) => Math.abs(xy.x - other.xy.x) < gap && Math.abs(xy.y - other.xy.y) < gap * 0.8,
      )
    )
      continue;
    symbols.push({ vehicle, xy });
    if (symbols.length >= 48) break;
  }
  return symbols;
}

/** The street layer is independent of GPS refreshes and is reused between gestures. */
const Streets = memo(function Streets({ view, size }: { view: Camera; size: Size }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { data, isError } = useQuery({
    queryKey: ["geography"],
    queryFn: loadGeography,
    staleTime: Infinity,
    structuralSharing: false,
  });
  const { t } = useLanguage();
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !data) return;
    const handle = requestAnimationFrame(() => paintBase(canvas, size, view, data));
    return () => cancelAnimationFrame(handle);
  }, [data, size, view]);
  return (
    <>
      <canvas ref={ref} />
      {isError && (
        <div className="map-error" role="status">
          {t("Streets unavailable · route view only", "सडक नक्सा लोड हुन सकेन")}
        </div>
      )}
    </>
  );
});

function useViewport() {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  return { size, container };
}

export function TransitMap(props: Props) {
  const {
    stop,
    line,
    vehicle,
    location,
    journey,
    origin,
    destination,
    onStop,
    onVehicle,
    onLocate,
    focusKey,
    vehicles,
    lines,
  } = props;
  const { name, t } = useLanguage();
  const { index } = useNetwork();
  const { size, container } = useViewport();
  const [custom, setCustom] = useState<{ key: string; view: Camera } | null>(null);
  const [layers, setLayers] = useState({ vehicles: true, stops: true, routes: true });
  const [open, setOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const paths = useMemo(() => {
    if (journey) return linePortion(journey);
    return (line ? [line] : lines).map((item) => ({ line: item, points: item.route.shape }));
  }, [journey, line, lines]);
  const auto = useMemo(() => {
    if (vehicle) return fit([vehicle.point], size, 0.28);
    if (line || journey)
      return fit(
        paths.flatMap((p) => p.points),
        size,
        0.36,
      );
    if (stop) return fit([stop.point], size, size.width < 640 ? 0.118 : 0.136);
    if (origin || destination)
      return fit(
        [origin, destination].flatMap((s) => (s ? [s.point] : [])),
        size,
      );
    return fit(
      paths.flatMap((p) => p.points),
      size,
    );
  }, [vehicle, line, journey, origin, destination, stop, size, paths]);
  const view = useMemo(
    () => (custom?.key === focusKey ? constrain(custom.view, size) : auto),
    [auto, custom, size, focusKey],
  );
  const latest = useRef(view);
  latest.current = view;
  const change = useCallback(
    (fn: (view: Camera) => Camera) => {
      const previous = latest.current;
      setCustom((old) => ({
        key: focusKey,
        view: fn(old?.key === focusKey ? old.view : previous),
      }));
    },
    [focusKey],
  );
  const { dragging, ...gestures } = useGestures(size, change);
  const overlay = useRef<HTMLCanvasElement>(null);
  const selected = Boolean(line || journey);
  const stops = useMemo(() => {
    if (journey) return [journey.legs[0].from, ...journey.legs.map((leg) => leg.to)];
    if (line) return line.stops;
    return [...new Set(lines.flatMap((l) => l.stops))];
  }, [line, lines, journey]);
  const shapes = useMemo(
    () => paths.map(({ line, points }) => ({ shape: path([points]), color: line.route.color })),
    [paths],
  );
  useLayoutEffect(() => {
    if (!overlay.current) return;
    const ctx = setup(overlay.current, size, view);
    if (!ctx) return;
    if (layers.routes) {
      for (const { shape, color } of shapes) {
        ctx.globalAlpha = selected ? 1 : 0.48;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = (selected ? 8 : 4.8) / view.scale;
        ctx.stroke(shape);
        ctx.strokeStyle = color;
        ctx.lineWidth = (selected ? 5 : 2.6) / view.scale;
        ctx.stroke(shape);
      }
    }
    if (layers.stops) {
      ctx.globalAlpha = 1;
      for (const s of stops) {
        const xy = screen(s.point, view, size);
        if (!visible(xy, size, 0)) continue;
        ctx.beginPath();
        ctx.arc(
          (xy.x - size.width / 2) / view.scale + view.x,
          (xy.y - size.height / 2) / view.scale + view.y,
          (selected ? 4.6 : 3.6) / view.scale,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.strokeStyle = line?.route.color ?? "#536783";
        ctx.lineWidth = (selected ? 2.5 : 1.6) / view.scale;
        ctx.stroke();
      }
    }
  }, [shapes, selected, line, view, size, stops, layers.routes, layers.stops]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!controls.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const zoomBy = (factor: number) =>
    change((v) => zoom(v, size, factor, { x: size.width / 2, y: size.height / 2 }));
  const station = stop && !line ? screen(stop.point, view, size) : undefined;
  const marked =
    line && !vehicle
      ? [line.stops[0], line.stops[line.stops.length - 1]]
      : stop && !line
        ? [stop]
        : [origin, destination].filter((s): s is Stop => Boolean(s));
  const markers = layers.vehicles ? place(vehicles, view, size, station, vehicle) : [];
  const here = location && screen(location, view, size);
  const allowStop = (s: Stop, xy: XY) =>
    !marked.includes(s) &&
    visible(xy, size, 12) &&
    !markers.some((m) => Math.abs(m.xy.x - xy.x) < 20 && Math.abs(m.xy.y - xy.y) < 20);
  const buttons = [
    { label: t("Zoom in", "ठूलो बनाउनुहोस्"), icon: Plus, action: () => zoomBy(1.5) },
    { label: t("Zoom out", "सानो बनाउनुहोस्"), icon: Minus, action: () => zoomBy(1 / 1.5) },
  ];
  return (
    <section className="transit-map" ref={container} aria-label={t("Transit map", "यातायात नक्सा")}>
      <div {...gestures} className={`map-surface ${dragging ? "moving" : ""}`}>
        {size.width > 0 && <Streets view={view} size={size} />}
        <canvas ref={overlay} />
        {layers.stops &&
          stops.map((s) => {
            const xy = screen(s.point, view, size);
            if (!allowStop(s, xy)) return null;
            return (
              <button
                key={s.id}
                type="button"
                className="map-stop"
                style={{ left: xy.x, top: xy.y }}
                aria-label={`${t("Stop", "बिसौनी")}: ${name(s)}`}
                title={name(s)}
                onClick={() => onStop(s)}
              />
            );
          })}
        {here && visible(here, size, 0) && (
          <span className="map-here" style={{ left: here.x, top: here.y }} />
        )}
        {markers.map(({ xy, vehicle: unit }) => {
          const route = index.lines.get(unit.routeId)?.route;
          if (!route) return null;
          const active = unit.id === vehicle?.id;
          return (
            <button
              key={unit.id}
              type="button"
              className={`map-bus ${active ? "active" : ""}`}
              title={`${route.code} · ${unit.name}`}
              aria-label={`${route.code} · ${unit.name}`}
              onClick={() => onVehicle(unit)}
              style={{
                transform: `translate(${Math.round(xy.x)}px,${Math.round(xy.y)}px)`,
                color: route.color,
              }}
            >
              <span className="vehicle-arrow" style={{ transform: `rotate(${unit.heading}deg)` }} />
              <span className="vehicle-icon" style={{ background: route.color }}>
                <BusFront />
              </span>
              {active && <span className="vehicle-tag">{unit.name}</span>}
            </button>
          );
        })}
        {marked.map((s, i) => {
          const xy = screen(s.point, view, size);
          if (!visible(xy, size, 0)) return null;
          return (
            <button
              key={s.id}
              type="button"
              className={`map-pin ${i === 1 ? "end" : ""}`}
              style={{ left: xy.x, top: xy.y }}
              onClick={() => onStop(s)}
            >
              <span
                style={{
                  transform: `translateX(${Math.round(Math.min(size.width - xy.x - 87, Math.max(87 - xy.x, 0)))}px)`,
                }}
              >
                {name(s)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="map-layers map-tool" ref={controls}>
        <button
          type="button"
          className="tool"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={t("Map layers", "नक्साका तहहरू")}
        >
          <Layers />
        </button>
        {open && (
          <div className="layer-options">
            {(["vehicles", "stops", "routes"] as const).map((key, i) => (
              <button
                type="button"
                key={key}
                aria-pressed={layers[key]}
                onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
              >
                {t(["Vehicles", "Stops", "Routes"][i], ["सवारी", "बिसौनी", "मार्ग"][i])}
                {layers[key] && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="map-buttons">
        <div className="map-tool">
          {buttons.map(({ label, icon: Icon, action }) => (
            <button
              className="tool"
              type="button"
              key={label}
              aria-label={label}
              title={label}
              onClick={action}
            >
              <Icon />
            </button>
          ))}
        </div>
        <button
          className="map-tool tool"
          type="button"
          title={t("Recenter", "केन्द्रमा ल्याउनुहोस्")}
          aria-label={t("Recenter", "केन्द्रमा ल्याउनुहोस्")}
          onClick={() => setCustom(null)}
        >
          {vehicle ? <Crosshair /> : <Focus />}
        </button>
        <button
          className="map-tool tool locate"
          type="button"
          title={t("Nearest stop", "नजिकको बिसौनी")}
          aria-label={t("Nearest stop", "नजिकको बिसौनी")}
          onClick={onLocate}
        >
          <LocateFixed />
        </button>
      </div>
      <a
        className="osm"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap contributors
      </a>
    </section>
  );
}
