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
import { type Box, pinLabels, place, type SymbolPoint, type Viewport, visible } from "./markers";
import { type Camera, constrain, fit, type Size, scaleBar, screen, zoom } from "./viewport";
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
  const missingDetail = view.scale >= DETAIL_SCALE && detailQuery.isError;
  return { ref, isError, missingDetail, labels };
}

function useViewport() {
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0, controls: [] });
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const map = container.current;
    if (!map) return;
    // The toolbar changes from a column to a row on short phones. Measure the
    // actual overlays on resize; panning and GPS reports reuse those bounds.
    const overlays = map.closest("main")?.querySelectorAll("[data-map-overlay]") ?? [];
    const observer = new ResizeObserver(() => {
      const { width, height, left, top } = map.getBoundingClientRect();
      if (!width || !height) return;
      const controls: Box[] = [];
      // The sheet handle moves during expansion. Its resting edge stays fixed.
      const overlap = Number.parseFloat(getComputedStyle(map).getPropertyValue("--sheet-overlap"));
      if (overlap)
        controls.push({ x: width / 2, y: height - overlap / 2, w: width / 2, h: overlap / 2 });
      for (const el of overlays) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.right <= left) continue;
        controls.push({
          x: r.left - left + r.width / 2,
          y: r.top - top + r.height / 2,
          w: r.width / 2,
          h: r.height / 2,
        });
      }
      setSize({ width, height, controls });
    });
    observer.observe(map);
    for (const el of overlays) observer.observe(el);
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
  const { name, ne, t } = useLanguage();
  const { index } = useNetwork();
  const { size, container } = useViewport();
  const [custom, setCustom] = useState<{ key: string; view: Camera } | null>(null);
  const [layers, setLayers] = useState({ vehicles: true, stops: true, routes: true });
  const [open, setOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const layerButton = useRef<HTMLButtonElement>(null);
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
        0.17,
        Boolean(origin && destination),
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
      setCustom((old) => {
        const current = old?.key === focusKey ? old.view : previous;
        const next = fn(current);
        return next === current ? old : { key: focusKey, view: next };
      });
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
  const captions = useMemo(() => marked.map((s) => (ne ? s.nameNe : s.name)), [marked, ne]);
  const [widths, setWidths] = useState<number[]>([]);
  useLayoutEffect(() => {
    if (!captions.length || !size.width) return;
    // A text range includes the portion hidden by an ellipsis. Measure once
    // per selection or language change, never during a pan or a GPS update.
    const measure = () => {
      const range = document.createRange();
      setWidths(
        captions.map((_, i) => {
          const el = container.current?.querySelector(`[data-pin="${i}"] span`);
          if (!el) return 180;
          range.selectNodeContents(el);
          return Math.min(180, Math.ceil(range.getBoundingClientRect().width) + 25);
        }),
      );
    };
    measure();
    document.fonts.addEventListener("loadingdone", measure);
    return () => document.fonts.removeEventListener("loadingdone", measure);
  }, [captions, size.width, container]);
  const labelsForPins = useMemo(() => pinLabels(pins, widths, size), [pins, widths, size]);
  const selected = Boolean(line || journey);
  const stops = useMemo(() => {
    if (line) return line.stops;
    // Keep alternate destinations selectable while displaying a journey.
    const transfers = journey?.legs.map((leg) => leg.to) ?? [];
    return [...new Set([...transfers, ...lines.flatMap((l) => l.stops)])];
  }, [line, lines, journey]);
  const symbols = useMemo(() => {
    const results: SymbolPoint[] = [];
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
  const { markers, pinButtons, stopButtons, occupied } = useMemo(
    () => place(layers.vehicles ? vehicles : [], view, size, pins, labelsForPins, symbols, vehicle),
    [layers.vehicles, vehicles, view, size, pins, labelsForPins, symbols, vehicle],
  );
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
      for (const { stop, xy } of symbols) {
        const radius = stopButtons.has(stop) ? (line ? 4.6 : 3.6) : 2.2;
        ctx.beginPath();
        ctx.arc(
          (xy.x - size.width / 2) / view.scale + view.x,
          (xy.y - size.height / 2) / view.scale + view.y,
          radius / view.scale,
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
    paintLabels(ctx, size, view, labels, occupied);
  }, [
    shapes,
    selected,
    line,
    view,
    size,
    symbols,
    stopButtons,
    layers.routes,
    layers.stops,
    labels,
    occupied,
  ]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent | FocusEvent) => {
      if (!controls.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      layerButton.current?.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const zoomBy = (factor: number) =>
    change((v) => zoom(v, size, factor, { x: size.width / 2, y: size.height / 2 }));
  // Observe a fixed space for the distance bar so zooming only resizes its contents.
  const scaleSpace = mobile ? 60 : 85;
  const scale = scaleBar(view.scale, scaleSpace);
  const here = location && screen(location, view, size);
  const buttons = [
    { label: t("Zoom in", "ठूलो बनाउनुहोस्"), icon: Plus, action: () => zoomBy(1.5) },
    { label: t("Zoom out", "सानो बनाउनुहोस्"), icon: Minus, action: () => zoomBy(1 / 1.5) },
  ];
  return (
    <section className="transit-map" ref={container} aria-label={t("Transit map", "यातायात नक्सा")}>
      <div {...gestures} className={`map-surface ${dragging || moved ? "moving" : ""}`}>
        <canvas ref={streets.ref} />
        <canvas ref={overlay} />
        {Array.from(stopButtons, ([s, xy]) => (
          <button
            key={s.id}
            type="button"
            className="map-stop"
            style={{ left: xy.x, top: xy.y }}
            aria-label={`${t("Stop", "बिसौनी")}: ${name(s)}`}
            title={name(s)}
            onClick={() => onStop(s)}
          />
        ))}
        {here && visible(here, size, 0) && (
          <span className="map-here" style={{ left: here.x, top: here.y }} />
        )}
        {markers.map(({ xy, anchor, vehicle: unit, tag }) => {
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
              {tag && <span className={`vehicle-tag ${tag}`}>{unit.name}</span>}
            </button>
          );
        })}
        {marked.map((s, i) => {
          const xy = pins[i];
          if (!visible(xy, size, 0)) return null;
          const label = labelsForPins[i];
          const className = `map-pin ${i === 1 ? "end" : ""} ${label?.below ? "below" : ""}`;
          const style = { left: xy.x, top: xy.y };
          if (!pinButtons[i])
            return <span key={s.id} className={className} style={style} aria-hidden="true" />;
          return (
            <button
              key={s.id}
              type="button"
              data-pin={i}
              data-labeled={label ? "" : undefined}
              aria-label={captions[i]}
              className={className}
              style={style}
              onClick={() => onStop(s)}
            >
              <span
                style={
                  label && { maxWidth: label.w * 2, transform: `translateX(${label.x - xy.x}px)` }
                }
              >
                {captions[i]}
              </span>
            </button>
          );
        })}
      </div>
      <div className="scale-space" data-map-overlay style={{ width: scaleSpace }}>
        <div className="map-scale" style={{ width: scale.width }}>
          {scale.label}
        </div>
      </div>
      <div className="map-layers map-tool" ref={controls} data-map-overlay>
        <button
          ref={layerButton}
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
            {mobile && (
              <div className="zoom-options">
                {buttons.map(({ label, icon: Icon, action }) => (
                  <button type="button" key={label} onClick={action} aria-label={label}>
                    <span>{label}</span>
                    <Icon />
                  </button>
                ))}
              </div>
            )}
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
      <div className="map-buttons" data-map-overlay>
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
      <div className="map-credit" data-map-overlay>
        {(streets.isError || streets.missingDetail) && (
          <p className="map-error" role="status">
            {streets.isError
              ? t("Streets unavailable", "सडक नक्सा खुलेन")
              : t("Detail unavailable", "विस्तृत नक्सा खुलेन")}
          </p>
        )}
        <a
          className="osm"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap contributors
        </a>
      </div>
    </section>
  );
}
