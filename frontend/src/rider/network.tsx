import {
  departures,
  EXPIRE_MS,
  FRESH_MS,
  indexNetwork,
  type Line,
  type Network,
  type Stop,
  type TransitIndex,
} from "@aayo/transit";
import { focusManager, onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { POLL_MS, serverNow, signalWindow } from "../clock";
import { useOnline } from "../online";
import { liveQuery, networkQuery } from "../queries";
import { useLanguage } from "./language";

const Catalogue = createContext<{ network: Network; index: TransitIndex } | null>(null);
// Give a regular poll time to complete before advancing the clock ourselves.
const FALLBACK_MS = POLL_MS + 300;

export function Loader({ back }: { back?: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="message">
      <img src={`${import.meta.env.BASE_URL}aayo.svg`} width="46" height="46" alt="" />
      <span role="status">{t("Loading Aayo…", "लोड हुँदैछ…")}</span>
      {back && (
        <button type="button" className="min-h-11 font-semibold text-accent" onClick={back}>
          {t("Back", "पछाडि")}
        </button>
      )}
    </div>
  );
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const query = useQuery(networkQuery);
  const value = useMemo(
    () => (query.data ? { network: query.data, index: indexNetwork(query.data) } : null),
    [query.data],
  );
  if (query.isError && !value)
    return (
      <main className="message">
        <img src={`${import.meta.env.BASE_URL}aayo.svg`} width="46" height="46" alt="Aayo" />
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

export function useFeed(index: TransitIndex, scope: "all" | "none" | Line | Stop) {
  const client = useQueryClient();
  const online = useOnline();
  const visible = useSyncExternalStore(focusManager.subscribe, () => focusManager.isFocused());
  const query = useQuery({
    ...liveQuery,
    enabled: visible,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });
  // A bus can divert or be withdrawn while the rider is away. If we missed
  // a poll, wait for one refresh before offering boarding again. An ordinary
  // poll or a failed connection still leaves the last reading available.
  const [resumedAt, setResumedAt] = useState(Date.now);
  const catchingUp =
    online &&
    !!query.data &&
    resumedAt - query.dataUpdatedAt >= POLL_MS &&
    query.errorUpdatedAt < resumedAt;
  // An open tab can survive a service restart and a change of route geometry.
  // Never combine projected distances from one catalogue with another.
  const mismatch = !!query.data && query.data.networkVersion !== index.version;
  useEffect(() => {
    if (online && query.data && query.data.networkVersion !== index.version)
      void client.invalidateQueries({ queryKey: ["network"] }, { cancelRefetch: false });
  }, [client, index.version, online, query.data]);
  const snapshot = mismatch || catchingUp ? undefined : query.data;
  // With no cached positions, Query goes back to pending on every retry.
  // Keep the outage warning and untimed routes until a response succeeds.
  const unavailable = !online || (query.isFetched && !query.isSuccess) || mismatch;
  // A lost connection freezes simulated motion, but the clock for expiring
  // boarding and alighting instructions still runs from the last snapshot.
  const clock = snapshot?.clock;
  const [wallTime, setWallTime] = useState(Date.now);
  const updateTime = useCallback(() => setWallTime(Date.now()), []);
  useEffect(() => {
    const availabilityChanged = () => {
      updateTime();
      if (!document.hidden && onlineManager.isOnline()) setResumedAt(Date.now());
    };
    document.addEventListener("visibilitychange", availabilityChanged);
    const unsubscribe = onlineManager.subscribe(availabilityChanged);
    return () => {
      document.removeEventListener("visibilitychange", availabilityChanged);
      unsubscribe();
    };
  }, [updateTime]);
  // Advance even if polling fails. A handset's clock can be minutes ahead of a GPS clock.
  const now = clock ? serverNow(clock, wallTime) : wallTime;
  const signals = useMemo(
    () => (snapshot?.vehicles ?? []).filter((v) => index.lines.has(v.routeId)),
    [snapshot, index],
  );
  const { since, expires } = useMemo(() => signalWindow(signals, now), [signals, now]);
  // The scheduled demo also animates through dwell boundaries between polls.
  // Real and practice GPS markers only change with a fix or an age limit.
  const asOf = index.demo ? now : since;
  const vehicles = useMemo(
    () => signals.filter((v) => asOf - v.recordedAt <= EXPIRE_MS),
    [signals, asOf],
  );
  const fresh = useMemo(
    () => vehicles.filter((v) => asOf - v.recordedAt <= FRESH_MS),
    [vehicles, asOf],
  );
  const board = useMemo(() => {
    if (scope === "none") return departures(index, [], now);
    if (scope === "all") return departures(index, fresh, now);
    if ("route" in scope)
      return departures(
        index,
        fresh.filter((v) => v.routeId === scope.route.id),
        now,
      );
    return departures(index, fresh, now, scope.id);
  }, [index, fresh, now, scope]);
  useEffect(() => {
    if (!visible) return;
    // A new snapshot replaces this timer. A stalled request must never extend
    // the life of a prediction or a position, even when the tab is offline.
    const current = clock ? serverNow(clock) : Date.now();
    const next = Math.min(now + (unavailable ? POLL_MS : FALLBACK_MS), expires);
    const timer = window.setTimeout(updateTime, next - current);
    return () => window.clearTimeout(timer);
  }, [visible, clock, unavailable, expires, updateTime, now]);
  return {
    vehicles,
    fresh,
    board,
    clock,
    motionClock: unavailable ? undefined : clock,
    now,
    updateTime,
    online,
    mismatch,
    unavailable,
    loading: (!query.isFetched && online) || catchingUp,
    retry: query.refetch,
  };
}

export type Feed = ReturnType<typeof useFeed>;

/** Recompute the visible departures just after the last boarding instant.
 * Only the next deadline before the regular refresh needs a timer. */
export function useDepartureTimer({ clock, now, updateTime }: Feed, at?: number) {
  useEffect(() => {
    if (!clock || at === undefined || at - now > FALLBACK_MS) return;
    const timer = window.setTimeout(updateTime, at - serverNow(clock) + 1);
    return () => window.clearTimeout(timer);
  }, [clock, now, updateTime, at]);
}
