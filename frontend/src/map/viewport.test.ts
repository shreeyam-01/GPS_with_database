import { expect, test } from "bun:test";
import type { Point } from "@aayo/transit";
import { routes } from "@aayo/transit/network";
import { constrain, fit, inMap, preview, scaleBar, screen, world, zoom } from "./viewport";

const size = { width: 390, height: 380 };
const stop: Point = [85.31622, 27.70615];

test("wheel and pinch keep the street below the gesture fixed", () => {
  const initial = fit([stop], size);
  const point: Point = [85.31987, 27.71514];
  const anchor = screen(point, initial, size);
  const closer = zoom(initial, size, 1.7, anchor);
  const same = screen(point, closer, size);
  expect(same.x).toBeCloseTo(anchor.x, 7);
  expect(same.y).toBeCloseTo(anchor.y, 7);
  const far = zoom(closer, size, 1 / 1.7, anchor);
  expect(far.x).toBeCloseTo(initial.x, 7);
  expect(far.y).toBeCloseTo(initial.y, 7);
});

test("pan is bounded by Greater Kathmandu but both terminals fit on small screens", () => {
  const edge = constrain({ x: 1e6, y: -1e6, scale: 2 }, size);
  const ne = world([85.53, 27.83]);
  expect(edge.x + size.width / (2 * edge.scale)).toBeCloseTo(ne.x);
  expect(edge.y - size.height / (2 * edge.scale)).toBeCloseTo(ne.y);
  for (const viewport of [size, { width: 320, height: 176 }, { width: 1110, height: 560 }]) {
    for (const route of routes) {
      const view = fit(route.shape, viewport);
      for (const point of [route.shape[0], route.shape[route.shape.length - 1]]) {
        const { x, y } = screen(point, view, viewport);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(viewport.width);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(viewport.height);
      }
    }
  }
});

test("distance bar stays in metres at street zoom and in km at valley zoom", () => {
  expect(scaleBar(0.118)).toEqual({ label: "500 m", width: 59 });
  expect(scaleBar(0.014)).toEqual({ label: "5 km", width: 70 });
  expect(scaleBar(0.014, 60)).toEqual({ label: "2 km", width: 28 });
});

test("route previews keep both terminals and bends clear of the credit link", () => {
  for (const frame of [
    { width: 220, height: 132 },
    { width: 318, height: 165 },
    { width: 482, height: 204 },
  ]) {
    for (const { shape } of routes) {
      const view = preview(shape, frame);
      const path = shape.map((point) => screen(point, view, frame));
      expect(
        path.every(({ x, y }) => x > 17 && x < frame.width - 17 && y > 17 && y < frame.height - 41),
      ).toBe(true);
    }
    const bay = preview(routes[0].shape, frame, stop);
    expect(screen(stop, bay, frame).y).toBeCloseTo(frame.height / 2 - 12, 6);
  }
});

test("a selected fix is visible up to each map edge, with wider GPS bounds kept distinct", () => {
  for (const x of [85.17, 85.53]) {
    for (const y of [27.54, 27.83]) {
      const point: Point = [x, y];
      expect(inMap(point)).toBe(true);
      const pin = screen(point, fit([point], size, 0.28), size);
      expect(pin.x).toBeGreaterThan(99);
      expect(pin.x).toBeLessThan(size.width - 99);
      expect(pin.y).toBeGreaterThan(124);
      expect(pin.y).toBeLessThan(size.height - 124);
    }
  }
  expect(inMap([85.55, 27.705])).toBe(false);
  expect(inMap([85.32, 27.84])).toBe(false);
});

test("short paths use street zoom without changing the ceiling for longer corridors", () => {
  const east: Point = [85.31722, 27.70615];
  const view = fit([stop, east], size, 0.36, true);
  expect(screen(east, view, size).x - screen(stop, view, size).x).toBeGreaterThan(140);
  expect(fit([stop, [85.32222, 27.70615]], size, 0.36, true).scale).toBe(0.36);
  expect(fit([stop, east], size).scale).toBe(0.17);
});

test("auto-fit leaves room for the search bar, map tools and sheet across the pilot", () => {
  for (const viewport of [
    { width: 320, height: 251 },
    { width: 390, height: 376 },
    { width: 257, height: 257 },
    { width: 443, height: 526 },
  ]) {
    for (const route of routes) {
      const view = fit(route.shape, viewport, 0.36, true);
      for (const point of [route.shape[0], route.shape[route.shape.length - 1]]) {
        const { x, y } = screen(point, view, viewport);
        expect(x).toBeGreaterThan(77);
        expect(x).toBeLessThan(viewport.width - (viewport.width === 257 ? 66 : 81));
        expect(y).toBeGreaterThan(74);
        expect(y).toBeLessThan(viewport.height - 53);
        if (viewport.height > 350) expect(y).toBeGreaterThan(119);
      }
    }
  }
});

test("a route spanning the extract keeps both pins on screen, even at minimum zoom", () => {
  const terminals: Point[] = [
    [85.17, 27.83],
    [85.53, 27.54],
  ];
  const view = fit(terminals, size, 0.36, true);
  for (const terminal of terminals) {
    const { x, y } = screen(terminal, view, size);
    expect(x).toBeGreaterThan(81);
    expect(x).toBeLessThan(size.width - 81);
    expect(y).toBeGreaterThan(119);
    expect(y).toBeLessThan(size.height - 53);
  }
  const center = { x: size.width / 2, y: size.height / 2 };
  expect(zoom(view, size, 0.8, center)).toEqual(view);
  expect(zoom(view, size, 1.5, center).scale).toBeGreaterThan(view.scale);
});
