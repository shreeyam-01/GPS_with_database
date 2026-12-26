import {
  type Arrival,
  FRESH_MS,
  type Line,
  type Mode,
  type Route,
  type Stop,
  type TrackedVehicle,
} from "@aayo/transit";
import {
  Bookmark,
  Bus,
  BusFront,
  CarFront,
  ChevronDown,
  ChevronRight,
  type LucideIcon,
  MapPin,
  Van,
} from "lucide-react";
import { type ReactNode, type Ref, useMemo } from "react";
import { useAccount } from "./account";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

export type Filter = Mode | "all";

export function Fare({ amount }: { amount: number }) {
  const { network } = useNetwork();
  const { t, money } = useLanguage();
  return (
    <>
      {money(amount)}
      {network.source === "pilot" && (
        <small className="sample-price">{t(" example", " नमुना")}</small>
      )}
    </>
  );
}

export const icons: Record<Mode, LucideIcon> = {
  bus: BusFront,
  micro: Van,
  tempo: CarFront,
  minibus: Bus,
};

export function ModeFilter({
  value,
  onChange,
  compact,
}: {
  value: Filter;
  onChange: (mode: Filter) => void;
  compact?: boolean;
}) {
  const { t, mode } = useLanguage();
  const { network } = useNetwork();
  const label = t("Vehicle type", "सवारीको प्रकार");
  const modes = (["bus", "micro", "tempo", "minibus"] as const).filter((id) =>
    network.routes.some((r) => r.mode === id),
  );
  if (compact)
    return (
      <div className="compact-modes relative">
        <select
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value as Filter)}
        >
          <option value="all">{t("All vehicles", "सबै सवारी")}</option>
          {modes.map((id) => (
            <option key={id} value={id}>
              {mode(id)}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </div>
    );
  return (
    <fieldset className="modes" aria-label={label}>
      <button type="button" aria-pressed={value === "all"} onClick={() => onChange("all")}>
        {t("All", "सबै")}
      </button>
      {modes.map((id) => {
        const Icon = icons[id];
        return (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
            <Icon />
            {id === "micro" ? t("Micro", "माइक्रो") : mode(id)}
          </button>
        );
      })}
    </fieldset>
  );
}

export function Badge({ route }: { route: Route }) {
  return (
    <span className="route-badge" style={{ backgroundColor: route.color }}>
      {route.code}
    </span>
  );
}

export function RidesFromHere({
  stop,
  select,
  ref,
}: {
  stop: Stop;
  select: (stop: Stop) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t, name } = useLanguage();
  const label = t("Rides from here", "यहाँबाट जाने सवारी");
  return (
    <button
      ref={ref}
      type="button"
      className="quiet onward"
      data-item={`onward:${stop.id}`}
      aria-label={`${label} · ${name(stop)}`}
      onClick={() => select(stop)}
    >
      {label}
      <ChevronRight />
    </button>
  );
}

export function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon />
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

export function useSaved() {
  const { preferences, update, offlineAccount } = useAccount();
  const { index } = useNetwork();
  const { saved, known } = useMemo(() => {
    const known = (key: string) =>
      (key.startsWith("stop:") && index.stops.has(key.slice(5))) ||
      (key.startsWith("line:") && index.lines.has(key.slice(5)));
    return { known, saved: new Set(preferences.saved.filter(known)) };
  }, [preferences.saved, index]);
  return {
    saved,
    known,
    readOnly: offlineAccount,
    toggle: (key: string) => {
      const next = new Set(saved);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      void update({ saved: [...next] }).catch(() => {});
    },
  };
}
export type Favorites = ReturnType<typeof useSaved>;

export function Save({ id, favorites }: { id: string; favorites: Favorites }) {
  const { t } = useLanguage();
  const active = favorites.saved.has(id);
  const label = favorites.readOnly
    ? t("Connect to edit bookmarks", "सुरक्षित जानकारी बदल्न इन्टरनेट जोड्नुहोस्")
    : active
      ? t("Remove from saved", "हटाउनुहोस्")
      : t("Save", "सुरक्षित गर्नुहोस्");
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={favorites.readOnly}
      aria-label={label}
      title={label}
      className="icon-button save"
      onClick={() => favorites.toggle(id)}
    >
      <Bookmark fill={active ? "currentColor" : "none"} />
    </button>
  );
}

