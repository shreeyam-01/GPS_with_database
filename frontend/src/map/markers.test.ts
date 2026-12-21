import { expect, test } from "bun:test";
import type { Stop, TrackedVehicle } from "@aayo/transit";
import { freeMotions, nearestBox, pinLabels, place, type Viewport } from "./markers";
import type { Motion } from "./motion";
import { fit, screen } from "./viewport";

const size: Viewport = { width: 390, height: 376, controls: [] };
const bus: TrackedVehicle = {
  id: "test",
  name: "Valley One",
  routeId: "B1",
  point: [85.31622, 27.70615],
  heading: 90,
  speed: 17,
  distance: 0,
  direction: 1,
  recordedAt: 0,
  offRoute: false,
};
const view = fit([bus.point], size);
const center = screen(bus.point, view, size);

function straight(from: TrackedVehicle[], to: TrackedVehicle): Motion {
  const before = from.find((v) => v.id === to.id);
  if (!before) throw new Error("Missing start");
  return {
    duration: 650,
    frames: [
      { ...screen(before.point, view, size), offset: 0 },
      { ...screen(to.point, view, size), offset: 1 },
    ],
  };
}

function symbol(name: string, dx: number, dy: number) {
  const stop: Stop = { id: name, name, nameNe: name, point: bus.point };
  return { stop, xy: { x: center.x + dx, y: center.y + dy } };
}

test("a stop near a vehicle keeps a full target around the original dot", () => {
  const near = symbol("near", 28, 0);
  const covered = symbol("covered", -10, 0);
  const { markers, stopButtons } = place([bus], view, size, [], [], [near, covered]);
  expect(markers[0].box).toEqual({ ...center, w: 20, h: 20 });
  expect(stopButtons.has(covered.stop)).toBe(false);
  const target = stopButtons.get(near.stop);
  if (!target) throw new Error("Missing adjacent stop");
  expect(target.x - 12).toBeGreaterThan(center.x + 19);
  expect(Math.hypot(target.x - near.xy.x, target.y - near.xy.y)).toBeLessThanOrEqual(6);
  expect(place([], view, size, [], [], [near, covered]).stopButtons.size).toBe(2);
});

test("a 24px stop target can meet the sheet edge but cannot overlap it", () => {
  const frame = { ...size, controls: [{ ...center, w: 150, h: 13 }] };
  const fits = symbol("fits", 0, -19);
  const crowded = symbol("crowded", 60, -18.5);
  const { stopButtons } = place([], view, frame, [], [], [fits, crowded]);
  expect(stopButtons.get(fits.stop)?.y).toBe(center.y - 25);
  expect(stopButtons.has(crowded.stop)).toBe(false);
});

test("vehicle motion avoids stops at the old position and between two clear endpoints", () => {
  const moving: TrackedVehicle = { ...bus, point: [85.32222, 27.70615] };
  const after = place([moving], view, size, [], [], []);
  const plan = (unit: TrackedVehicle) => straight([bus], unit);
  const starts = freeMotions(after.markers, after.occupied, plan, size);
  expect(starts.movements.get(bus.id)?.frames[0]).toMatchObject(center);
  const path = starts.reserved.at(-1);
  if (!path) throw new Error("Missing space reserved for the moving vehicle");
  expect(path.x - path.w).toBeCloseTo(center.x - 20);
  expect(path.x + path.w).toBeCloseTo(after.markers[0].box.x + 20);
  for (const dx of [0, 50]) {
    const stop = symbol("crossing", dx, 0);
    const frame = place([moving], view, size, [], [], [stop]);
    expect(frame.stopButtons.has(stop.stop)).toBe(true);
    expect(freeMotions(frame.markers, frame.occupied, plan, size).movements.size).toBe(0);
  }
});

test("two moving vehicle buttons cannot sweep across each other", () => {
  const other = { ...bus, id: "second" };
  const before = place(
    [
      { ...bus, point: [85.31122, 27.70615] },
      { ...other, point: [85.31622, 27.71015] },
    ],
    view,
    size,
    [],
    [],
    [],
  );
  const after = place(
    [
      { ...bus, point: [85.32122, 27.70615] },
      { ...other, point: [85.31622, 27.70215] },
    ],
    view,
    size,
    [],
    [],
    [],
  );
  expect(before.markers).toHaveLength(2);
  expect(after.markers).toHaveLength(2);
  const starts = freeMotions(
    after.markers,
    after.occupied,
    (v) =>
      straight(
        before.markers.map((m) => m.vehicle),
        v,
      ),
    size,
  );
  expect([...starts.movements.keys()]).toEqual([bus.id]);
  expect(starts.reserved).toHaveLength(3);
  expect(after.occupied).toHaveLength(2);
});

