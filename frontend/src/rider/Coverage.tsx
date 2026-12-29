import { bearing, directStops, type Line, metres, type Point, type Stop } from "@aayo/transit";
import { Compass, X } from "lucide-react";
import { useMemo, useState } from "react";
import { showBelow } from "../focus";
import { MapPreview } from "../map/RoutePreview";
import type { Size, XY } from "../map/viewport";
import { type Filter, StopRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
import { Modal, Results } from "./Search";

type Props = {
  filter: Filter;
  otherStop?: Stop;
  pick: (stop: Stop) => void;
  close: () => void;
};

/** Keep the overview legible on a phone. Label at most one stop at each
 * edge. The list below the map includes every terminal, even in a cluster. */
function edgeLabels(
  ends: { stop: Stop }[],
  project: (p: Point) => XY,
  size: Size,
  name: (s: Stop) => string,
) {
  const markers = ends.map(({ stop }) => ({ stop, ...project(stop.point) }));
  if (!markers.length || !size.width) return;
  const taken = markers.map(({ x, y }) => ({ x, y, w: 5, h: 5 }));
  const labels = [];
  const seen = new Set<Stop>();
  const ruler = document.createElement("canvas").getContext("2d");
  if (!ruler) return;
  ruler.font = '650 11px "Inter Variable", "Noto Sans Devanagari Variable", sans-serif';
  for (const [axis, dir] of [
    ["y", -1],
    ["y", 1],
    ["x", -1],
    ["x", 1],
  ] as const) {
    const { stop, x, y } = markers.reduce((a, b) => ((a[axis] - b[axis]) * dir >= 0 ? a : b));
    if (seen.has(stop)) continue;
    const text = name(stop);
    const w = Math.ceil(ruler.measureText(text).width / 2) + 4;
    const h = 9;
    const dx = dir * (w + 7);
    const dy = dir * (h + 7);
    // Shift a name along its row when two outer stops are close. Keep
    // the pin within the span of its own label even at the screen edge.
    const vertical = (cy: number) => {
      let left = Math.max(w + 3, x - w + 4);
      let right = Math.min(size.width - w - 3, x + w - 4);
      for (const r of taken) {
        if (Math.abs(cy - r.y) >= h + r.h) continue;
        if (r.x < x) left = Math.max(left, r.x + r.w + w);
        else right = Math.min(right, r.x - r.w - w);
      }
      if (left <= right) return [Math.max(left, Math.min(right, x)), cy];
    };
    const positions =
      axis === "x"
        ? [[x + dx, y], vertical(y + dy), vertical(y - dy)]
        : [vertical(y + dy), [x + dx, y], [x - dx, y]];
    for (const position of positions) {
      if (!position) continue;
      const [cx, cy] = position;
      if (cx - w < 2 || cx + w > size.width - 2 || cy - h < 0 || cy + h > size.height - 26)
        continue;
      if (taken.some((r) => Math.abs(cx - r.x) < w + r.w && Math.abs(cy - r.y) < h + r.h)) continue;
      taken.push({ x: cx, y: cy, w, h });
      seen.add(stop);
      labels.push(
        <text key={stop.id} x={cx} y={cy} dy="0.32em" textAnchor="middle">
          {text}
        </text>,
      );
      break;
    }
  }
  return labels;
}

/** Show the paths actually in the catalogue. A street can continue well
 * beyond the last served stop, or pass between two unconnected routes. */
export function Coverage({ filter, otherStop, pick, close }: Props) {
  const { index } = useNetwork();
  const { t, ne, name, mode } = useLanguage();
  const [area, setArea] = useState<number | null>(null);
  const title = t("Route coverage", "मार्गको पहुँच");
  const compass = [
    t("North", "उत्तर"),
    t("East", "पूर्व"),
    t("South", "दक्षिण"),
    t("West", "पश्चिम"),
  ];
  const { lines, shape, stops, terminals, centre, direct } = useMemo(() => {
    const lines = [...index.lines.values()].filter(
      (line) => filter === "all" || line.route.mode === filter,
    );
    const stops = new Set<Stop>();
    const endings = new Map<Stop, Line[]>();
    for (const line of lines) {
      for (const s of line.stops) stops.add(s);
      for (const s of [line.stops[0], line.stops[line.stops.length - 1]]) {
        if (s === otherStop) continue;
        const serving = endings.get(s) ?? [];
        serving.push(line);
        endings.set(s, serving);
      }
    }
    const centre =
      index.source === "pilot" && endings.size > 8 ? index.stops.get("ratna-park") : undefined;
    const terminals = Array.from(endings, ([stop, routes]) => ({
      stop,
      routes,
      area:
        centre && stop !== centre ? Math.round(bearing(centre.point, stop.point) / 90) % 4 : null,
      distance: centre ? metres(centre.point, stop.point) : 0,
    }));
    const collator = new Intl.Collator(ne ? "ne-NP" : "en");
    const key = ne ? "nameNe" : "name";
    terminals.sort((a, b) => collator.compare(a.stop[key], b.stop[key]));
    return {
      lines,
      shape: lines.flatMap((line) => line.route.shape),
      stops,
      terminals,
      centre,
      direct: otherStop ? directStops(index, otherStop.id) : undefined,
    };
  }, [index, filter, otherStop, ne]);
  const ends =
    area === null
      ? terminals
      : terminals.filter((s) => s.area === area).sort((a, b) => b.distance - a.distance);
  const highlighted = new Set(ends.flatMap((s) => s.routes));
  const summary = t(
    `${lines.length} ${lines.length === 1 ? "route" : "routes"} · ${stops.size} stops`,
    `${lines.length} मार्ग · ${stops.size} बिसौनी`,
  );
  return (
    <Modal label={title} close={close}>
      <div className="modal-head">
        <Compass />
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Close", "बन्द गर्नुहोस्")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="modal-scroll">
        <div className="coverage">
          <h3>
            {filter !== "all" && `${mode(filter)} · `}
            {summary}
          </h3>
          <p>
            {t(
              "Service is shown only at listed stops. Roads may continue beyond the last stop.",
              "सूचीमा भएका बिसौनीमा मात्र सेवा देखिन्छ। अन्तिम बिसौनीभन्दा पर पनि सडक हुन सक्छ।",
            )}
          </p>
          <MapPreview
            shape={shape}
            padding={29}
            label={t("Routes and terminal stops", "मार्ग र अन्तिम बिसौनीहरू")}
          >
            {(project, size) => (
              <>
                {lines.map((line) => (
                  <polyline
                    key={line.route.id}
                    points={line.route.shape
                      .map(project)
                      .map(({ x, y }) => `${x},${y}`)
                      .join(" ")}
                    stroke={highlighted.has(line) ? "#155bea" : "#52657d"}
                    opacity={highlighted.has(line) ? 1 : 0.32}
                    strokeWidth="2.25"
                    strokeLinejoin="round"
                    fill="none"
                  />
                ))}
                {ends.map(({ stop }) => {
                  const { x, y } = project(stop.point);
                  return (
                    <circle
                      key={stop.id}
                      cx={x}
                      cy={y}
                      r="4"
                      fill="#152439"
                      stroke="white"
                      strokeWidth="1.5"
                    />
                  );
                })}
                {edgeLabels(ends, project, size, name)}
              </>
            )}
          </MapPreview>
          {centre && (
            <fieldset>
              <legend>{t(`Direction from ${name(centre)}`, `${name(centre)} बाट दिशा`)}</legend>
              {[null, 0, 1, 2, 3].map((sector) =>
                sector === null || terminals.some((s) => s.area === sector) ? (
                  <button
                    type="button"
                    key={sector ?? "all"}
                    aria-pressed={area === sector}
                    onClick={({ currentTarget }) => {
                      setArea(sector);
                      showBelow(currentTarget);
                    }}
                  >
                    {sector === null ? t("All", "सबै") : compass[sector]}
                  </button>
                ) : null,
              )}
            </fieldset>
          )}
        </div>
        <h3 className="section-label" aria-live="polite">
          {t(
            ends.length === 1 ? "1 terminal" : `${ends.length} terminals`,
            `${ends.length} अन्तिम बिसौनी`,
          )}
          {area !== null && t(" · farthest first", " · टाढाबाट सुरु")}
        </h3>
        <Results
          key={area ?? "all"}
          items={ends}
          continuous
          more={t("Show more terminals", "थप अन्तिम बिसौनी हेर्नुहोस्")}
          render={({ stop, routes }) => (
            <StopRow
              key={stop.id}
              stop={stop}
              direct={direct && (direct.get(stop.id) ?? [])}
              lines={routes}
              onSelect={() => pick(stop)}
            />
          )}
        />
      </div>
    </Modal>
  );
}
