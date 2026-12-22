import { expect, test } from "bun:test";
import { along, directRoutes, directStops, indexNetwork } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { fitDirect, linePortion } from "./journey";
import { pinLabels, place, type Viewport, visible } from "./markers";
import { screen } from "./viewport";

const index = indexNetwork({ stops, routes, demo: true });

test("direct journeys frame both approaches even when the departure order changes", () => {
  const size = { width: 390, height: 378, controls: [] };
  const services = directRoutes(index, new Map(), "koteshwor", "tinkune");
  const bus = services.find((r) => r.line.route.id === "B1");
  const airport = services.find((r) => r.line.route.id === "B4");
  if (!bus || !airport) throw new Error("Missing pilot lines");
  const { points, stops } = linePortion(bus);
  expect(points[0]).toEqual(bus.to.point);
  expect(points.at(-1)).toEqual(bus.from.point);
  expect(stops).toEqual([bus.to, bus.from]);
  const widths = [92, 71];
  const view = fitDirect(points, services, size, widths);
  expect(fitDirect(points, services.toReversed(), size, widths)).toEqual(view);
  for (const { line, from, direction } of [bus, airport]) {
    const at = line.offsets[line.route.stops.indexOf(from.id)];
    const before = along(line, at - direction * 500);
    expect(visible(screen(before.point, view, size), size, 21)).toBe(true);
  }
});

test("each direct line keeps two labelled, tappable endpoints on the short phone map", () => {
  // The visible part of a 320 × 568 phone with the search bar, map tools,
  // attribution, scale and bottom sheet in their resting positions.
  const size: Viewport = {
    width: 320,
    height: 251,
    controls: [
      { x: 160, y: 35, w: 147, h: 23 },
      { x: 286, y: 90, w: 21, h: 21 },
      { x: 287, y: 180.5, w: 20, h: 43.5 },
      { x: 78, y: 226, w: 78, h: 12 },
      { x: 40, y: 203, w: 30, h: 8 },
      { x: 160, y: 244.5, w: 160, h: 6.5 },
    ],
  };
  const widths = [180, 180];
  for (const from of index.stops.keys()) {
    for (const to of directStops(index, from).keys()) {
      const services = directRoutes(index, new Map(), from, to);
      for (const route of services) {
        const view = fitDirect(linePortion(route).points, services, size, widths);
        const pins = [route.from, route.to].map((s) => screen(s.point, view, size));
        const labels = pinLabels(pins, widths, size);
        const { pinButtons } = place([], view, size, pins, labels, []);
        expect(labels.every(Boolean) && pinButtons.every(Boolean), `${from} → ${to}`).toBe(true);
      }
    }
  }
});
