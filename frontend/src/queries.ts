import {
  type FeedSnapshot,
  feedCursor,
  feedHeaders,
  type Network,
  restoreFeed,
  type Session,
  type Snapshot,
} from "@aayo/transit";
import { onlineManager, QueryClient, queryOptions } from "@tanstack/react-query";
import { POLL_MS, type TimedSnapshot, timeSnapshot } from "./clock";
import { geographyQuery } from "./map/geography";
import { isRiderTab } from "./rider/tabs";
import { asset, preview } from "./site";

export const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 2000 } },
});

type Data = { network: Network; live: FeedSnapshot; session: Session };
let worker: Worker | undefined;
let workerVersion: string | undefined;
async function previewPositions(signal: AbortSignal) {
  if (!navigator.onLine) throw new Error("Positions unavailable offline");
  const network = await client.ensureQueryData(networkQuery);
  signal.throwIfAborted();
  const initialize = !worker || network.version !== workerVersion;
  worker ??= new Worker(new URL("./preview.worker.ts", import.meta.url), {
    type: "module",
  });
  const current = worker;
  return new Promise<Snapshot>((resolve, reject) => {
    const fail = () => {
      current.terminate();
      worker = undefined;
      signal.removeEventListener("abort", fail);
      reject(new Error("Positions unavailable"));
    };
    signal.addEventListener("abort", fail, { once: true });
    current.onerror = fail;
    current.onmessage = ({ data }: MessageEvent<Snapshot>) => {
      signal.removeEventListener("abort", fail);
      resolve(data);
    };
    current.postMessage({ network: initialize ? network : undefined, now: Date.now() });
    workerVersion = network.version;
  });
}
async function read<K extends keyof Data>(
  key: K,
  signal: AbortSignal,
  previous?: FeedSnapshot,
): Promise<Data[K]> {
  if (preview && key === "session")
    return { authenticated: false, user: null, demoLogin: false } as Data[K];
  if (preview && key === "live") return (await previewPositions(signal)) as Data[K];
  const res = await fetch(preview ? asset("/network.json") : `/api/${key}`, {
    headers: key === "live" ? feedHeaders(previous?.cursor) : undefined,
    mode: "same-origin",
    credentials: key === "session" ? "same-origin" : "omit",
    referrerPolicy: "no-referrer",
    cache: key === "network" ? "default" : "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (!res.ok) throw new Error("Check your connection and try again.");
  if (key === "live") {
    const snapshot = restoreFeed((await res.json()) as Parameters<typeof restoreFeed>[0], previous);
    return { ...snapshot, cursor: feedCursor(res.headers) } as Data[K];
  }
  return res.json() as Promise<Data[K]>;
}

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: ({ signal }) => read("session", signal),
  retry: false,
  retryOnMount: false,
  networkMode: "always",
  refetchOnReconnect: true,
});

export const networkQuery = queryOptions({
  queryKey: ["network"],
  queryFn: ({ signal }) => read("network", signal),
  staleTime: 300_000,
  networkMode: "always",
  retryOnMount: false,
});

export const liveQuery = queryOptions({
  queryKey: ["live"],
  queryFn: async ({ signal, client, queryKey }) => {
    const start = performance.now();
    const previous = client.getQueryData<TimedSnapshot>(queryKey);
    const snapshot = await read("live", signal, previous);
    return timeSnapshot(snapshot, previous, Date.now(), performance.now() - start);
  },
  retry: false,
  retryOnMount: false,
  structuralSharing: false,
});

// The first GPS read can outlive a switch to another app even before React
// loads. Cancel it here so it cannot serve as the refresh on return.
let reconnect: number | undefined;
function connectionChanged() {
  clearInterval(reconnect);
  if (!document.hidden && onlineManager.isOnline()) return;
  void client.cancelQueries({ queryKey: liveQuery.queryKey });
  // A tab opened offline can miss the first online event (Firefox).
  // Recheck only the local flag, only while visible and disconnected.
  if (!document.hidden)
    reconnect = window.setInterval(() => onlineManager.setOnline(navigator.onLine), POLL_MS);
}
document.addEventListener("visibilitychange", connectionChanged);
onlineManager.subscribe(connectionChanged);
onlineManager.setOnline(navigator.onLine);

// This small entry runs while the interface downloads. The same QueryClient
// supplies React with the pending reads or fresh results. Start preferences
// alongside the catalogue so the first view can use the rider's home stop.
void client.prefetchQuery(sessionQuery);
const catalogue = client.prefetchQuery(networkQuery);
const initialPath = location.pathname.replace(/\/$/, "") || "/";
if (!document.hidden && isRiderTab(initialPath)) {
  if (onlineManager.isOnline()) void client.prefetchQuery(liveQuery);
  // Give the board's requests priority, then overlap the shared overview
  // with the remaining script download. Local tiles wait for the camera.
  void catalogue.then(() => {
    if (!document.hidden && client.getQueryData(networkQuery.queryKey))
      return client.prefetchQuery(geographyQuery);
  });
}
