import type { Point, Stop } from "@aayo/transit";
import { decode, type Label, type Valley, valleyPaths } from "./coordinates";
import { type Box, nearestBox, type SymbolPoint, type Viewport } from "./markers";
import { CELL_METRES, type Tile, visibleArea } from "./tiles";
import { type Camera, type Size, world, type XY } from "./viewport";

declare const __AAYO_MAPS__: { valley: string; streets: string };
export type MapLabel = Pick<Label, "name" | "kind" | "angle"> & XY;

function label(l: Label): MapLabel {
  return { ...world([l.lon, l.lat]), name: l.name, kind: l.kind, angle: l.angle };
}

export function path(lines: Point[][]) {
  const result = new Path2D();
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const { x, y } = world(line[i]);
      if (i === 0) result.moveTo(x, y);
      else result.lineTo(x, y);
    }
  }
  return result;
}

export type Cell = { shape: Path2D; left: number; right: number; top: number; bottom: number };

/** Batch neighboring paths but keep the true extent, including roads crossing a cell edge. */
function cells(lines: Point[][]) {
  const index = new Map<string, Cell>();
  for (const line of lines) {
    const start = world(line[0]);
    const key = `${Math.floor(start.x / CELL_METRES)}:${Math.floor(start.y / CELL_METRES)}`;
    let cell = index.get(key);
    if (!cell) {
      cell = {
        shape: new Path2D(),
        left: Infinity,
        right: -Infinity,
        top: Infinity,
        bottom: -Infinity,
      };
      index.set(key, cell);
    }
    for (let i = 0; i < line.length; i++) {
      const { x, y } = world(line[i]);
      cell.left = Math.min(cell.left, x);
      cell.right = Math.max(cell.right, x);
      cell.top = Math.min(cell.top, y);
      cell.bottom = Math.max(cell.bottom, y);
      if (i === 0) cell.shape.moveTo(x, y);
      else cell.shape.lineTo(x, y);
    }
  }
  return [...index.values()];
}