export function RouteRow({
  line,
  count,
  onSelect,
}: {
  line: Line;
  count?: number;
  onSelect: () => void;
}) {
  const { t, name, mode, frequency } = useLanguage();
  const { route, stops } = line;
  return (
    <button type="button" className="list-row" data-item={`line:${route.id}`} onClick={onSelect}>
      <Badge route={route} />
      <span className="row-text">
        <strong>
          {name(stops[0])} – {name(stops[stops.length - 1])}
        </strong>
        <small>
          {mode(route.mode)} · {t(`${stops.length} stops`, `${stops.length} बिसौनी`)}
          {count !== undefined && (
            <span className={count ? "gps-count" : ""}>
              {" · "}
              {count
                ? t(`${count} on GPS`, `${count} को जीपीएस`)
                : t("No GPS updates", "जीपीएस विवरण छैन")}
            </span>
          )}
        </small>
        {count === 0 && route.frequency && <small>{frequency(route.frequency)}</small>}
      </span>
      <ChevronRight className="chevron" />
    </button>
  );
}

export function StopRow({
  stop,
  onSelect,
  direct,
  lines,
  distance,
  access,
}: {
  stop: Stop;
  onSelect: () => void;
  direct?: Line[];
  lines?: Line[];
  distance?: number;
  access?: string;
}) {
  const { name, t, distance: format } = useLanguage();
  const codes = (lines: Line[]) =>
    lines
      .slice(0, 2)
      .map((l) => l.route.code)
      .join(" · ") + (lines.length > 2 ? ` +${lines.length - 2}` : "");
  return (
    <button type="button" className="list-row" data-item={`stop:${stop.id}`} onClick={onSelect}>
      <span className="stop-icon">
        <MapPin />
      </span>
      <span className="row-text">
        <strong>{name(stop)}</strong>
        <small>
          {distance !== undefined && <b className="mr-2 font-semibold">{format(distance)}</b>}
          <span lang={t("ne", "en")}>{t(stop.nameNe, stop.name)}</span>
        </small>
        {access && <small>{access}</small>}
      </span>
      {lines && !direct && <span className="stop-service">{codes(lines)}</span>}
      {direct && (
        <span className="stop-service" data-direct={direct.length > 0}>
          {direct.length ? (
            <>
              {t("Direct", "सिधा")}
              <span className="block">{codes(direct)}</span>
            </>
          ) : (
            t("No direct ride", "सिधा सवारी छैन")
          )}
        </span>
      )}
      <ChevronRight className="chevron" />
    </button>
  );
}

export function LoadingVehicles() {
  const { t } = useLanguage();
  return (
    <p className="panel-note" role="status">
      {t("Loading vehicles…", "सवारीको विवरण लोड हुँदैछ…")}
    </p>
  );
}

export function VehicleRow({
  vehicle,
  line,
  now,
  departure,
  onSelect,
}: {
  vehicle: TrackedVehicle;
  line: Line;
  now: number;
  departure?: Arrival;
  onSelect: () => void;
}) {
  const { t, name, mode, time } = useLanguage();
  const end = line.stops[vehicle.direction === 1 ? line.stops.length - 1 : 0];
  const status =
    now - vehicle.recordedAt > FRESH_MS
      ? t("Signal delayed", "संकेत ढिलो")
      : vehicle.offRoute
        ? t("Off route", "मार्ग बाहिर")
        : null;
  return (
    <button type="button" className="list-row" data-item={`unit:${vehicle.id}`} onClick={onSelect}>
      <Badge route={line.route} />
      <span className="row-text">
        <strong>{vehicle.name}</strong>
        <small>
          {mode(line.route.mode)} ·{" "}
          {status ? (
            <span className="warning">{status}</span>
          ) : (
            `${t("Towards", "गन्तव्य")} ${name(end)}`
          )}
        </small>
        {departure && !status && (
          <small className="row-boarding">
            {t("Board at", "चढ्ने बिसौनी")} {name(departure.stop)}{" "}
            <span className="whitespace-nowrap">· {time(departure.at)}</span>
          </small>
        )}
      </span>
      <ChevronRight className="chevron" />
    </button>
  );
}
