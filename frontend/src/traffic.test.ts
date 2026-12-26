import { expect, test } from "bun:test";
import { indexNetwork, type TrackedVehicle, travelMs } from "@aayo/transit";
import { routes, stops } from "@aayo/transit/network";
import { trafficSections } from "./traffic";

test("traffic follows the selected direction, in stop order, with the planner's travel times", () => {
  const line = indexNetwork({ routes, stops, demo: false }).lines.get("B1");
  if (!line) throw new Error("Missing B1");
  const speed = line.route.speed;
  const inbound: TrackedVehicle = {
    id: "one",
    name: "Return",
    routeId: line.route.id,
    point: line.stops[3].point,
    distance: line.offsets[3],
    direction: -1,
    heading: 0,
    speed,
    recordedAt: Date.UTC(2026, 0, 1),
    offRoute: false,
    traffic: { 0: speed * 0.8, 1: speed * 0.5, 2: 0 },
  };
  const unrelated: TrackedVehicle[] = [
    { ...inbound, direction: 1 },
    { ...inbound, routeId: "B2" },
    { ...inbound, offRoute: true },
  ];
  expect(trafficSections(line, -1, unrelated)).toEqual([]);
  const sections = trafficSections(line, -1, [...unrelated, inbound]);
  expect(sections.map((s) => s.level.label)).toEqual(["Heavy", "Slow", "Flowing"]);
  for (const [n, section] of sections.entries()) {
    const i = 2 - n;
    expect(section.from).toBe(line.stops[i + 1]);
    expect(section.to).toBe(line.stops[i]);
    const span = line.offsets[i + 1] - line.offsets[i];
    expect(section.ms).toBe(travelMs(line, span, inbound, i));
    expect(section.delay).toBe(section.ms - travelMs(line, span));
  }
});
