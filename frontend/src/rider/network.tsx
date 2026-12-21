import {
  departures,
  EXPIRE_MS,
  FRESH_MS,
  indexNetwork,
  type Network,
  type Snapshot,
  type TransitIndex,
} from "@aayo/transit";
import { onlineManager, queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { POLL_MS } from "../map/motion";
import { useLanguage } from "./language";

const Catalogue = createContext<{ network: Network; index: TransitIndex } | null>(null);
async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
  if (!res.ok) throw new Error("Unable to get transit data");
  return res.json();
}

export function Loader() {
  const { t } = useLanguage();
  return (
    <div className="message" role="status">
      <img src="/aayo.svg" width="46" height="46" alt="" />
      {t("Loading Aayo…", "लोड हुँदैछ…")}
    </div>
  );
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const query = useQuery({
    queryKey: ["network"],
    queryFn: ({ signal }) => read<Network>("/api/network", signal),
    staleTime: 300_000,
    networkMode: "always",
  });
  const value = useMemo(
    () => (query.data ? { network: query.data, index: indexNetwork(query.data) } : null),
    [query.data],
  );
  if (query.isError && !value)
    return (
      <main className="message">
        <img src="/aayo.svg" width="46" height="46" alt="Aayo" />
        <h1>{t("We couldn’t load the network", "यातायात सञ्जाल लोड हुन सकेन")}</h1>
        <button type="button" className="primary" onClick={() => query.refetch()}>
          <RefreshCw />
          {t("Try again", "फेरि प्रयास गर्नुहोस्")}
        </button>
      </main>
    );
  if (!value) return <Loader />;
  return <Catalogue.Provider value={value}>{children}</Catalogue.Provider>;
}

export function useNetwork() {
  const network = useContext(Catalogue);
  if (!network) throw new Error("Missing network provider");
  return network;
}

export const liveQuery = queryOptions({
  queryKey: ["live"],
  queryFn: ({ signal }) => read<Snapshot>("/api/live", signal),
  retry: false,
  structuralSharing: false,
});

export function useFeed(index: TransitIndex) {
  const client = useQueryClient();
  const online = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline());
  const query = useQuery({
    ...liveQuery,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });
  // An open tab can survive a service restart and a change of route geometry.
  // Never combine projected distances from one catalogue with another.
  const mismatch = !!query.data && query.data.networkVersion !== index.version;
  useEffect(() => {
    if (online && query.data && query.data.networkVersion !== index.version)
      void client.invalidateQueries({ queryKey: ["network"] }, { cancelRefetch: false });
  }, [client, index.version, online, query.data]);
  const snapshot = mismatch ? undefined : query.data;
  const clock = useMemo(
    () =>
      snapshot && online && !query.isError
        ? { server: snapshot.time, received: query.dataUpdatedAt }
        : undefined,
    [snapshot, online, query.isError, query.dataUpdatedAt],
  );
  const [wallTime, setWallTime] = useState(Date.now);
  useEffect(() => {
    const update = () => setWallTime(Date.now());
    const timer = window.setInterval(update, 5000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  // Advance even if polling fails. A handset's clock can be minutes ahead of a GPS clock.
  const now = snapshot ? snapshot.time + Math.max(0, wallTime - query.dataUpdatedAt) : wallTime;
  const data = useMemo(() => {
    const vehicles = (snapshot?.vehicles ?? []).filter(
      (v) => index.lines.has(v.routeId) && now - v.recordedAt <= EXPIRE_MS,
    );
    const fresh = vehicles.filter((v) => now - v.recordedAt <= FRESH_MS);
    const board = departures(index, fresh, now);
    return { vehicles, fresh, board };
  }, [index, snapshot, now]);
  return {
    ...data,
    clock,
    now,
    mismatch,
    unavailable: !online || query.isError || mismatch,
    loading: query.isPending && online,
    retry: query.refetch,
  };
}

export type Feed = ReturnType<typeof useFeed>;