async function readLayer<T>(url: string) {
  // A road tile can identify the area being viewed. Keep account cookies and
  // the selected stop or trip URL off these public asset requests.
  const response = await fetch(import.meta.env.BASE_URL + url.slice(1), {
    mode: "same-origin",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error("Street map unavailable");
  return response.json() as Promise<T>;
}
export async function loadRoads(url: string) {
  return cells(decode(await readLayer<number[][]>(url)));
}
export async function loadDetail() {
  const { labels, tiles } = await readLayer<{ labels: Label[]; tiles: Tile[] }>(
    __AAYO_MAPS__.streets,
  );
  return { tiles, labels: labels.map(label) };
}

export async function loadGeography() {
  const base = await readLayer<Valley<number[]> & { tiles: Tile[] }>(__AAYO_MAPS__.valley);
  const { roads, parks, airport, water, rivers, labels } = valleyPaths(base, decode);
  return {
    tiles: base.tiles,
    secondary: cells(roads.secondary),
    primary: path(roads.primary),
    major: path(roads.major),
    airport: path(airport),
    parks: cells(parks),
    water: path(water),
    rivers: path(rivers),
    labels: labels.map(label),
  };
}
export const geographyQuery = {
  queryKey: ["geography"],
  queryFn: loadGeography,
  staleTime: Infinity,
  structuralSharing: false,
  networkMode: "always" as const,
};
export type GeographyPaths = Awaited<ReturnType<typeof loadGeography>>;

// Drawing both layers can stall Android WebView long enough to turn the
// next tap into a long press. Limit the software canvas hint to WebView:
// applying it to every touch device slowed panning in WebKit.
const androidWebView = globalThis.navigator?.userAgent.includes("; wv)");

export function setup(canvas: HTMLCanvasElement, size: Size, view: Camera) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(size.width * ratio),
    height = Math.round(size.height * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", androidWebView ? { willReadFrequently: true } : undefined);
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.translate(size.width / 2, size.height / 2);
  ctx.scale(view.scale, view.scale);
  ctx.translate(-view.x, -view.y);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  return ctx;
}

function stroke(ctx: CanvasRenderingContext2D, shape: Path2D, color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(shape);
}

export function paintBase(
  canvas: HTMLCanvasElement,
  size: Size,
  view: Camera,
  g: GeographyPaths,
  local: Cell[],
  detail: Cell[],
) {
  const ctx = setup(canvas, size, view);
  if (!ctx) return;
  const { scale } = view;
  const unit = 1 / scale;
  const visible = visibleArea(view, size);
  const weight = Math.min(2.1, Math.max(0.65, Math.sqrt(scale / 0.145)));
  ctx.fillStyle = "#c9e5c8";
  for (const cell of g.parks) if (visible(cell)) ctx.fill(cell.shape);
  ctx.fillStyle = "#dcdfe8";
  ctx.fill(g.airport);
  ctx.fillStyle = "#a6d6ef";
  ctx.fill(g.water);
  stroke(ctx, g.rivers, "#a6d6ef", unit * weight * 4.3);
  for (const cell of detail)
    if (visible(cell)) stroke(ctx, cell.shape, "#fffffff2", unit * weight * 0.95);
  for (const cell of local)
    if (visible(cell)) stroke(ctx, cell.shape, "#fff", unit * weight * 1.48);
  const roads = (shape: Path2D, width: number) => {
    stroke(ctx, shape, "#d4d6d0", unit * (weight * width + 1.4));
    stroke(ctx, shape, width > 5 ? "#ffeebc" : "#fffefa", unit * weight * width);
  };
  for (const cell of g.secondary) if (visible(cell)) roads(cell.shape, 2.9);
  roads(g.primary, 4.7);
  roads(g.major, 6.7);
}

let ruler: CanvasRenderingContext2D | null | undefined;
/** Keep each label inside its stop button so tapping the name works too.
 * Reserve it before painting street labels, clear of controls and vehicles. */
export function placeStopNames(
  size: Viewport,
  symbols: SymbolPoint[],
  stops: ReadonlyMap<Stop, XY>,
  occupied: Box[],
  ne: boolean,
  road: Box[] = [],
) {
  const captions = new Map<Stop, Box & { compact?: string }>();
  const buttons = new Map(stops);
  const boxes = [...occupied];
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return { boxes, captions, buttons };
  const font = (ne ? 13 : 12) * (size.textScale ?? 1);
  ruler.font = `670 ${font}px "Inter Variable", "Noto Sans Devanagari Variable", sans-serif`;
  const h = Math.max(12, Math.ceil(font * 0.8));
  for (const { xy, stop, transfer } of symbols) {
    if (!transfer && !stops.has(stop)) continue;
    const text = ne ? stop.nameNe : stop.name;
    const w = ruler.measureText(text).width / 2 + (transfer ? 14 : 5);
    const positions = [
      [0, -h - 18],
      [0, h + 18],
      [w + 19, 0],
      [-w - 19, 0],
    ];
    if (transfer) {
      // Slide the name along the row or past a waiting vehicle.
      for (const dy of [-h - 14, h + 14, -h - 24, h + 24]) {
        positions.push([w - 9, dy], [9 - w, dy], [w + 20, dy], [-w - 20, dy]);
      }
    }
    let candidate: Box | undefined;
    let compact: string | undefined;
    for (const [dx, dy] of positions) {
      const x = transfer ? Math.max(w + 3, Math.min(xy.x + dx, size.width - w - 3)) : xy.x + dx;
      const y = xy.y + dy;
      if (x < w || x > size.width - w || y < h || y > size.height - h) continue;
      if (transfer && Math.abs(x - xy.x) < w + 12 && Math.abs(dy) < h + 12) continue;
      const crosses = (b: Box) => Math.abs(b.x - x) < w + b.w && Math.abs(b.y - y) < h + b.h;
      if (boxes.some(crosses)) continue;
      candidate ??= { x, y, w, h };
      if (road.some(crosses)) continue;
      candidate = { x, y, w, h };
      break;
    }
    if (transfer && !candidate) {
      const ring = { ...xy, w: 12, h: 12 };
      const nearby = (w: number) => nearestBox({ ...xy, w, h }, size, [...boxes, ring], 105);
      candidate = nearby(w);
      // On a very short phone, the next route code or the change icon can
      // still fit. The button and trip list always give the full name.
      if (!candidate) {
        compact = transfer;
        candidate = nearby(ruler.measureText(transfer).width / 2 + 14);
      }
      if (!candidate && !buttons.has(stop)) {
        compact = "";
        // This target contains just the icon, even with enlarged text.
        candidate = nearestBox(ring, size, [...boxes, ring], 105);
      }
    }
    if (!candidate) continue;
    boxes.push(candidate);
    captions.set(stop, { ...candidate, compact });
    // Nearby changes can be less than one tap apart. In that case the
    // caption itself is the target; the dot stays at its geographic point.
    if (!buttons.has(stop)) buttons.set(stop, candidate);
  }
  return { boxes: boxes.concat(road), captions, buttons };
}

export function paintLabels(
  ctx: CanvasRenderingContext2D,
  size: Size,
  view: Camera,
  labels: MapLabel[],
  occupied: Box[],
) {
  const { scale } = view;
  const boxes = [...occupied];
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const named = new Set<string>();
  for (const label of labels) {
    const road = label.kind === "road";
    if (road && (scale < 0.115 || named.has(label.name))) continue;
    if ((label.kind === "landmark" || label.kind === "place") && scale < 0.088) continue;
    const x = (label.x - view.x) * scale + size.width / 2,
      y = (label.y - view.y) * scale + size.height / 2;
    if (x < 5 || x > size.width - 5 || y < 10 || y > size.height - 12) continue;
    const city = label.kind === "city",
      district = label.kind === "district";
    const text = city ? label.name.toUpperCase() : label.name;
    const px = city ? 16 : district ? 13 : road ? 10.5 : 11.5;
    ctx.font = `${city ? 690 : district ? 620 : 525} ${px}px "Inter Variable", sans-serif`;
    const radius = ctx.measureText(text).width / 2;
    const angle = ((label.angle ?? 0) * Math.PI) / 180;
    const w = Math.abs(Math.cos(angle)) * radius + 8,
      h = Math.abs(Math.sin(angle)) * radius + px / 2 + 4;
    if (x < w || x > size.width - w || y < h || y > size.height - h) continue;
    if (boxes.some((b) => Math.abs(b.y - y) < b.h + h && Math.abs(b.x - x) < b.w + w)) continue;
    boxes.push({ x, y, w, h });
    named.add(label.name);
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,255,255,.94)";
    ctx.fillStyle = city
      ? "#697687"
      : district
        ? "#526171"
        : label.kind === "landmark"
          ? "#8a664b"
          : road
            ? "#6a6660"
            : "#53647a";
    ctx.strokeText(text, 0, 0);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
}
