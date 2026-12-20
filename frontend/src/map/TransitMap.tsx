import type { Journey, Line, Point, Stop, TrackedVehicle } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { Check, Crosshair, Focus, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { icons } from "../rider/common";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import {
  DETAIL_SCALE,
  loadDetail,
  loadGeography,
  paintBase,
  paintLabels,
  path,
  setup,
} from "./geography";
import { useGestures } from "./gestures";
import {
  type Camera,
  constrain,
  fit,
  type Size,
  scaleBar,
  screen,
  type XY,
  zoom,
} from "./viewport";
import "./map.css";

type Props = {
  lines: Line[];
  vehicles: TrackedVehicle[];
  stop?: Stop;
  line?: Line;
  reverse?: boolean;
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
    // The API decodes stops and geometry as separate coordinate arrays.
    const vertex = (stop: Stop) =>
      leg.line.vertices.indexOf(leg.line.offsets[route.stops.indexOf(stop.id)]);
    const from = vertex(leg.from);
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

// Reserve the CSS maximum label size so changing language or loading fonts
// needs no DOM measurements during pans. Keep the dots at their true positions.
function pinLabels(pins: XY[], size: Size, mobile: boolean) {
  const labels = pins.map(({ x, y }) => {
    const besideTool = y < 170 || y > size.height - (mobile ? 140 : 256);
    const right = size.width - (besideTool ? (mobile ? 60 : 74) : 6);
    const width = Math.min(180, right - 6);
    const left = Math.max(6, Math.min(x - width / 2, right - width));
    return { left, right: left + width, below: y < 120 };
  });
  if (pins.length !== 2 || !pins.every((p) => visible(p, size, 0))) return labels;
  const [a, b] = pins;
  const [first, second] = labels;
  if (first.right + 6 < second.left || second.right + 6 < first.left) return labels;
  const center = (i: number) => pins[i].y + (labels[i].below ? 35 : -35);
  if (
    Math.abs(center(0) - center(1)) > 42 &&
    Math.abs(center(0) - b.y) > 31 &&
    Math.abs(center(1) - a.y) > 31
  )
    return labels;
  // Put labels on the outsides of the pair when there's room above and below.
  if (Math.min(a.y, b.y) >= 120 && Math.max(a.y, b.y) <= size.height - 88) {
    first.below = a.y > b.y;
    second.below = !first.below;
  } else {
    // Near the search bar or sheet, share the available row instead.
    const [left, right] = a.x <= b.x ? labels : [second, first];
    const mid = Math.max(left.left + 40, Math.min(right.right - 40, (a.x + b.x) / 2));
    left.right = mid - 3;
    right.left = mid + 3;
  }
  return labels;
}

/** Rank the selected unit first, then keep symbols separated while zoomed out. */
function place(
  vehicles: TrackedVehicle[],
  view: Camera,
  size: Size,
  pins: XY[],
  labels: ReturnType<typeof pinLabels>,
  mobile: boolean,
  selected?: TrackedVehicle,
) {
  const symbols: { vehicle: TrackedVehicle; xy: XY; anchor?: XY }[] = [];
  const gap = size.width < 600 ? 62 : 75;
  const candidates = selected ? [selected, ...vehicles] : vehicles;
  const clear = ({ x, y }: XY) =>
    (mobile
      ? y >= 77 && !(x > size.width - 70 && y < 132) && y <= size.height - 45
      : !((x < 294 || x > size.width - 88) && y < 85) && y <= size.height - 42) &&
    !(x > size.width - 84 && y > size.height - (mobile ? 143 : 257));
  const hitsPin = ({ x, y }: XY) =>
    pins.some((pin, i) => {
      const { left, right, below } = labels[i];
      return (
        (Math.abs(x - pin.x) < 34 && Math.abs(y - pin.y) < 34) ||
        (x > left - 22 && x < right + 22 && Math.abs(y - pin.y - (below ? 35 : -35)) < 41)
      );
    });
  let hidden: { vehicle: TrackedVehicle; xy: XY } | undefined;
  for (const vehicle of candidates) {
    const xy = screen(vehicle.point, view, size);
    if (!visible(xy, size, 21)) continue;
    if (vehicle !== selected && hitsPin(xy)) {
      if (pins.length === 2) hidden ??= { vehicle, xy };
      continue;
    }
    if (vehicle !== selected && !clear(xy)) continue;
    if (
      symbols.some(
        (other) => Math.abs(xy.x - other.xy.x) < gap && Math.abs(xy.y - other.xy.y) < gap * 0.8,
      )
    )
      continue;
    symbols.push({ vehicle, xy });
    if (symbols.length >= 48) break;
  }
  // A short shuttle can have its entire fleet at a terminal. Offset one
  // symbol only if all were suppressed, and tether it to the actual fix.
  if (!symbols.length && hidden) {
    const { vehicle, xy: anchor } = hidden;
    // Try nearby positions first. Include the edges of the usable area
    // when there is less than a full marker's height above or below a pin.
    let nearest: XY | undefined;
    let distance = Infinity;
    for (const dx of [0, 40, -40, 80, -80, 120, -120]) {
      for (const dy of [0, 40, -40, 80, -80]) {
        const xy = {
          x: anchor.x + dx,
          y: Math.max(mobile ? 77 : 85, Math.min(size.height - 45, anchor.y + dy)),
        };
        const squared = dx * dx + (xy.y - anchor.y) ** 2;
        if (squared >= distance || !visible(xy, size, 21) || !clear(xy) || hitsPin(xy)) continue;
        nearest = xy;
        distance = squared;
      }
    }
    if (nearest) symbols.push({ vehicle, xy: nearest, anchor });
  }
  return symbols;
}

/** Keep the expensive street layer independent of GPS refreshes and rider selections. */
function useStreets(view: Camera, size: Size) {
  const ref = useRef<HTMLCanvasElement>(null);
  const previous = useRef<{ view: Camera; size: Size; detailed: boolean } | null>(null);
  const { data, isError } = useQuery({
    queryKey: ["geography"],
    queryFn: loadGeography,
    staleTime: Infinity,
    structuralSharing: false,
  });
  const detailQuery = useQuery({
    queryKey: ["streets"],
    queryFn: loadDetail,
    enabled: view.scale >= DETAIL_SCALE,
    staleTime: Infinity,
    structuralSharing: false,
  });
  const detail = view.scale >= DETAIL_SCALE ? detailQuery.data : undefined;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !data) return;
    // Paint a small margin once. Reuse those pixels on short pans and during a pinch;
    // draw the new street resolution as soon as the gesture settles.
    const pad = Math.min(128, Math.ceil(size.width * 0.16));
    const width = size.width + 2 * pad,
      height = size.height + 2 * pad;
    const redraw = () => {
      paintBase(canvas, { width, height }, view, data, detail);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.style.transform = `translate(${-pad}px,${-pad}px)`;
      previous.current = { view, size, detailed: Boolean(detail) };
    };
    const old = previous.current;
    if (old && old.size === size && old.detailed === Boolean(detail)) {
      const ratio = view.scale / old.view.scale;
      const dx = size.width / 2 - (width * ratio) / 2 + (old.view.x - view.x) * view.scale;
      const dy = size.height / 2 - (height * ratio) / 2 + (old.view.y - view.y) * view.scale;
      if (
        ratio < 1.32 &&
        dx <= 0 &&
        dy <= 0 &&
        dx + width * ratio >= size.width &&
        dy + height * ratio >= size.height
      ) {
        canvas.style.transform = `translate(${dx}px,${dy}px) scale(${ratio})`;
        if (ratio === 1) return;
        const idle = window.setTimeout(redraw, 130);
        return () => window.clearTimeout(idle);
      }
    }
    redraw();
  }, [data, detail, size, view]);
  const showMinor = Boolean(detail && view.scale >= 0.8);
  const labels = useMemo(
    () => (showMinor && detail && data ? [...data.labels, ...detail.labels] : (data?.labels ?? [])),
    [data, detail, showMinor],
  );
  return { ref, isError, labels };
}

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
    reverse,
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
        true,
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
  const lastCamera = useRef(view);
  const moved =
    lastCamera.current.scale !== view.scale ||
    lastCamera.current.x !== view.x ||
    lastCamera.current.y !== view.y;
  useLayoutEffect(() => {
    lastCamera.current = view;
  }, [view]);
  const streets = useStreets(view, size);
  const overlay = useRef<HTMLCanvasElement>(null);
  const mobile = window.matchMedia("(max-width:760px)").matches;
  const { labels } = streets;
  const marked = useMemo(() => {
    if (line && !vehicle) {
      const ends = [line.stops[0], line.stops[line.stops.length - 1]];
      return reverse ? ends.reverse() : ends;
    }
    if (stop && !line) return [stop];
    return [...new Set([origin, destination].filter((s): s is Stop => Boolean(s)))];
  }, [line, vehicle, reverse, stop, origin, destination]);
  const pins = useMemo(() => marked.map((s) => screen(s.point, view, size)), [marked, view, size]);
  const labelsForPins = useMemo(() => pinLabels(pins, size, mobile), [pins, size, mobile]);
  const markers = useMemo(
    () => place(layers.vehicles ? vehicles : [], view, size, pins, labelsForPins, mobile, vehicle),
    [layers.vehicles, vehicles, view, size, pins, labelsForPins, mobile, vehicle],
  );
  const selected = Boolean(line || journey);
  const stops = useMemo(() => {
    if (line) return line.stops;
    // Keep alternate destinations selectable while displaying a journey.
    const transfers = journey?.legs.map((leg) => leg.to) ?? [];
    return [...new Set([...transfers, ...lines.flatMap((l) => l.stops)])];
  }, [line, lines, journey]);
  const symbols = useMemo(() => {
    const results: { stop: Stop; xy: XY }[] = [];
    if (!layers.stops) return results;
    for (const s of stops) {
      const xy = screen(s.point, view, size);
      if (!visible(xy, size, 10) || marked.includes(s)) continue;
      if (
        !line &&
        view.scale < 0.05 &&
        results.some(({ xy: p }) => Math.hypot(p.x - xy.x, p.y - xy.y) < 30)
      )
        continue;
      results.push({ stop: s, xy });
    }
    return results;
  }, [layers.stops, stops, view, size, marked, line]);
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
      for (const { xy } of symbols) {
        ctx.beginPath();
        ctx.arc(
          (xy.x - size.width / 2) / view.scale + view.x,
          (xy.y - size.height / 2) / view.scale + view.y,
          (line ? 4.6 : 3.6) / view.scale,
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
    paintLabels(
      ctx,
      size,
      view,
      labels,
      pins,
      markers.map((m) => m.xy),
      mobile,
    );
  }, [
    shapes,
    selected,
    line,
    view,
    size,
    symbols,
    layers.routes,
    layers.stops,
    labels,
    pins,
    markers,
    mobile,
  ]);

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
  const scale = scaleBar(view.scale);
  const here = location && screen(location, view, size);
  const allowStop = (xy: XY) =>
    visible(xy, size, 12) &&
    !(mobile && xy.y < 70) &&
    !(xy.x > size.width - 68 && (xy.y < 124 || xy.y > size.height - (mobile ? 136 : 248))) &&
    !markers.some((m) => Math.abs(m.xy.x - xy.x) < 24 && Math.abs(m.xy.y - xy.y) < 24);
  const buttons = [
    { label: t("Zoom in", "ठूलो बनाउनुहोस्"), icon: Plus, action: () => zoomBy(1.5) },
    { label: t("Zoom out", "सानो बनाउनुहोस्"), icon: Minus, action: () => zoomBy(1 / 1.5) },
  ];
  return (
    <section className="transit-map" ref={container} aria-label={t("Transit map", "यातायात नक्सा")}>
      <div {...gestures} className={`map-surface ${dragging || moved ? "moving" : ""}`}>
        <canvas ref={streets.ref} />
        <canvas ref={overlay} />
        {symbols.map(({ stop: s, xy }) => {
          if (!allowStop(xy)) return null;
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
        {markers.map(({ xy, anchor, vehicle: unit }) => {
          const route = index.lines.get(unit.routeId)?.route;
          if (!route) return null;
          const Icon = icons[route.mode];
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
              {anchor && (
                <span
                  className="vehicle-link"
                  style={{
                    width: Math.hypot(anchor.x - xy.x, anchor.y - xy.y),
                    transform: `rotate(${Math.atan2(anchor.y - xy.y, anchor.x - xy.x)}rad)`,
                  }}
                />
              )}
              <span className="vehicle-arrow" style={{ transform: `rotate(${unit.heading}deg)` }} />
              <span className="vehicle-icon" style={{ background: route.color }}>
                <Icon />
              </span>
              {active && <span className="vehicle-tag">{unit.name}</span>}
            </button>
          );
        })}
        {marked.map((s, i) => {
          const xy = pins[i];
          if (!visible(xy, size, 0)) return null;
          const { left, right, below } = labelsForPins[i];
          // Percentages here are relative to the rendered text, including Nepali names.
          const shift = `clamp(calc(50% + ${left - xy.x}px), 0px, calc(${right - xy.x}px - 50%))`;
          return (
            <button
              key={s.id}
              type="button"
              className={`map-pin ${i === 1 ? "end" : ""} ${below ? "below" : ""}`}
              style={{ left: xy.x, top: xy.y }}
              onClick={() => onStop(s)}
            >
              <span style={{ maxWidth: right - left, transform: `translateX(${shift})` }}>
                {name(s)}
              </span>
            </button>
          );
        })}
      </div>
      {streets.isError && (
        <p className="map-error" role="status">
          {t("Streets unavailable · route view only", "सडक नक्सा लोड हुन सकेन")}
        </p>
      )}
      <div className="map-scale" style={{ width: scale.width }}>
        {scale.label}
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
            {mobile &&
              buttons.map(({ label, icon: Icon, action }) => (
                <button type="button" key={label} onClick={action}>
                  {label}
                  <Icon />
                </button>
              ))}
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
