import type { Point } from "@aayo/transit";
import { type Camera, type Size, world, type XY } from "./viewport";

type Kind = "city" | "district" | "place" | "airport" | "landmark" | "road";
type Label = { name: string; lat: number; lon: number; kind: Kind; angle?: number };
export type MapLabel = Pick<Label, "name" | "kind" | "angle"> & XY;
export const DETAIL_SCALE = 0.46;
type Geography = {
  roads: Record<"major" | "primary" | "secondary" | "local", Point[][]>;
  rivers: Point[][];
  parks: Point[][];
  airport: Point[][];
  water: Point[][];
  labels: Label[];
};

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

type Cell = { shape: Path2D; left: number; right: number; top: number; bottom: number };

/** Batch neighboring paths but keep the true extent, including roads crossing a cell edge. */
function cells(lines: Point[][]) {
  const index = new Map<string, Cell>();
  for (const line of lines) {
    const start = world(line[0]);
    const key = `${Math.floor(start.x / 800)}:${Math.floor(start.y / 800)}`;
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

export async function loadDetail() {
  const response = await fetch("/streets.json", { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error("Street detail unavailable");
  const { roads, labels } = (await response.json()) as { roads: Point[][]; labels: Label[] };
  return { roads: cells(roads), labels: labels.map(label) };
}

export async function loadGeography() {
  const response = await fetch("/valley.json", { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error("Street map unavailable");
  const { roads, parks, airport, water, rivers, labels } = (await response.json()) as Geography;
  return {
    local: cells(roads.local),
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
export type GeographyPaths = Awaited<ReturnType<typeof loadGeography>>;
export type DetailPaths = Awaited<ReturnType<typeof loadDetail>>;

export function setup(canvas: HTMLCanvasElement, size: Size, view: Camera) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(size.width * ratio),
    height = Math.round(size.height * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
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
  detail?: DetailPaths,
) {
  const ctx = setup(canvas, size, view);
  if (!ctx) return;
  const { scale } = view;
  const unit = 1 / scale;
  const dx = (size.width / 2 + 10) * unit,
    dy = (size.height / 2 + 10) * unit;
  const visible = (cell: Cell) =>
    cell.left < view.x + dx &&
    cell.right > view.x - dx &&
    cell.top < view.y + dy &&
    cell.bottom > view.y - dy;
  const weight = Math.min(2.1, Math.max(0.65, Math.sqrt(scale / 0.145)));
  ctx.fillStyle = "#c9e5c8";
  for (const cell of g.parks) if (visible(cell)) ctx.fill(cell.shape);
  ctx.fillStyle = "#dcdfe8";
  ctx.fill(g.airport);
  ctx.fillStyle = "#a6d6ef";
  ctx.fill(g.water);
  stroke(ctx, g.rivers, "#a6d6ef", unit * weight * 4.3);
  if (detail)
    for (const cell of detail.roads)
      if (visible(cell)) stroke(ctx, cell.shape, "#fffffff2", unit * weight * 0.95);
  if (scale > 0.038)
    for (const cell of g.local)
      if (visible(cell)) stroke(ctx, cell.shape, "#fff", unit * weight * 1.48);
  const roads = (shape: Path2D, width: number) => {
    stroke(ctx, shape, "#d4d6d0", unit * (weight * width + 1.4));
    stroke(ctx, shape, width > 5 ? "#ffeebc" : "#fffefa", unit * weight * width);
  };
  for (const cell of g.secondary) if (visible(cell)) roads(cell.shape, 2.9);
  roads(g.primary, 4.7);
  roads(g.major, 6.7);
}

type Box = XY & { w: number; h: number };

export function paintLabels(
  ctx: CanvasRenderingContext2D,
  size: Size,
  view: Camera,
  labels: MapLabel[],
  pins: XY[],
  markers: XY[],
  mobile: boolean,
) {
  const { scale } = view;
  const boxes: Box[] = [
    ...pins.map(({ x, y }) => ({ x, y: y - 24, w: 76, h: 40 })),
    ...markers.map(({ x, y }) => ({ x, y, w: 22, h: 22 })),
  ];
  if (mobile) {
    boxes.push(
      { x: size.width / 2, y: 33, w: size.width / 2, h: 32 },
      { x: size.width - 32, y: 96, w: 29, h: 26 },
    );
  } else {
    boxes.push({ x: 144, y: 44, w: 135, h: 29 }, { x: size.width - 44, y: 45, w: 28, h: 28 });
  }
  boxes.push({
    x: size.width - 38,
    y: size.height - (mobile ? 81 : 134),
    w: 34,
    h: mobile ? 54 : 110,
  });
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
