import { directStops, type Line, type Stop, type TrackedVehicle } from "@aayo/transit";
import { LocateFixed, Search as Magnifier, MapPin, SearchX, X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeQuery } from "../search";
import { useAccount } from "./account";
import { Empty, LoadingVehicles, RouteRow, StopRow, VehicleRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

export type SearchFor = "any" | "from" | "to";

type Props = {
  target: SearchFor;
  otherStop?: Stop;
  vehicles: TrackedVehicle[];
  loading: boolean;
  now: number;
  onClose: () => void;
  onStop: (s: Stop) => void;
  onVehicle: (v: TrackedVehicle) => void;
  onLine: (line: Line) => void;
  onLocate: () => void;
  onPin?: () => void;
  onCoverage: () => void;
};

export function Modal({
  label,
  close,
  children,
  host,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  host?: Element;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdrop = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>("input:not(.pin-search)")?.focus();
    return () => dialog.close();
  }, []);
  const dialog = (
    <dialog
      ref={ref}
      className="rider-modal"
      aria-label={label}
      onCancel={(e) => {
        // Escape closes just the top guide when opened inside a ride list.
        e.stopPropagation();
        close();
      }}
      onPointerDown={(e) => {
        backdrop.current = e.target === e.currentTarget;
      }}
      onPointerUp={(e) => {
        if (e.target !== e.currentTarget) backdrop.current = false;
      }}
      onPointerCancel={() => {
        backdrop.current = false;
      }}
      onClickCapture={(e) => {
        // Closing on pointerdown can send the click to the page underneath.
        // WebKit can also redirect a tap just outside to a nearby result.
        if (!backdrop.current || !e.detail) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="modal-inside">{children}</div>
    </dialog>
  );
  return host ? createPortal(dialog, host) : dialog;
}

// A full operator catalogue can have 2,000 stops. Render the first screen
// promptly and extend the unfiltered list as the reader approaches its end.
const batch = 32;
export function Results<T>({
  items,
  render,
  more,
  continuous = false,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  more: string;
  continuous?: boolean;
}) {
  const [limit, setLimit] = useState(batch);
  const button = useRef<HTMLButtonElement>(null);
  const remaining = items.length - limit;
  const hasMore = remaining > 0;
  useLayoutEffect(() => {
    const target = button.current;
    if (!hasMore || !continuous || !target || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && document.activeElement !== target) setLimit((n) => n + batch);
      },
      { root: target.closest(".modal-scroll, .panel-body"), rootMargin: "240px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [continuous, hasMore]);
  return (
    <>
      {items.slice(0, limit).map(render)}
      {hasMore && (
        <button
          ref={button}
          type="button"
          className="near-button"
          onClick={(event) => {
            const last = event.currentTarget.previousElementSibling;
            setLimit((n) => n + batch);
            requestAnimationFrame(() => {
              const firstNew = last?.nextElementSibling;
              if (firstNew instanceof HTMLButtonElement) firstNew.focus();
            });
          }}
        >
          {more} ({remaining})
        </button>
      )}
    </>
  );
}

function rank(text: string, query: string) {
  const name = normalizeQuery(text);
  return name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3;
}

// Keep catalogue order within exact, prefix and substring matches.
function ranked<T>(items: Iterable<T>, score: (item: T) => number) {
  const buckets: T[][] = [[], [], []];
  for (const item of items) buckets[score(item)]?.push(item);
  return buckets.flat();
}

export function Search({
  target,
  otherStop,
  vehicles,
  loading,
  now,
  onClose,
  onStop,
  onVehicle,
  onLine,
  onLocate,
  onPin,
  onCoverage,
}: Props) {
  const { t } = useLanguage();
  const { index, network } = useNetwork();
  const { preferences, update } = useAccount();
  const [query, setQuery] = useState("");
  const q = normalizeQuery(query);
  const any = target === "any";
  const direct = useMemo(
    () => (otherStop ? directStops(index, otherStop.id) : undefined),
    [index, otherStop],
  );
  const title = any
    ? t("Search stops, routes or vehicles", "बिसौनी, मार्ग वा सवारी खोज्नुहोस्")
    : target === "from"
      ? t("Choose your starting stop", "सुरु बिसौनी छान्नुहोस्")
      : t("Where are you going?", "कहाँ जाँदै हुनुहुन्छ?");
  const { recent, stops, lines } = useMemo(() => {
    const choices = otherStop ? network.stops.filter((s) => s !== otherStop) : network.stops;
    if (!q) {
      const recent = preferences.recent
        .map((id) => index.stops.get(id))
        .filter((s): s is Stop => Boolean(s) && s !== otherStop);
      return {
        recent,
        stops: recent.length ? choices.filter((s) => !recent.includes(s)) : choices,
        lines: [],
      };
    }
    const stops = ranked(choices, (stop) =>
      Math.min(
        rank(stop.id, q),
        rank(stop.name, q),
        rank(stop.nameNe, q),
        ...(stop.aliases?.map((alias) => rank(alias, q)) ?? []),
      ),
    );
    const matched = new Set(stops);
    const lines = any
      ? ranked(index.lines.values(), (l) =>
          Math.min(
            rank(l.route.code, q),
            rank(l.route.id, q),
            l.stops.some((s) => matched.has(s)) ? 2 : 3,
          ),
        )
      : [];
    return { recent: [], stops, lines };
  }, [q, any, index, network, preferences.recent, otherStop]);
  const units = useMemo(() => {
    if (!any || !q) return [];
    return ranked(vehicles, (v) => Math.min(rank(v.name, q), rank(v.id, q)));
  }, [q, any, vehicles]);
  function first() {
    if (recent[0]) onStop(recent[0]);
    else if (stops[0]) onStop(stops[0]);
    else if (lines[0]) onLine(lines[0]);
    else if (units[0]) onVehicle(units[0]);
  }
  const row = (s: Stop) => (
    <StopRow
      key={s.id}
      stop={s}
      direct={direct && (direct.get(s.id) ?? [])}
      onSelect={() => onStop(s)}
    />
  );
  return (
    <Modal label={title} close={onClose}>
      <div className="modal-head">
        <Magnifier />
        <input
          type="search"
          value={query}
          aria-label={title}
          placeholder={title}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              // The dialog restores focus to the invoking button on close.
              // Do not let this same Enter activate it and reopen the dialog.
              event.preventDefault();
              first();
            }
          }}
        />
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label={t("Close", "बन्द गर्नुहोस्")}
        >
          <X />
        </button>
      </div>
      <div key={q} className="modal-scroll">
        {!q && target !== "to" && (
          <button type="button" className="near-button" onClick={onLocate}>
            <LocateFixed />
            {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
          </button>
        )}
        {onPin && (
          <button type="button" className="near-button" onClick={onPin}>
            <MapPin />
            {t("Drop a pin on the map", "नक्सामा ठाउँ छान्नुहोस्")}
          </button>
        )}
        {recent.length > 0 && (
          <>
            <div className="flex items-center justify-between pr-5">
              <h2 className="section-label">{t("Recent stops", "हालै हेरेका बिसौनी")}</h2>
              <button
                type="button"
                className="quiet"
                onClick={() => void update({ recent: [] }).catch(() => {})}
              >
                {t("Clear", "हटाउनुहोस्")}
              </button>
            </div>
            {recent.map(row)}
          </>
        )}
        {stops.length > 0 && (
          <>
            <h2 className="section-label">
              {q ? t("Stops", "बिसौनीहरू") : t("All stops", "सबै बिसौनीहरू")}
            </h2>
            <Results
              items={stops}
              more={t("Show more stops", "थप बिसौनी हेर्नुहोस्")}
              continuous={!lines.length && !units.length}
              render={row}
            />
          </>
        )}
        {lines.length > 0 && (
          <>
            <h2 className="section-label">{t("Routes", "मार्गहरू")}</h2>
            <Results
              items={lines}
              more={t("Show more routes", "थप मार्ग हेर्नुहोस्")}
              continuous={!units.length}
              render={(l) => <RouteRow key={l.route.id} line={l} onSelect={() => onLine(l)} />}
            />
          </>
        )}
        {units.length > 0 && (
          <>
            <h2 className="section-label">{t("Vehicles", "सवारीहरू")}</h2>
            <Results
              items={units}
              more={t("Show more vehicles", "थप सवारी हेर्नुहोस्")}
              continuous
              render={(v) => {
                const line = index.lines.get(v.routeId);
                return line ? (
                  <VehicleRow
                    key={v.id}
                    vehicle={v}
                    line={line}
                    now={now}
                    onSelect={() => onVehicle(v)}
                  />
                ) : null;
              }}
            />
          </>
        )}
        {!(stops.length || recent.length || lines.length || units.length) &&
          (any && loading ? (
            <LoadingVehicles />
          ) : (
            <Empty icon={SearchX} title={t("No results", "नतिजा छैन")}>
              {any
                ? t(
                    "Try a stop name, a route like B1 or a vehicle ID.",
                    "अर्को नाम वा नम्बर खोज्नुहोस्।",
                  )
                : t(
                    "Try a different stop or a nearby landmark. Only stops in this network are listed.",
                    "अर्को बिसौनी वा नजिकको ठाउँ खोज्नुहोस्। यहाँ यही सञ्जालका बिसौनी मात्र छन्।",
                  )}
              <button
                type="button"
                className="quiet mx-auto mt-2"
                aria-haspopup="dialog"
                onClick={onCoverage}
              >
                {t("Browse route ends", "अन्तिम बिसौनीहरू हेर्नुहोस्")}
              </button>
            </Empty>
          ))}
      </div>
    </Modal>
  );
}
