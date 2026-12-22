import type { DirectRoute, Journey, Line, Point, Stop, TrackedVehicle } from "@aayo/transit";
import {
  ArrowLeftRight,
  BusFront,
  Check,
  Crosshair,
  Focus,
  Layers,
  LocateFixed,
  MapPin,
  Minus,
  Pause,
  Plus,
  Route,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Clock, serverNow } from "../clock";
import { icons } from "../rider/common";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { paintLabels, path, placeStopNames, setup } from "./geography";
import { useGestures } from "./gestures";
import { fitDirect, linePortion, pathBoxes } from "./journey";
import { type Box, pinLabels, type SymbolPoint, type Viewport, visible } from "./markers";
import { demoAt, follow } from "./motion";
import { LOCAL_SCALE } from "./tiles";
import { useStreets } from "./useStreets";
import { useVehicles } from "./useVehicles";
import { type Camera, constrain, fit, scaleBar, screen, type XY, zoom } from "./viewport";
import "./map.css";

type Props = {
  clock?: Clock;
  animate: boolean;
  lines: Line[];
  vehicles: TrackedVehicle[];
  stop?: Stop;
  line?: Line;
  reverse?: boolean;
  vehicle?: TrackedVehicle;
  journey?: Journey;
  direct?: DirectRoute[];
  picking?: boolean;
  origin?: Stop;
  destination?: Stop;
  location?: Point;
  walks?: { point: Point; stop: Stop }[];
  focusKey: string;
  onStop: (stop: Stop) => void;
  onVehicle: (vehicle: TrackedVehicle) => void;
  onLocate: () => void;
};

