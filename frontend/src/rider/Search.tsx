import { directStops, type Line, type Stop, type TrackedVehicle } from "@aayo/transit";
import { useLocation } from "@tanstack/react-router";
import { CornerUpRight, LocateFixed, Search as Magnifier, MapPin, SearchX, X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { matchingStops, normalizeQuery, rank, ranked, vehicleSearch } from "../search";
import { useAccount } from "./account";
import { Empty, LoadingVehicles, RouteRow, StopRow, VehicleRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
import { useListOption } from "./PanelLists";

export type SearchFor = "any" | "from" | "to";

type Props = {
  target: SearchFor;
  otherStop?: Stop;
  vehicles: TrackedVehicle[];
  loading: boolean;
  now: number;
  onClose: () => void;
  onStop: (s: Stop) => void;
  origin?: Stop;
  onDirections: (stop: Stop) => void;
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
  const visit = useLocation({ select: (location) => location.state.__TSR_key });
  const openedOn = useRef(visit);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // Other dialogs start at their heading, even if they have controls below the fold.
    dialog.querySelector<HTMLInputElement>(".modal-head input[type=search]")?.focus();
    return () => dialog.close();
  }, []);
  // Back and Forward can keep the rider component mounted. Release the
  // modal before the new panel tries to focus its original row.
  useLayoutEffect(() => {
    if (visit === openedOn.current) return;
    ref.current?.close();
    close();
  }, [visit, close]);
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
  remember,
  continuous = false,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  more: string;
  remember?: string;
  continuous?: boolean;
}) {
  const [limit, setLimit] = useListOption(remember ? `limit:${remember}` : undefined, batch);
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
  }, [continuous, hasMore, setLimit]);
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
              const choice =
                firstNew instanceof HTMLButtonElement
                  ? firstNew
                  : firstNew?.querySelector("button");
              choice?.focus();
            });
          }}
        >
          {more} ({remaining})
        </button>
      )}
    </>
  );
}

export function Search({
  target,
  otherStop,
  vehicles,
  loading,
  now,
  onClose,
  onStop,
  origin,
  onDirections,
  onVehicle,
  onLine,
  onLocate,
  onPin,
  onCoverage,
}: Props) {
  const { t, name } = useLanguage();
  const { index, network } = useNetwork();
  const { preferences, update, offlineAccount } = useAccount();
  const input = useRef<HTMLInputElement>(null);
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
  const { recent, saved, stops, lines } = useMemo(() => {
    const choices = otherStop ? network.stops.filter((s) => s !== otherStop) : network.stops;
    if (!q) {
      const recent = preferences.recent
        .map((id) => index.stops.get(id))
        .filter((s): s is Stop => Boolean(s) && s !== otherStop);
      const keys = new Set(preferences.saved);
      const saved = choices.filter((s) => !recent.includes(s) && keys.has(`stop:${s.id}`));
      const familiar = new Set([...recent, ...saved]);
      return {
        recent,
        saved,
        stops: choices.filter((s) => !familiar.has(s)),
        lines: [],
      };
    }
    const stops = matchingStops(choices, q);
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
    return { recent: [], saved: [], stops, lines };
  }, [q, any, index, network, preferences.recent, preferences.saved, otherStop]);
  // Skip the fleet for an empty query or a stop picker. A new feed replaces
  // the search keys and the fixes together, even if the query hasn't changed.
  const fleet = any && q ? vehicles : undefined;
  const findVehicles = useMemo(() => fleet && vehicleSearch(fleet), [fleet]);
  const units = useMemo(() => findVehicles?.(q) ?? [], [findVehicles, q]);
  const stopHeading = useRef<HTMLHeadingElement>(null);
  const routeHeading = useRef<HTMLHeadingElement>(null);
  const vehicleHeading = useRef<HTMLHeadingElement>(null);
  const sections = [
    { label: t("Stops", "बिसौनीहरू"), count: stops.length, heading: stopHeading },
    { label: t("Routes", "मार्गहरू"), count: lines.length, heading: routeHeading },
    { label: t("Vehicles", "सवारीहरू"), count: units.length, heading: vehicleHeading },
  ].filter(({ count }) => count > 0);
  function first() {
    if (recent[0]) onStop(recent[0]);
    else if (saved[0]) onStop(saved[0]);
    else if (stops[0]) onStop(stops[0]);
    else if (lines[0]) onLine(lines[0]);
    else if (units[0]) onVehicle(units[0]);
  }
  function row(s: Stop) {
    const stop = (
      <StopRow
        key={s.id}
        stop={s}
        direct={direct && (direct.get(s.id) ?? [])}
        onSelect={() => onStop(s)}
      />
    );
    if (!any || s === origin) return stop;
    return (
      <div className="search-match" key={s.id}>
        {stop}
        <button
          type="button"
          className="search-directions"
          aria-label={t(`Directions to ${name(s)}`, `${name(s)} सम्मको यात्रा`)}
          onClick={() => onDirections(s)}
        >
          <CornerUpRight />
          {t("Directions", "यात्रा")}
        </button>
      </div>
    );
  }
  return (
    <Modal label={title} close={onClose}>
      <div className="modal-head">
        <Magnifier />
        <input
          ref={input}
          type="search"
          value={query}
          aria-label={title}
          placeholder={
            any
              ? t("Stop, route or vehicle", "बिसौनी, मार्ग वा सवारी")
              : target === "from"
                ? t("Starting stop", "सुरु बिसौनी")
                : t("Destination", "गन्तव्य")
          }
          enterKeyHint="search"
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
        {query && (
          <button
            type="button"
            className="icon-button"
            onClick={() => {
              setQuery("");
              input.current?.focus();
            }}
            aria-label={t("Clear search", "खोज हटाउनुहोस्")}
          >
            <X />
          </button>
        )}
        <button type="button" className="quiet search-close" onClick={onClose}>
          {t("Close", "बन्द गर्नुहोस्")}
        </button>
      </div>
      {sections.length > 1 && (
        <fieldset className="search-sections" aria-label={t("Jump to results", "नतिजामा जानुहोस्")}>
          {sections.map(({ label, count, heading }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                heading.current?.focus({ preventScroll: true });
                heading.current?.scrollIntoView({ block: "start" });
              }}
            >
              {label} <span>{count}</span>
            </button>
          ))}
        </fieldset>
      )}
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
              {!offlineAccount && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => void update({ recent: [] }).catch(() => {})}
                >
                  {t("Clear", "हटाउनुहोस्")}
                </button>
              )}
            </div>
            {recent.map(row)}
          </>
        )}
        {saved.length > 0 && (
          <>
            <h2 className="section-label">{t("Saved stops", "सुरक्षित बिसौनीहरू")}</h2>
            <Results
              items={saved}
              render={row}
              more={t("More saved stops", "थप सुरक्षित बिसौनी")}
            />
          </>
        )}
        {stops.length > 0 && (
          <>
            <h2 className="section-label" ref={stopHeading} tabIndex={-1}>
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
            <h2 className="section-label" ref={routeHeading} tabIndex={-1}>
              {t("Routes", "मार्गहरू")}
            </h2>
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
            <h2 className="section-label" ref={vehicleHeading} tabIndex={-1}>
              {t("Vehicles", "सवारीहरू")}
            </h2>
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
        {!(stops.length || saved.length || recent.length || lines.length || units.length) &&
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