test("the whole bend and moving name stay clear of selectable stops and controls", () => {
  const motion = straight([bus], { ...bus, point: [85.32022, 27.70615] });
  motion.frames.splice(1, 0, { offset: 0.5, x: center.x + 30, y: center.y - 55 });
  const bend = symbol("at bend", 30, -55);
  const label = symbol("under moving label", 132, 42);
  const layout = place([], view, size, [], [], [bend, label], bus, motion);
  expect(layout.markers[0].motion).toBe(motion);
  expect(layout.markers[0].tag).toBe("below");
  expect(layout.stopButtons.size).toBe(0);
  const barrier = { ...size, controls: [{ ...bend.xy, w: 15, h: 15 }] };
  expect(place([], view, barrier, [], [], [], bus, motion).markers[0].motion).toBeUndefined();
  // Without a followed vehicle the stop is available and the move is skipped.
  const other = place([bus], view, size, [], [], [bend]);
  expect(other.stopButtons.has(bend.stop)).toBe(true);
  expect(freeMotions(other.markers, other.occupied, () => motion, size).movements.size).toBe(0);
});

test("the first visible vehicle leaves room for a transfer before a second vehicle", () => {
  const pins = [
    { x: 50, y: center.y },
    { x: 340, y: center.y },
  ];
  const labels = pinLabels(pins, [74, 74], size);
  const second: TrackedVehicle = { ...bus, id: "second", point: [85.32122, 27.70615] };
  const change = symbol("change", 84, 0);
  const fleet = [bus, second];
  expect(place(fleet, view, size, pins, labels, []).markers).toHaveLength(2);
  const { markers, stopButtons } = place(fleet, view, size, pins, labels, [change]);
  expect(markers.map(({ vehicle }) => vehicle.id)).toEqual([bus.id]);
  expect(stopButtons.has(change.stop)).toBe(true);
});

test("a vehicle waiting at a change stays visible without covering the connecting stop", () => {
  const pins = [symbol("from", -120, 0).xy, symbol("to", 120, 0).xy];
  const change = { ...symbol("change", 0, 0), transfer: "M6" };
  const nearby = symbol("nearby", 2, 0);
  const labels = pinLabels(pins, [80, 80], size);
  const { markers, stopButtons } = place([bus], view, size, pins, labels, [nearby, change]);
  expect(stopButtons.get(change.stop)).toMatchObject(center);
  expect(stopButtons.has(nearby.stop)).toBe(false);
  expect(markers).toHaveLength(1);
  expect(markers[0].anchor).toEqual(center);
  const { x, y } = markers[0].box;
  expect(Math.max(Math.abs(x - center.x), Math.abs(y - center.y))).toBeGreaterThanOrEqual(32);
});

test("terminal names can point sideways to leave the connecting stop visible", () => {
  const phone = {
    width: 320,
    height: 251,
    controls: [
      { x: 160, y: 35, w: 147, h: 23 },
      { x: 160, y: 230, w: 160, h: 16 },
    ],
  };
  const pins = [
    { x: 146, y: 85 },
    { x: 160, y: 169 },
  ];
  const change = { x: 153, y: 118 };
  const labels = pinLabels(pins, [92, 75], phone, [change]);
  for (const [i, label] of labels.entries()) {
    if (!label?.side) throw new Error("The vertical positions cover the change");
    expect(label.y).toBe(pins[i].y);
    expect(Math.abs(label.x - pins[i].x) - label.w).toBe(18);
    expect(label.x - label.w).toBeGreaterThanOrEqual(5);
    expect(label.x + label.w).toBeLessThanOrEqual(315);
  }
  const transfer = { stop: symbol("change", 0, 0).stop, xy: change, transfer: "M6" };
  const { stopButtons } = place([], view, phone, pins, labels, [transfer]);
  expect(stopButtons.has(transfer.stop)).toBe(true);

  // A little more room allows a full name beside the ring on the row above.
  const shifted = pinLabels(pins, [92, 75], phone, [{ x: 132, y: 118 }])[1];
  if (!shifted) throw new Error("Missing destination name");
  expect(shifted.y).toBeLessThan(pins[1].y);
  expect(shifted.x - shifted.w).toBeGreaterThan(132 + 6);
  expect(shifted.x - shifted.w).toBeLessThanOrEqual(pins[1].x - 12);
  expect(shifted.w * 2).toBe(75);
});

test("neighbouring endpoints share no tap area even if their dots overlap", () => {
  const pins = [center, symbol("end", -12, 16).xy];
  const labels = pinLabels(pins, [92, 75], size, [symbol("change", 0, 140).xy]);
  const { pinButtons, occupied } = place([], view, size, pins, labels, []);
  expect(pinButtons).toEqual([true, "caption"]);
  if (!labels[1]) throw new Error("Missing destination name");
  expect(occupied).toContain(labels[1]);
  expect(place([], view, size, pins, [], []).pinButtons).toEqual([true, false]);
});

