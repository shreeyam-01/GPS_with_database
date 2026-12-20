import type { Point } from "@aayo/transit";
import { type Camera, type Size, world } from "./viewport";

type Kind = "city" | "district" | "place" | "airport" | "landmark";
type Geography = {
  roads: Record<"major" | "primary" | "secondary" | "local", Point[][]>;
  rivers: Point[][];
  parks: Point[][];
  airport: Point[][];
  water: Point[][];
  labels: { name: string; lat: number; lon: number; kind: Kind }[];
};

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

export async function loadGeography() {
  const response = await fetch("/valley.json");
  if (!response.ok) throw new Error("Street map unavailable");
  const { roads, parks, airport, water, rivers, labels } = (await response.json()) as Geography;
  return {
    local: path(roads.local),
    secondary: path(roads.secondary),
    primary: path(roads.primary),
    major: path(roads.major),
    airport: path(airport),
    parks: path(parks),
    water: path(water),
    rivers: path(rivers),
    labels: labels.map((l) => ({ ...world([l.lon, l.lat]), name: l.name, kind: l.kind })),
  };
}
export type GeographyPaths = Awaited<ReturnType<typeof loadGeography>>;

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

export function paintBase(canvas: HTMLCanvasElement, size: Size, view: Camera, g: GeographyPaths) {
  const ctx = setup(canvas, size, view);
  if (!ctx) return;
  const { scale } = view;
  const unit = 1 / scale;
  const weight = Math.min(2.1, Math.max(0.65, Math.sqrt(scale / 0.145)));
  ctx.fillStyle = "#cfe7ca";
  ctx.fill(g.parks);
  ctx.fillStyle = "#dcdfe8";
  ctx.fill(g.airport);
  ctx.fillStyle = "#a6d6ef";
  ctx.fill(g.water);
  stroke(ctx, g.rivers, "#a6d6ef", unit * weight * 4.3);
  stroke(ctx, g.local, "#fff", unit * weight * 1.25);
  for (const [roads, width] of [
    [g.secondary, 2.7],
    [g.primary, 4.7],
    [g.major, 6.5],
  ] as const) {
    stroke(ctx, roads, "#d8d9d4", unit * (weight * width + 1.4));
    stroke(ctx, roads, width > 5 ? "#fff6d8" : "#fffefa", unit * weight * width);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const boxes: { x: number; y: number; radius: number }[] = [];
  for (const label of g.labels) {
    if ((label.kind === "landmark" || label.kind === "place") && scale < 0.088) continue;
    const x = (label.x - view.x) * scale + size.width / 2,
      y = (label.y - view.y) * scale + size.height / 2;
    if (x < -60 || x > size.width + 60 || y < -10 || y > size.height + 10) continue;
    const city = label.kind === "city",
      district = label.kind === "district";
    const text = city ? label.name.toUpperCase() : label.name;
    const px = city ? 17 : district ? 13 : 11.5;
    ctx.font = `${city ? 690 : district ? 620 : 525} ${px * unit}px "Inter Variable", sans-serif`;
    const radius = (ctx.measureText(text).width * scale) / 2 + 8;
    if (boxes.some((box) => Math.abs(box.y - y) < 23 && Math.abs(box.x - x) < radius + box.radius))
      continue;
    boxes.push({ x, y, radius });
    ctx.lineWidth = 3 * unit;
    ctx.strokeStyle = "rgba(255,255,255,.88)";
    ctx.fillStyle = city
      ? "#697687"
      : district
        ? "#526171"
        : label.kind === "landmark"
          ? "#8a664b"
          : "#617084";
    ctx.strokeText(text, label.x, label.y);
    ctx.fillText(text, label.x, label.y);
  }
}
