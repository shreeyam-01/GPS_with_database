import type { PairedSender, SenderAssignment } from "@aayo/transit";
import type { Status } from "./sender";

export type Assignment = SenderAssignment & { expiresAt?: number };
export type Access = { assignment: Assignment; token: string };
type Result = Access | { error: Status };
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function digits(text: string) {
  return text
    .replace(/[\s-]/g, "")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966));
}

function post(path: "pair" | "verify" | "stop", body: object, token?: string) {
  return fetch(`/api/sender/${path}`, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    mode: "same-origin",
    referrerPolicy: "origin",
    cache: "no-store",
    keepalive: path === "stop",
    signal: AbortSignal.timeout(12_000),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

/** Separate the credential from everything rendered or retained by React. */
export function senderAccess(body: unknown, device?: { id: string; token: string }): Result {
  if (!body || typeof body !== "object") return { error: "failed" };
  const {
    deviceId,
    vehicle,
    revision,
    route,
    demo,
    expiresAt,
    token: paired,
  } = body as Partial<PairedSender>;
  const token = device ? device.token : paired;
  if (
    typeof deviceId !== "string" ||
    !idPattern.test(deviceId) ||
    typeof vehicle?.id !== "string" ||
    typeof vehicle.name !== "string" ||
    typeof vehicle.routeId !== "string" ||
    typeof revision !== "string" ||
    !revision ||
    typeof route?.code !== "string" ||
    !["bus", "micro", "minibus", "tempo"].includes(route.mode) ||
    typeof route.from?.name !== "string" ||
    typeof route.to?.name !== "string" ||
    typeof demo !== "boolean" ||
    (device && device.id !== deviceId) ||
    (!device && !Number.isSafeInteger(expiresAt)) ||
    typeof token !== "string" ||
    !tokenPattern.test(token)
  )
    return { error: "failed" };
  const assignment: Assignment = { deviceId, vehicle, revision, route, demo };
  if (!device) assignment.expiresAt = expiresAt;
  return { assignment, token };
}

export async function connect(value: string, deviceId?: string): Promise<Result> {
  const code = digits(value);
  if (deviceId === undefined) {
    if (!/^\d{10}$/.test(code)) return { error: "invalidCode" };
  } else {
    if (!idPattern.test(deviceId)) return { error: "invalidId" };
    if (!tokenPattern.test(value)) return { error: "invalidToken" };
  }
  try {
    const response =
      deviceId === undefined
        ? await post("pair", { code })
        : await post("verify", { deviceId }, value);
    if (response.status === 429) return { error: "limited" };
    if (response.status === 401) return { error: deviceId === undefined ? "used" : "rejected" };
    if (!response.ok) return { error: "failed" };
    return senderAccess(
      await response.json(),
      deviceId === undefined ? undefined : { id: deviceId, token: value },
    );
  } catch {
    return { error: "failed" };
  }
}

/** Drop the key synchronously, even if a hidden or offline page can't deliver the revocation. */
export function release(access: Access) {
  const { assignment, token } = access;
  access.token = "";
  if (token && assignment.expiresAt) {
    void post("stop", { deviceId: assignment.deviceId }, token).catch(() => {});
  }
}