test("a crowded map uses a nearby gap for a tethered target or leaves it off the map", () => {
  const target = { x: 100, y: 95, w: 20, h: 20 };
  const controls = [
    { x: 60, y: 100, w: 60, h: 100 },
    { x: 184, y: 100, w: 16, h: 100 },
    { x: 145, y: 70, w: 25, h: 70 },
  ];
  const frame = { width: 200, height: 200 };
  expect(nearestBox(target, frame, controls, 90)).toEqual({ x: 141, y: 161, w: 20, h: 20 });
  expect(nearestBox(target, frame, controls, 65)).toBeUndefined();
  expect(nearestBox({ ...target, w: 30 }, frame, controls, 90)).toBeUndefined();
  expect(nearestBox({ ...target, x: 15 }, frame, [], 12)).toEqual({ ...target, x: 21 });
});

test("route order breaks ties for crowded stops and preserves the selected vehicle tag", () => {
  const first = symbol("first", -90, 0);
  const second = symbol("second", -88, 4);
  const underTag = symbol("under tag", 0, 42);
  const stops = [first, second, underTag];
  const selected = place([bus], view, size, [], [], stops, bus);
  expect([...selected.stopButtons.keys()]).toEqual([first.stop]);
  expect(selected.markers).toHaveLength(1);
  expect(place([bus], view, size, [], [], stops).stopButtons.has(underTag.stop)).toBe(true);
});

test("panning beneath the controls never leaves a covered target in the tab order", () => {
  const toolbar = { ...center, w: 20, h: 20 };
  const covered = { ...size, controls: [toolbar] };
  const pins = [center, { x: center.x + 80, y: center.y }];
  const labels = pinLabels(pins, [100, 100], covered);
  expect(place([], view, covered, pins, labels, []).pinButtons).toEqual([false, true]);
  expect(place([], view, covered, [], [], [], bus).markers).toHaveLength(0);
  const nearBottom = { ...view, y: view.y - (center.y - 30) / view.scale };
  const { markers } = place([], nearBottom, size, [], [], [], bus);
  expect(markers[0].tag).toBe("above");
  expect(place([], view, size, [], [], [], bus).markers[0].tag).toBe("below");
});

test("a shuttle at the terminal stays tethered to its fix only when all vehicles are covered", () => {
  const pins = [center, { x: center.x + 140, y: center.y }];
  const labels = pinLabels(pins, [90, 90], size);
  const { markers } = place([bus], view, size, pins, labels, []);
  expect(markers).toHaveLength(1);
  expect(markers[0].anchor).toEqual(center);
  const { x, y } = markers[0].box;
  expect(Math.hypot(x - center.x, y - center.y)).toBe(40);
  const other: TrackedVehicle = { ...bus, id: "other", point: [85.31622, 27.70115] };
  const visible = place([bus, other], view, size, pins, labels, []);
  expect(visible.markers).toHaveLength(1);
  expect(visible.markers[0].vehicle).toBe(other);
  expect(visible.markers[0].anchor).toBeUndefined();
});

test("a stop pin cannot hide the only nearby arrival on a narrow phone", () => {
  const phone = { width: 320, height: 251, controls: [{ x: 160, y: 35, w: 147, h: 23 }] };
  const view = fit([bus.point], phone, 0.118);
  const pin = screen(bus.point, view, phone);
  const labels = pinLabels([pin], [120], phone);
  const { pinButtons, markers } = place([bus], view, phone, [pin], labels, []);
  expect(pinButtons).toEqual([true]);
  expect(markers).toHaveLength(1);
  expect(markers[0].anchor).toEqual(pin);
  expect(Math.hypot(markers[0].box.x - pin.x, markers[0].box.y - pin.y)).toBe(40);
});

test("short phone layouts share a row between terminal names without clipping either", () => {
  const phone = {
    width: 320,
    height: 251,
    controls: [
      { x: 160, y: 35, w: 147, h: 23 },
      { x: 286, y: 90, w: 21, h: 21 },
      { x: 287, y: 180, w: 20, h: 44 },
    ],
  };
  const pins = [
    { x: 84, y: 106 },
    { x: 233, y: 91 },
  ];
  for (const reverse of [false, true]) {
    const widths = [67, 130];
    const labels = reverse
      ? pinLabels([...pins].reverse(), [...widths].reverse(), phone).reverse()
      : pinLabels(pins, widths, phone);
    const [a, b] = labels;
    if (!a || !b) throw new Error("Both terminals need a label");
    expect(a.below && b.below).toBe(true);
    expect([a.w * 2, b.w * 2]).toEqual(widths);
    expect(a.x + a.w).toBeLessThan(b.x - b.w);
    expect(b.x + b.w).toBeLessThan(265);
    expect(Math.abs(a.x - pins[0].x)).toBeLessThan(a.w);
    expect(Math.abs(b.x - pins[1].x)).toBeLessThan(b.w);
  }
});
