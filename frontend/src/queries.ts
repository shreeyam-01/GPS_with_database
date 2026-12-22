import type { Network, Session, Snapshot } from "@aayo/transit";
import { onlineManager, QueryClient, queryOptions } from "@tanstack/react-query";
import { type TimedSnapshot, timeSnapshot } from "./clock";
import { isRiderTab } from "./rider/tabs";

export const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 2000 } },
});

type Data = { network: Network; live: Snapshot; session: Session };
async function read<K extends keyof Data>(key: K, signal: AbortSignal): Promise<Data[K]> {
  const res = await fetch(`/api/${key}`, {
    mode: "same-origin",
    credentials: key === "session" ? "same-origin" : "omit",
    referrerPolicy: "no-referrer",
    cache: key === "network" ? "default" : "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (!res.ok) throw new Error("Check your connection and try again.");
  return res.json();
}

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: ({ signal }) => read("session", signal),
  retry: false,
  retryOnMount: false,
  networkMode: "always",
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
    const snapshot = await read("live", signal);
    const previous = client.getQueryData<TimedSnapshot>(queryKey);
    return timeSnapshot(snapshot, previous, Date.now(), performance.now() - start);
  },
  retry: false,
  retryOnMount: false,
  structuralSharing: false,
});

// The first GPS read can outlive a switch to another app even before React
// loads. Cancel it here so it cannot serve as the refresh on return.
function pauseGPS() {
  if (document.hidden || !onlineManager.isOnline())
    void client.cancelQueries({ queryKey: liveQuery.queryKey });
}
document.addEventListener("visibilitychange", pauseGPS);
onlineManager.subscribe(pauseGPS);

// This small entry runs while the interface downloads. The same QueryClient
// supplies React with the pending reads or fresh results. Start preferences
// alongside the catalogue so the first view can use the rider's home stop.
void client.prefetchQuery(sessionQuery);
void client.prefetchQuery(networkQuery);
if (!document.hidden && isRiderTab(location.pathname)) void client.prefetchQuery(liveQuery);
