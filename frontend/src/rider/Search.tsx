import type { Line, Stop, TrackedVehicle } from "@aayo/transit";
import { LocateFixed, Search as Magnifier, SearchX, X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useAccount } from "./account";
import { Empty, RouteRow, StopRow, VehicleRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

export type SearchFor = "any" | "from" | "to";

type Props = {
  target: SearchFor;
  vehicles: TrackedVehicle[];
  now: number;
  onClose: () => void;
  onStop: (s: Stop) => void;
  onVehicle: (v: TrackedVehicle) => void;
  onLine: (line: Line) => void;
  onLocate: () => void;
};

export function Modal({
  label,
  close,
  children,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="rider-modal"
      aria-label={label}
      onCancel={close}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-inside">{children}</div>
    </dialog>
  );
}

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFC")
    .replace(/[\s._-]|\u200c|\u200d/g, "");
export function Search({
  target,
  vehicles,
  now,
  onClose,
  onStop,
  onVehicle,
  onLine,
  onLocate,
}: Props) {
  const { t } = useLanguage();
  const { index, network } = useNetwork();
  const { preferences, update } = useAccount();
  const [query, setQuery] = useState("");
  const q = normalize(query);
  const any = target === "any";
  const title = any
    ? t("Search stops, routes or vehicles", "बिसौनी, मार्ग वा सवारी खोज्नुहोस्")
    : target === "from"
      ? t("Choose your starting stop", "सुरु बिसौनी छान्नुहोस्")
      : t("Where are you going?", "कहाँ जाँदै हुनुहुन्छ?");
  const matches = (s: Stop) => [s.id, s.name, s.nameNe].some((n) => normalize(n).includes(q));
  const recent = q
    ? []
    : preferences.recent.map((id) => index.stops.get(id)).filter((s): s is Stop => Boolean(s));
  const stops = network.stops
    .filter((s) => matches(s) && !recent.includes(s))
    .sort(
      (a, b) => Number(normalize(b.name).startsWith(q)) - Number(normalize(a.name).startsWith(q)),
    );
  const lines =
    any && q
      ? [...index.lines.values()].filter(
          (l) => normalize(l.route.code).includes(q) || l.stops.some(matches),
        )
      : [];
  const units =
    any && q
      ? vehicles.filter((v) => normalize(v.name).includes(q) || normalize(v.id).includes(q))
      : [];
  function first() {
    if (recent[0]) onStop(recent[0]);
    else if (stops[0]) onStop(stops[0]);
    else if (lines[0]) onLine(lines[0]);
    else if (units[0]) onVehicle(units[0]);
  }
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
      <div className="modal-scroll">
        {!q && (
          <button type="button" className="near-button" onClick={onLocate}>
            <LocateFixed />
            {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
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
            {recent.map((s) => (
              <StopRow key={s.id} stop={s} onSelect={() => onStop(s)} />
            ))}
          </>
        )}
        {stops.length > 0 && (
          <>
            <h2 className="section-label">
              {q ? t("Stops", "बिसौनीहरू") : t("All stops", "सबै बिसौनीहरू")}
            </h2>
            {stops.map((s) => (
              <StopRow key={s.id} stop={s} onSelect={() => onStop(s)} />
            ))}
          </>
        )}
        {lines.length > 0 && (
          <>
            <h2 className="section-label">{t("Routes", "मार्गहरू")}</h2>
            {lines.map((l) => (
              <RouteRow key={l.route.id} line={l} onSelect={() => onLine(l)} />
            ))}
          </>
        )}
        {units.length > 0 && (
          <>
            <h2 className="section-label">{t("Vehicles", "सवारीहरू")}</h2>
            {units.slice(0, 35).map((v) => {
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
            })}
            {units.length > 35 && (
              <p className="text-muted p-4 text-center">
                {t("Type more characters to narrow the list.", "थप अक्षर लेख्नुहोस्।")}
              </p>
            )}
          </>
        )}
        {!(stops.length || recent.length || lines.length || units.length) && (
          <Empty icon={SearchX} title={t("No results", "नतिजा छैन")}>
            {t("Try a stop name, a route like B1 or a vehicle ID.", "अर्को नाम वा नम्बर खोज्नुहोस्।")}
          </Empty>
        )}
      </div>
    </Modal>
  );
}