function translate({ x, y }: XY) {
  return `translate(${Math.round(x)}px,${Math.round(y)}px)`;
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
      const style = getComputedStyle(map);
      const overlap = Number.parseFloat(style.getPropertyValue("--sheet-overlap"));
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
      // In a landscape phone layout the search field moves beside the map.
      const clearTop = controls.every((box) => box.x - box.w >= width / 2 || box.y - box.h >= 65);
      // Android can enlarge DOM text independently of canvas measurements.
      // The map inherits the 14px body size; reserve the same scale for labels.
      const textScale = Number.parseFloat(style.fontSize) / 14;
      setSize({ width, height, controls, clearTop, textScale });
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
    walks,
    journey,
    direct,
    picking,
    origin,
    destination,
    onStop,
    onVehicle,
    onLocate,
    focusKey,
    vehicles,
    lines,
    clock,
    animate,
  } = props;
  const { changeAt, name, ne, t } = useLanguage();
  const { index } = useNetwork();
  const { size, container } = useViewport();
  const [custom, setCustom] = useState<{ key: string; view: Camera } | null>(null);
  const frame = useRef<{ key: string; size: Viewport; view: Camera } | undefined>(undefined);
  const [reset, setReset] = useState(0);
  const frameKey = `${focusKey}:${reset}`;
  const [layers, setLayers] = useState({ vehicles: true, stops: true, routes: true });
  const [open, setOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const layerButton = useRef<HTMLButtonElement>(null);
  const [widths, setWidths] = useState<number[]>([]);
  const paths = useMemo(() => {
    if (journey) return journey.legs.map(linePortion);
    return (line ? [line] : lines).map((item) => ({
      line: item,
      points: item.route.shape,
      stops: item.stops,
    }));
  }, [journey, line, lines]);
  const auto = useMemo(() => {
    if (vehicle && line) {
      const last = frame.current;
      const previous = last?.key === frameKey && last.size === size ? last.view : undefined;
      const unit = clock && index.demo ? demoAt(line, vehicle, serverNow(clock)) : vehicle;
      return follow(unit, size, previous);
    }
    // While choosing the other end, keep nearby stops in view even if the
    // GPS fix and the selected stop are only a few metres apart.
    if (walks?.length && origin && destination)
      return fit(
        [
          origin.point,
          destination.point,
          ...walks.map((w) => w.point),
          ...(journey ? paths.flatMap((p) => p.points) : []),
        ],
        size,
        0.48,
        true,
      );
    if (direct?.length) return fitDirect(paths[0].points, direct, size, widths);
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
        [
          ...[origin, destination].flatMap((s) => (s ? [s.point] : [])),
          ...(walks ?? []).map((w) => w.point),
        ],
        size,
        0.17,
        Boolean(origin && destination),
      );
    return fit(
      paths.flatMap((p) => p.points),
      size,
    );
  }, [
    vehicle,
    walks,
    line,
    journey,
    direct,
    origin,
    destination,
    stop,
    size,
    widths,
    paths,
    frameKey,
    index.demo,
    clock,
  ]);
  useLayoutEffect(() => {
    frame.current = vehicle ? { key: frameKey, size, view: auto } : undefined;
  }, [vehicle, frameKey, size, auto]);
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
  // Returning from a ride can uncover a pin when the map gains height
  // or a control moves, even if the width and font size stay the same.
  useLayoutEffect(() => {
    if (!captions.length || !size.width) return;
    const watched = new Set<FontFace>();
    let current = true;
    const measure = () => {
      if (!current) return;
      // A text range includes the portion hidden by an ellipsis.
      const range = document.createRange();
      const measured = captions.map((_, i) => {
        const el = container.current?.querySelector(`[data-pin="${i}"] .pin-name`);
        if (!el) return 180;
        range.selectNodeContents(el);
        const width = Math.ceil(range.getBoundingClientRect().width) + 25;
        return Math.min(260 * (size.textScale ?? 1), width);
      });
      setWidths((old) =>
        old.length === measured.length && measured.every((w, i) => w === old[i]) ? old : measured,
      );
      // WebKit can report "error" and resolve fonts.ready while a face is
      // still loading. Watch each face once, including any fallback font
      // that starts downloading after layout switches to the first face.
      for (const face of document.fonts) {
        if (face.status === "loaded" || face.status === "unloaded" || watched.has(face)) continue;
        watched.add(face);
        void face.loaded.then(measure, measure);
      }
    };
    measure();
    return () => {
      current = false;
    };
  }, [captions, size, container]);
  const transfers = useMemo(
    () => new Map(journey?.legs.slice(1).map((leg) => [leg.from, leg.line.route.code])),
    [journey],
  );
  const road = useMemo(
    () => (transfers.size && layers.routes ? pathBoxes(paths, view, size) : []),
    [transfers, layers.routes, paths, view, size],
  );
  const labelsForPins = useMemo(
    () =>
      pinLabels(
        pins,
        widths,
        size,
        [...transfers.keys()].map((s) => screen(s.point, view, size)),
        road,
      ),
    [pins, widths, size, view, transfers, road],
  );
  const selected = Boolean(line || journey);
  const showStops = picking || layers.stops;
  const zoomed = view.scale > auto.scale * 1.1;
  const overview = view.scale < 0.088 && !zoomed;
  const local = view.scale >= LOCAL_SCALE;
  const stops = useMemo(() => {
    if (line) return line.stops;
    // Reveal stops along the journey on the first zoom. Waiting until street
    // scale can zoom right past the route on a landscape phone.
    if (overview && transfers.size) return [...transfers.keys()];
    const ordered = new Set(transfers.keys());
    if (transfers.size) {
      for (const path of paths) for (const stop of path.stops) ordered.add(stop);
      if (!local) return [...ordered];
    }
    for (const line of lines) for (const stop of line.stops) ordered.add(stop);
    return [...ordered];
  }, [line, lines, transfers, overview, local, paths]);
  const symbols = useMemo(() => {
    const results: SymbolPoint[] = [];
    if (!showStops) return results;
    for (const s of stops) {
      const xy = screen(s.point, view, size);
      if (!visible(xy, size, 10) || marked.includes(s)) continue;
      const transfer = transfers.get(s);
      if (
        !line &&
        !transfer &&
        view.scale < 0.05 &&
        results.some(({ xy: p }) => Math.hypot(p.x - xy.x, p.y - xy.y) < 30)
      )
        continue;
      results.push({ stop: s, xy, transfer });
    }
    return results;
  }, [showStops, stops, view, size, marked, line, transfers]);
  const { markers, pinButtons, stopButtons, occupied } = useVehicles({
    container,
    clock,
    animate,
    dragging,
    enabled: layers.vehicles,
    index,
    vehicles,
    vehicle,
    view,
    size,
    pins,
    captions: labelsForPins,
    symbols,
  });
  const shapes = useMemo(() => {
    // Draw the recommended ride last so shared stretches keep its colour.
    const alternatives = direct?.filter((r) => r.line !== paths[0].line).map(linePortion) ?? [];
    return [...alternatives, ...paths].map(({ line, points }, i) => ({
      shape: path([points]),
      color: line.route.color,
      highlight: selected && i >= alternatives.length,
    }));
  }, [paths, direct, selected]);
  const traffic = useMemo(() => {
    if (!line || !clock || vehicle?.offRoute) return [];
    const direction = vehicle?.direction ?? (reverse ? -1 : 1);
    const observed = vehicles.find(
      (v) => v.routeId === line.route.id && v.direction === direction && !v.offRoute && v.traffic,
    );
    if (!observed?.traffic) return [];
    return Object.entries(observed.traffic).map(([key, speed]) => {
      const i = Number(key);
      const { points } = linePortion({ line, from: line.stops[i], to: line.stops[i + 1] });
      const ratio = speed / line.route.speed;
      return {
        shape: path([points]),
        color: ratio < 0.5 ? "#ce3029" : ratio < 0.8 ? "#dc8108" : "#07865b",
      };
    });
  }, [line, vehicle, vehicles, clock, reverse]);
  const stopNames = useMemo(() => {
    if (!showStops || !(line || picking || transfers.size)) return;
    const named = transfers.size && !zoomed ? symbols.filter((s) => s.transfer) : symbols;
    return placeStopNames(size, named, stopButtons, occupied, ne, road);
  }, [line, picking, transfers, showStops, size, symbols, stopButtons, occupied, ne, road, zoomed]);
  useLayoutEffect(() => {
    if (!overlay.current) return;
    const ctx = setup(overlay.current, size, view);
    if (!ctx) return;
    if (layers.routes) {
      for (const { shape, color, highlight } of shapes) {
        ctx.globalAlpha = highlight ? 1 : 0.48;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = (highlight ? 8 : 4.8) / view.scale;
        ctx.stroke(shape);
        ctx.strokeStyle = color;
        ctx.lineWidth = (highlight ? 5 : 2.6) / view.scale;
        ctx.stroke(shape);
      }
      // A thin coloured centre keeps the route colour visible on both sides.
      ctx.globalAlpha = 1;
      for (const { shape, color } of traffic) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 3 / view.scale;
        ctx.stroke(shape);
      }
    }
    if (walks?.length) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#153c78";
      ctx.lineWidth = 3 / view.scale;
      ctx.setLineDash([5 / view.scale, 5 / view.scale]);
      for (const walk of walks) ctx.stroke(path([[walk.point, walk.stop.point]]));
      ctx.restore();
    }
    if (showStops) {
      ctx.globalAlpha = 1;
      for (const { stop, xy, transfer } of symbols) {
        const name = transfer && stopNames?.captions.get(stop);
        const x = (xy.x - size.width / 2) / view.scale + view.x;
        const y = (xy.y - size.height / 2) / view.scale + view.y;
        if (name) {
          // Connect each label to its own ring, especially when two
          // changes are closer than the width of a finger.
          const dx = Math.max(5 - name.w, Math.min(name.w - 5, xy.x - name.x));
          const dy = Math.max(5 - name.h, Math.min(name.h - 5, xy.y - name.y));
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + (name.x + dx - xy.x) / view.scale, y + (name.y + dy - xy.y) / view.scale);
          ctx.strokeStyle = "white";
          ctx.lineWidth = 3 / view.scale;
          ctx.stroke();
          ctx.strokeStyle = "#526171";
          ctx.lineWidth = 1.25 / view.scale;
          ctx.stroke();
        }
        const radius = stopButtons.has(stop) ? (transfer ? 6 : line || picking ? 4.6 : 3.6) : 2.2;
        ctx.beginPath();
        ctx.arc(x, y, radius / view.scale, 0, Math.PI * 2);
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.strokeStyle = transfer ? "#152439" : (line?.route.color ?? "#536783");
        ctx.lineWidth = (selected ? 2.5 : 1.6) / view.scale;
        ctx.stroke();
      }
    }
    paintLabels(ctx, size, view, labels, stopNames?.boxes ?? occupied);
  }, [
    shapes,
    walks,
    traffic,
    selected,
    line,
    picking,
    view,
    size,
    symbols,
    stopButtons,
    stopNames,
    layers.routes,
    showStops,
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
  const switches = [
    { key: "vehicles", label: t("Vehicles", "सवारी"), icon: BusFront },
    { key: "stops", label: t("Stops", "बिसौनी"), icon: MapPin },
    { key: "routes", label: t("Routes", "मार्ग"), icon: Route },
  ] as const;
  return (
    <section className="transit-map" ref={container} aria-label={t("Transit map", "यातायात नक्सा")}>
      <div {...gestures} className={`map-surface ${dragging ? "moving" : ""}`}>
        <canvas ref={streets.ref} style={{ transform: streets.transform }} />
        <canvas ref={overlay} />
        {walks?.map(({ point }, i) => {
          const { x, y } = screen(point, view, size);
          return (
            <span
              key={i === 0 ? "first" : "last"}
              className="pin-stop"
              style={{ left: x, top: y, width: 15, height: 15, margin: -7.5, borderWidth: 4 }}
            />
          );
        })}
        {Array.from(stopNames?.buttons ?? stopButtons, ([s, xy]) => {
          const label = stopNames?.captions.get(s);
          const code = transfers.get(s);
          const change = code && changeAt(s, code);
          return (
            <button
              key={s.id}
              type="button"
              className="map-stop"
              data-transfer={code}
              style={{ left: xy.x, top: xy.y }}
              aria-label={change || `${t("Stop", "बिसौनी")}: ${name(s)}`}
              title={change || name(s)}
              onClick={() => onStop(s)}
            >
              {label && (
                <span
                  className="stop-caption"
                  style={{
                    // Position the reserved box directly. WebKit can round
                    // a percentage transform into the neighbouring control.
                    left: label.x - label.w - xy.x + 12,
                    top: label.y - label.h - xy.y + 12,
                    width: label.w * 2,
                    height: label.h * 2,
                  }}
                >
                  {change && <ArrowLeftRight />}
                  {label.compact ?? name(s)}
                </span>
              )}
            </button>
          );
        })}
        {here && visible(here, size, 0) && (
          <span
            className="map-here"
            role="img"
            aria-label={t("Your last location", "तपाईंको पछिल्लो स्थान")}
            style={{ left: here.x, top: here.y }}
          />
        )}
        {markers.map(({ box, anchor, vehicle: unit, tag }) => {
          const route = index.lines.get(unit.routeId)?.route;
          if (!route) return null;
          const Icon = icons[route.mode];
          const active = unit.id === vehicle?.id;
          const label = `${route.code} · ${unit.name}`;
          const title = unit.offRoute ? `${label} · ${t("Off route", "मार्ग बाहिर")}` : label;
          return (
            <button
              key={unit.id}
              type="button"
              data-vehicle={unit.id}
              className={`map-bus ${active ? "active" : ""}`}
              title={title}
              aria-label={title}
              onClick={() => onVehicle(unit)}
              style={{
                transform: translate(box),
                color: route.color,
              }}
            >
              {anchor && (
                <span
                  className="vehicle-link"
                  style={{
                    width: Math.hypot(anchor.x - box.x, anchor.y - box.y),
                    transform: `rotate(${Math.atan2(anchor.y - box.y, anchor.x - box.x)}rad)`,
                  }}
                />
              )}
              {!unit.offRoute && (
                <span
                  className="vehicle-arrow"
                  style={{ transform: `rotate(${unit.heading}deg)` }}
                />
              )}
              <span className="vehicle-icon" style={{ background: route.color }}>
                <Icon />
              </span>
              {unit.offRoute && <Pause className="vehicle-paused" aria-hidden="true" />}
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
          const nameOnly = pinButtons[i] === "caption";
          const Pin = nameOnly ? "span" : "button";
          const Name = nameOnly ? "button" : "span";
          const action = {
            type: "button" as const,
            "aria-label": captions[i],
            onClick: () => onStop(s),
          };
          return (
            <Pin
              key={s.id}
              {...(!nameOnly && action)}
              data-pin={i}
              data-side={label?.side}
              data-labeled={label ? "" : undefined}
              className={className}
              style={style}
            >
              <Name
                {...(nameOnly && action)}
                className="pin-name"
                style={
                  label && {
                    maxWidth: label.w * 2,
                    width: label.side ? label.w * 2 : undefined,
                    transform: `translateX(${label.x - xy.x}px)`,
                  }
                }
              >
                {captions[i]}
              </Name>
            </Pin>
          );
        })}
      </div>
      <div className="scale-space" data-map-overlay style={{ width: scaleSpace }}>
        <div className="map-scale" style={{ width: scale.width }}>
          {scale.label}
        </div>
      </div>
      <div className="layer-space">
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
                    <button
                      type="button"
                      key={label}
                      onClick={action}
                      aria-label={label}
                      title={label}
                    >
                      <span>{label}</span>
                      <Icon />
                    </button>
                  ))}
                </div>
              )}
              {switches.map(({ key, label, icon: Icon }) =>
                picking && key !== "routes" ? null : (
                  <button
                    type="button"
                    key={key}
                    title={label}
                    aria-label={label}
                    aria-pressed={layers[key]}
                    onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
                  >
                    <span>{label}</span>
                    <Icon className="layer-icon" />
                    {layers[key] && <Check />}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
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
          onClick={() => {
            setCustom(null);
            setReset((v) => v + 1);
          }}
          data-follow={vehicle && custom?.key !== focusKey ? "" : undefined}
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
