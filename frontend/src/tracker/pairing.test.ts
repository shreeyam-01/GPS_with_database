import { expect, test } from "bun:test";
import type { SenderAssignment } from "@aayo/transit";
import { senderAccess } from "./pairing";

const assignment: SenderAssignment = {
  deviceId: "gps1",
  revision: "current",
  demo: false,
  vehicle: { id: "bus1", name: "Valley bus", routeId: "B1" },
  route: {
    code: "B1",
    mode: "bus",
    from: {
      id: "ratna-park",
      name: "Ratna Park",
      nameNe: "रत्न पार्क",
      point: [85.31622, 27.70615],
    },
    to: { id: "bhaktapur", name: "Bhaktapur", nameNe: "भक्तपुर", point: [85.43, 27.67] },
  },
};

test("only the selected credential is used and the displayed assignment contains no token", () => {
  const token = "a".repeat(43);
  const paired = { ...assignment, token, expiresAt: 123456 };
  expect(senderAccess(paired)).toEqual({ assignment: { ...assignment, expiresAt: 123456 }, token });
  const device = { id: "gps1", token: "b".repeat(43) };
  expect(senderAccess(paired, device)).toEqual({ assignment, token: device.token });
  expect(senderAccess(assignment, { ...device, id: "gps2" })).toEqual({ error: "failed" });
  for (const data of [
    null,
    {},
    assignment,
    { ...paired, token: "" },
    { ...paired, expiresAt: undefined },
    { ...paired, route: { ...assignment.route, to: null } },
    { ...paired, vehicle: {} },
  ])
    expect(senderAccess(data)).toEqual({ error: "failed" });
});
