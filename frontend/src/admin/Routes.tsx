import { boardingAt, type FleetVehicle, type Line, type Mode } from "@aayo/transit";
import {
  ArrowLeftRight,
  ChevronRight,
  ExternalLink,
  ListOrdered,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { reveal } from "../focus";
import { RoutePreview } from "../map/RoutePreview";
import { useNetwork } from "../rider/network";
import { normalizeQuery } from "../search";

const names: Record<Mode, string> = {
  bus: "Bus",
  micro: "Microbus",
  tempo: "Tempo",
  minibus: "Minibus",
};
type VehicleType = Mode | "";
export type RouteVisit = { id: string; query: string; filter: VehicleType };

function Types({
  id,
  value,
  change,
  locked,
}: {
  id?: string;
  value: VehicleType;
  change: (type: VehicleType) => void;
  locked?: boolean;
}) {
  const { network } = useNetwork();
  const modes = new Set(network.routes.map((r) => r.mode));
  return (
    <select
      id={id}
      aria-label="Vehicle type"
      value={value}
      disabled={locked}
      onChange={(e) => change(e.target.value as VehicleType)}
    >
      {!locked && <option value="">All types</option>}
      {Array.from(modes, (mode) => (
        <option value={mode} key={mode}>
          {names[mode]}
        </option>
      ))}
    </select>
  );
}

function endpoints(line: Line) {
  return `${line.stops[0].name} ↔ ${line.stops[line.stops.length - 1].name}`;
}

export function RouteSummary({ line }: { line: Line }) {
  const { route, stops, length } = line;
  return (
    <div className="aa-summary">
      <span className="aa-code" style={{ backgroundColor: route.color }}>
        {route.code}
      </span>
      <div>
        <strong>{endpoints(line)}</strong>
        <small>
          {names[route.mode]} · {stops.length} stops · {(length / 1000).toFixed(1)}&nbsp;km ·{" "}
          Rs&nbsp;{route.fare}
        </small>
      </div>
    </div>
  );
}

export function VehicleRoute({
  routeId,
  setRoute,
  locked,
}: {
  routeId: string;
  setRoute: (id: string) => void;
  locked: boolean;
}) {
  const { index } = useNetwork();
  const typeField = useId();
  const line = index.lines.get(routeId);
  const [filter, setFilter] = useState<VehicleType>(line?.route.mode ?? "");
  return (
    <>
      <label htmlFor={typeField}>
        Vehicle type
        <Types
          id={typeField}
          value={filter}
          locked={locked}
          change={(type) => {
            setFilter(type);
            if (type && line?.route.mode !== type) setRoute("");
          }}
        />
      </label>
      <label>
        Fixed route
        <select
          aria-label="Route"
          name="route"
          required
          value={routeId}
          onChange={(e) => {
            const next = e.target.value;
            setRoute(next);
            const mode = index.lines.get(next)?.route.mode;
            if (mode) setFilter(mode);
          }}
        >
          <option value="">Choose a route</option>
          {Array.from(index.lines.values())
            .filter((l) => !filter || l.route.mode === filter)
            .map((l) => (
              <option key={l.route.id} value={l.route.id}>
                {l.route.code} · {endpoints(l)} · {names[l.route.mode]}
              </option>
            ))}
        </select>
        <small>
          {locked
            ? "Only routes for this vehicle type are available."
            : "Both directions. This route sets the vehicle type at registration."}
        </small>
      </label>
      {line && (
        <div className="aa-preview">
          <RouteSummary line={line} />
          <RoutePreview
            shape={line.route.shape}
            color={line.route.color}
            label={`Route ${line.route.code} between ${endpoints(line)}`}
          />
        </div>
      )}
    </>
  );
}

type Actions = { add: (routeId: string) => void; view: (routeId: string) => void };

function RouteDetails({
  line,
  count,
  add,
  view,
  close,
}: Actions & { line: Line; count: number; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const [reverse, setReverse] = useState(false);
  const { route, stops } = line;
  const destination = reverse ? stops[0] : stops[stops.length - 1];
  return (
    <dialog
      className="aa-card aa-dialog aa-line-dialog"
      ref={ref}
      aria-labelledby="aa-line-title"
      onCancel={close}
    >
      <div className="aa-line-heading aa-line-bar">
        <h2 id="aa-line-title">Route {route.code}</h2>
        <a
          href={`/routes?${new URLSearchParams({ line: route.id })}`}
          target="_blank"
          rel="noreferrer"
        >
          Rider map <ExternalLink />
        </a>
        <button type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <RouteSummary line={line} />
      <RoutePreview
        shape={route.shape}
        color={route.color}
        label={`Route ${route.code} between ${endpoints(line)}`}
      />
      <div className="aa-line-actions">
        <button type="button" className="aa-primary" onClick={() => add(route.id)}>
          <Plus />
          Add vehicle
        </button>
        <button type="button" disabled={!count} onClick={() => view(route.id)}>
          Vehicles ({count})
        </button>
      </div>
      <div className="aa-line-heading">
        <h3>Towards {destination.name}</h3>
        <button type="button" aria-label="Reverse stop order" onClick={() => setReverse(!reverse)}>
          <ArrowLeftRight />
        </button>
      </div>
      <ol className="aa-stop-order">
        {(reverse ? [...stops].reverse() : stops).map((stop, i) => {
          const guide = boardingAt(line, stop.id, reverse ? -1 : 1)?.guide;
          return (
            <li key={stop.id}>
              <span>{i + 1}</span>
              <div>
                <strong>{stop.name}</strong>
                <small lang="ne">{stop.nameNe}</small>
                {guide && (
                  <p>
                    <b>{guide.kind === "fixed" ? "Fixed stop" : "Request stop"}</b> · {guide.note}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </dialog>
  );
}

export function Routes({
  vehicles,
  live,
  add,
  view,
  visit,
}: {
  vehicles: FleetVehicle[];
  live: Set<string>;
  add: Actions["add"];
  view: (visit: RouteVisit) => void;
  visit?: RouteVisit;
}) {
  const { index } = useNetwork();
  const [query, setQuery] = useState(visit?.query ?? "");
  const [filter, setFilter] = useState<VehicleType>(visit?.filter ?? "");
  const [selected, setSelected] = useState("");
  const previous = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    reveal(previous.current);
  }, []);
  const line = index.lines.get(selected);
  const needle = normalizeQuery(query);
  const lines = Array.from(index.lines.values()).filter(
    ({ route, stops }) =>
      (!filter || filter === route.mode) &&
      (!needle ||
        [route.code, route.id, names[route.mode]].some((s) => normalizeQuery(s).includes(needle)) ||
        stops.some((s) =>
          [s.id, s.name, s.nameNe, ...(s.aliases ?? [])].some((n) =>
            normalizeQuery(n).includes(needle),
          ),
        )),
  );
  const counts = new Map<string, { assigned: number; live: number }>();
  for (const { id, routeId } of vehicles) {
    const count = counts.get(routeId) ?? { assigned: 0, live: 0 };
    count.assigned++;
    if (live.has(id)) count.live++;
    counts.set(routeId, count);
  }
  return (
    <>
      <div className="aa-tools">
        <label className="aa-search">
          <Search />
          <input
            type="search"
            aria-label="Search routes"
            placeholder="Search route or stop"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Types value={filter} change={setFilter} />
      </div>
      <p>
        {lines.length} {lines.length === 1 ? "route" : "routes"} · Open a route to check both
        directions or add a vehicle.
      </p>
      {lines.length ? (
        <ul className="aa-lines">
          {lines.map((item) => {
            const { id, code } = item.route;
            const count = counts.get(id);
            const status = `${count?.assigned ?? 0} assigned · ${count?.live ?? 0} live`;
            return (
              <li key={id}>
                <button
                  type="button"
                  ref={id === visit?.id ? previous : undefined}
                  aria-haspopup="dialog"
                  aria-label={`${code} ${endpoints(item)} · ${names[item.route.mode]} · ${status}`}
                  onClick={() => setSelected(id)}
                >
                  <RouteSummary line={item} />
                  <span className="aa-count">{status}</span>
                  <ChevronRight />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="aa-empty">
          <ListOrdered />
          <strong>No matches</strong>
          <button
            type="button"
            onClick={() => {
              setFilter("");
              setQuery("");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {line && (
        <RouteDetails
          line={line}
          count={counts.get(selected)?.assigned ?? 0}
          add={(id) => {
            setSelected("");
            add(id);
          }}
          view={(id) => view({ id, query, filter })}
          close={() => setSelected("")}
        />
      )}
    </>
  );
}
