import {
  type Device,
  EXPIRE_MS,
  type Fleet,
  type FleetVehicle,
  FRESH_MS,
  type Network,
  type Route,
} from "@aayo/transit";
import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  Activity,
  ArrowUp,
  BusFront,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Cpu,
  ExternalLink,
  History,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  Route as RouteIcon,
  Satellite,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { reveal } from "../focus";
import { normalizeQuery } from "../search";
import { request, SessionExpired } from "./api";
import { type Edit, Editor } from "./Editor";
import { Routes, type RouteVisit } from "./Routes";
import { SuggestionSetup } from "./SuggestionSetup";

type Props = {
  network: Network;
  fleet: Fleet;
  refresh: () => Promise<unknown>;
  onExpired: () => void;
};
type View = "Vehicles" | "Devices" | "Routes" | "Events";
type Notice = { message: string; id?: string; error?: boolean };
type FleetRow = {
  id: string;
  vehicle?: FleetVehicle;
  device?: Device;
  route?: Route;
  status: string;
};
const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});
const column = createColumnHelper<typeof features, FleetRow>();
const columns = column.columns([
  column.accessor("id", { sortFn: sortFn_alphanumeric }),
  column.accessor((row) => row.vehicle?.name, {
    id: "name",
    sortFn: sortFn_alphanumeric,
    sortUndefined: "last",
  }),
  column.accessor((row) => row.route?.code, {
    id: "route",
    sortFn: sortFn_alphanumeric,
    sortUndefined: "last",
  }),
  column.accessor((row) => row.device?.lastFix ?? undefined, { id: "fix", sortUndefined: "last" }),
]);
const sorts = [
  { label: "ID", id: "id", desc: false },
  { label: "Name", id: "name", desc: false },
  { label: "Route", id: "route", desc: false },
  { label: "Oldest fix", id: "fix", desc: false },
  { label: "Newest fix", id: "fix", desc: true },
];
const pageSize = 12;
const timeZone = "Asia/Kathmandu";
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone,
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const stamp = new Intl.DateTimeFormat("en-US", {
  timeZone,
  dateStyle: "medium",
  timeStyle: "medium",
});

function health(device: Device | undefined, time: number) {
  if (!device) return "No device";
  if (!device.enabled) return "Disabled";
  if (!device.vehicleId) return "Unassigned";
  if (device.lastFix === null) return "No fix";
  if (time - device.lastFix > FRESH_MS) return "Stale";
  return device.offRoute ? "Off route" : "Live";
}

function age(ms: number) {
  if (ms < 1000) return "Just now";
  if (ms < 60000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ago`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h ago`;
  return `${Math.floor(ms / 86400000)}d ago`;
}

function WorkerControls({
  worker,
  refresh,
  onExpired,
}: { worker: NonNullable<Fleet["worker"]> } & Pick<Props, "refresh" | "onExpired">) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await request("worker", "PUT", { enabled: !worker.enabled });
      await refresh();
    } catch (err) {
      if (err instanceof SessionExpired) onExpired();
      else setError("Couldn’t update the GPS worker. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  const help = {
    starting: "Connecting devices…",
    running:
      "Edit a device to disable its GPS. Pair a phone or rotate its token to replace a simulated sender.",
    paused: "Existing estimates expire after 45 seconds. Phone and hardware reports still work.",
    retrying: "Can’t start the GPS worker. Retrying every five seconds.",
    empty: "No enabled simulation devices are assigned.",
  };
  return (
    <section className="aa-card aa-worker" aria-label="Local simulation">
      <div role="status">
        <strong>GPS simulation · {worker.state}</strong>
        <p>{help[worker.state]}</p>
        {error && <p role="alert">{error}</p>}
      </div>
      <button type="button" className="aa-primary" disabled={busy} onClick={toggle}>
        {worker.enabled ? (
          <>
            <Pause />
            Pause simulation
          </>
        ) : (
          <>
            <Play />
            Start simulation
          </>
        )}
      </button>
    </section>
  );
}

export function Dashboard({ network, fleet, refresh, onExpired }: Props) {
  const [virtual, setVirtual] = useState(
    () =>
      fleet.vehicles.some((v) => v.simulated) &&
      ![...fleet.vehicles, ...fleet.devices].some((v) => !v.simulated),
  );
  const [view, setView] = useState<View>("Vehicles");
  const [search, setSearch] = useState("");
  // Find from a save message must reach the exact record, even if its ID
  // is also a prefix of several pages of other vehicle or device IDs.
  const [found, setFound] = useState("");
  const [filter, setFilter] = useState("");
  const [routeVisit, setRouteVisit] = useState<RouteVisit>();
  const lineId = view === "Vehicles" ? routeVisit?.id : undefined;
  const [sort, setSort] = useState(sorts[0]);
  const [page, setPage] = useState(0);
  const list = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // Switching from a short or empty list can add several screens of
  // results. Scroll after the new rows exist, and only on a user action.
  const [jump, setJump] = useState(0);
  useLayoutEffect(() => {
    if (!jump) return;
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ block: "start" });
  }, [jump]);
  function changePage(next: number) {
    setPage(next);
    setJump((n) => n + 1);
  }
  const [edit, setEdit] = useState<Edit>();
  const [suggestions, setSuggestions] = useState<FleetVehicle>();
  const [notice, setNotice] = useState<Notice>();
  const feedback = useRef<HTMLParagraphElement>(null);
  const edited = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (found) reveal(edited.current);
  }, [found]);
  useLayoutEffect(() => {
    if (notice && !edit) reveal(feedback.current);
  }, [notice, edit]);
  const [adding, setAdding] = useState("");
  async function simulate(vehicle: FleetVehicle) {
    setAdding(vehicle.id);
    setNotice(undefined);
    setRegistered("");
    try {
      const { id } = await request<{ id: string }>(
        `vehicles/${vehicle.id}/simulate`,
        "POST",
        {},
        { revision: vehicle.revision },
      );
      setNotice({
        id: vehicle.id,
        message: `Assigned ${id} to ${vehicle.name}. ${fleet.worker?.enabled ? "Waiting for its first GPS report." : "Start the simulation to receive GPS reports."}`,
      });
    } catch (error) {
      if (error instanceof SessionExpired) onExpired();
      else setNotice({ error: true, id: vehicle.id, message: (error as Error).message });
    } finally {
      await refresh();
      setAdding("");
    }
  }
  const [registered, setRegistered] = useState("");
  const vehicles = useMemo(
    () => fleet.vehicles.filter((v) => v.simulated === virtual),
    [fleet.vehicles, virtual],
  );
  const devices = useMemo(
    () => fleet.devices.filter((d) => d.simulated === virtual),
    [fleet.devices, virtual],
  );
  const { time } = fleet;
  const feeds = devices.map((d) => health(d, time));
  const stats = [
    { name: "Vehicles", count: vehicles.length, icon: BusFront },
    { name: "Devices", count: devices.length, icon: Cpu },
    { name: "Live", count: feeds.filter((s) => s === "Live").length, icon: Radio },
    { name: "Off route", count: feeds.filter((s) => s === "Off route").length, icon: Waypoints },
    { name: "Stale", count: feeds.filter((s) => s === "Stale").length, icon: Clock3 },
  ];
  const isVehicle = view === "Vehicles";
  const catalogue = view === "Routes";
  const line = network.routes.find((r) => r.id === lineId);
  const events = view === "Events";
  const query = normalizeQuery(search);
  const rows = useMemo(() => {
    if (events || catalogue) return [];
    const routes = new Map(network.routes.map((r) => [r.id, r]));
    const byVehicle = new Map(devices.map((d) => [d.vehicleId, d]));
    const byId = new Map(vehicles.map((v) => [v.id, v]));
    function row(id: string, vehicle?: FleetVehicle, device?: Device): FleetRow {
      const route = vehicle && routes.get(vehicle.routeId);
      const status = health(device, time);
      return { id, vehicle, device, route, status };
    }
    return (
      isVehicle
        ? vehicles.map((v) => row(v.id, v, byVehicle.get(v.id)))
        : devices.map((d) => row(d.id, d.vehicleId ? byId.get(d.vehicleId) : undefined, d))
    ).filter(
      ({ id, vehicle, device, route, status }) =>
        (!found || id === found) &&
        (!lineId || vehicle?.routeId === lineId) &&
        (!filter || (filter === "Rejected fix" ? !!device?.rejected : status === filter)) &&
        (!query ||
          [vehicle?.name, vehicle?.id, device?.id, route?.code, route?.mode].some(
            (value) => value && normalizeQuery(value).includes(query),
          )),
    );
  }, [
    devices,
    events,
    filter,
    found,
    isVehicle,
    network.routes,
    query,
    time,
    vehicles,
    lineId,
    catalogue,
  ]);
  const logs =
    events && query
      ? fleet.events.filter((e) => normalizeQuery(`${e.action} ${e.subject}`).includes(query))
      : fleet.events;
  const total = events ? logs.length : rows.length;
  const pages = Math.ceil(total / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  if (current !== page) setPage(current);
  const table = useTable({
    features,
    columns,
    data: rows,
    autoResetPageIndex: false,
    state: useMemo(
      () => ({
        sorting: [sort],
        pagination: { pageIndex: current, pageSize },
      }),
      [sort, current],
    ),
  });
  const start = current * pageSize;
  const visibleRows = table.getRowModel().rows;
  const hiddenRecord =
    notice?.id &&
    !visibleRows.some(({ original }) => original.id === notice.id) &&
    (isVehicle ? vehicles : devices).some((row) => row.id === notice.id);
  function show(next: View, status = "", visit?: RouteVisit) {
    setView(next);
    setRouteVisit(visit);
    setFilter(status);
    setFound("");
    setSearch("");
    setPage(0);
    setNotice(undefined);
    setRegistered("");
  }
  function open(item: Edit) {
    setNotice(undefined);
    setRegistered("");
    setEdit(item);
  }
  return (
    <>
      <div className="aa-title">
        <div>
          <h1 ref={title} tabIndex={-1}>
            Fleet overview
          </h1>
          <p>
            <Activity />
            Updated {clock.format(time)} NPT · Refreshes every 10s
          </p>
          <p>
            {network.source === "pilot" ? "Illustrative pilot" : "Operator catalogue"}
            {" · "}
            {network.routes.length === 1 ? "1 route" : `${network.routes.length} routes`} ·{" "}
            {network.stops.length} stops
          </p>
        </div>
        {(virtual ||
          fleet.vehicles.some((v) => v.simulated) ||
          fleet.devices.some((d) => d.simulated)) && (
          <div className="aa-switch">
            {["Actual", "Simulated"].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={virtual === Boolean(i)}
                onClick={() => {
                  setVirtual(Boolean(i));
                  show(events ? "Vehicles" : view);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {fleet.worker && (
        <WorkerControls worker={fleet.worker} refresh={refresh} onExpired={onExpired} />
      )}
      <div className="aa-card aa-stats">
        {stats.map(({ name, count, icon: Icon }) => (
          <button
            key={name}
            type="button"
            data-health={name}
            onClick={() => {
              show(
                name === "Vehicles" ? "Vehicles" : "Devices",
                name === "Vehicles" || name === "Devices" ? "" : name,
              );
              changePage(0);
            }}
          >
            <span>
              <Icon />
              {name}
            </span>
            <strong>{count}</strong>
          </button>
        ))}
      </div>
      <section className="aa-card aa-list" ref={list} tabIndex={-1} aria-label={view}>
        <div className="aa-tabs">
          {(["Vehicles", "Devices", "Routes", "Events"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={view === tab}
              onClick={() => {
                if (view !== tab) show(tab);
                changePage(tab === view ? current : 0);
              }}
            >
              {tab === "Vehicles" ? (
                <BusFront />
              ) : tab === "Devices" ? (
                <Cpu />
              ) : tab === "Routes" ? (
                <RouteIcon />
              ) : (
                <History />
              )}
              {tab}
            </button>
          ))}
          <button
            type="button"
            className="aa-overview"
            aria-label="Back to fleet overview"
            title="Back to fleet overview"
            onClick={() => {
              title.current?.focus({ preventScroll: true });
              title.current?.closest(".aayo-admin")?.scrollTo(0, 0);
            }}
          >
            <ArrowUp />
          </button>
        </div>
        {catalogue ? (
          <Routes
            vehicles={vehicles}
            live={
              new Set(
                devices.flatMap((device, i) =>
                  feeds[i] === "Live" && device.vehicleId ? [device.vehicleId] : [],
                ),
              )
            }
            add={(routeId) => open({ kind: "vehicle", routeId })}
            visit={routeVisit}
            view={(visit) => {
              show("Vehicles", "", visit);
              changePage(0);
            }}
          />
        ) : (
          <>
            <div className="aa-tools">
              <label className="aa-search">
                <Search />
                <input
                  type="search"
                  aria-label={`Search ${view.toLowerCase()}`}
                  placeholder={events ? "Search events" : "Name, ID, route"}
                  value={found || search}
                  onChange={(e) => {
                    setFound("");
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                />
              </label>
              {!events && (
                <>
                  <select
                    aria-label="Feed status"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="">All statuses</option>
                    {[
                      "Live",
                      "Off route",
                      "Stale",
                      "Rejected fix",
                      "No fix",
                      "Disabled",
                      isVehicle ? "No device" : "Unassigned",
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Sort by"
                    value={sort.label}
                    onChange={(e) => {
                      setSort(sorts[e.target.selectedIndex]);
                      setPage(0);
                    }}
                  >
                    {sorts.map(({ label }) => (
                      <option key={label} value={label}>
                        {label === "ID" ? "Sort by ID" : label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="aa-primary"
                    onClick={() =>
                      open(isVehicle ? { kind: "vehicle", routeId: lineId } : { kind: "device" })
                    }
                  >
                    <Plus />
                    Add {isVehicle ? "vehicle" : "device"}
                  </button>
                </>
              )}
            </div>
            {line && (
              <p className="aa-sender">
                Route {line.code} only{" "}
                <button
                  type="button"
                  className="aa-tracker"
                  onClick={() => show("Routes", "", routeVisit)}
                >
                  Back to {line.code} in Routes
                </button>
                <button type="button" className="aa-tracker" onClick={() => show("Vehicles")}>
                  Show all routes
                </button>
              </p>
            )}
            {notice && (
              <p className="aa-sender aa-feedback" tabIndex={-1} ref={feedback}>
                <span role={notice.error ? "alert" : "status"}>{notice.message}</span>
                {hiddenRecord && (
                  <button
                    type="button"
                    className="aa-tracker"
                    onClick={() => {
                      show(view);
                      setFound(notice.id ?? "");
                    }}
                  >
                    Find {isVehicle ? "vehicle" : "device"}
                  </button>
                )}
                {registered && !fleet.devices.some((d) => d.vehicleId === registered) && (
                  <button
                    type="button"
                    className="aa-tracker"
                    onClick={() => open({ kind: "device", vehicleId: registered })}
                  >
                    <Satellite />
                    Set up GPS
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss message"
                  onClick={() => {
                    setNotice(undefined);
                    reveal(edited.current ?? list.current?.querySelector("input") ?? null);
                  }}
                >
                  <X />
                </button>
              </p>
            )}
            {view === "Devices" && (
              <p className="aa-sender">
                <a className="aa-tracker" href="/tracker" target="_blank" rel="noreferrer">
                  <Satellite />
                  Open phone GPS sender
                </a>
                Pair an authorized phone with a code or provision GPS hardware with a token.
              </p>
            )}
            {events ? (
              <p>Recent activity across the fleet</p>
            ) : (
              virtual && (
                <p>
                  Simulated records are read-only. New records go to Actual.
                  {isVehicle && " Test suggestion links reset on restart."}
                </p>
              )
            )}
            {total > 0 && (
              <div className="aa-page">
                <span>
                  {total} {total === 1 ? view.toLowerCase().slice(0, -1) : view.toLowerCase()}
                </span>
                {pages > 1 && (
                  <select
                    aria-label="Go to page"
                    value={current}
                    onChange={(event) => changePage(Number(event.target.value))}
                  >
                    {Array.from({ length: pages }, (_, i) => i + 1).map((number) => (
                      <option key={number} value={number - 1}>
                        Page {number} of {pages}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {total === 0 ? (
              <div className="aa-empty">
                <strong>
                  {search || filter || found ? "No matches" : `No ${view.toLowerCase()} yet`}
                </strong>
                {(search || filter || found) && (
                  <button
                    type="button"
                    onClick={() => {
                      show(view, "", routeVisit);
                      changePage(0);
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : events ? (
              <ul>
                {logs.slice(start, start + pageSize).map((event) => (
                  <li className="aa-event" key={`${event.at}:${event.action}:${event.subject}`}>
                    <strong>{event.action.replace(/[._-]/g, " ")}</strong>
                    <span>{event.subject}</span>
                    <time dateTime={new Date(event.at).toISOString()}>
                      {stamp.format(event.at)} NPT
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <div className="aa-row aa-head" aria-hidden="true">
                  <span>{isVehicle ? "Vehicle" : "Device"}</span>
                  <span>{isVehicle ? "Device" : "Vehicle"}</span>
                  <span>Route</span>
                  <span>Feed</span>
                  <span>Last fix</span>
                </div>
                <ul>
                  {visibleRows.map(({ original: { id, vehicle, device, route, status } }) => {
                    const fix = device?.lastFix;
                    const publicFix = device?.enabled && fix != null && time - fix <= EXPIRE_MS;
                    const vehicleLabel = vehicle ? (
                      <>
                        {publicFix ? (
                          <a
                            className="aa-map"
                            href={`/routes?${new URLSearchParams({ line: vehicle.routeId, vehicle: vehicle.id })}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`${vehicle.name} (${vehicle.id}) on rider map (opens in new tab)`}
                          >
                            {vehicle.name} <ExternalLink aria-hidden="true" />
                          </a>
                        ) : (
                          <strong>{vehicle.name}</strong>
                        )}
                        <small>{vehicle.id}</small>
                        {isVehicle && (
                          <button
                            type="button"
                            className="aa-notes"
                            aria-label={`Suggestions for ${vehicle.id}`}
                            onClick={() => setSuggestions(vehicle)}
                          >
                            <Mail />
                            Suggestions
                            {vehicle.suggestions === "pending"
                              ? " · Invited"
                              : vehicle.suggestions === "open"
                                ? " · On"
                                : ""}
                          </button>
                        )}
                      </>
                    ) : (
                      "Unassigned"
                    );
                    const tracker = device ? (
                      <>
                        {device.id}
                        {device.managed && <small>GPS simulation</small>}
                        {device.rejected && (
                          <small className="aa-danger">
                            {device.rejected.reason === "jump" ? "GPS jump" : "Weak GPS"} ignored ·{" "}
                            {age(time - device.rejected.at)}
                          </small>
                        )}
                        {device.pairingExpiresAt && <small>Code pending</small>}
                        {device.senderExpiresAt && (
                          <small>Paired until {clock.format(device.senderExpiresAt)} NPT</small>
                        )}
                      </>
                    ) : vehicle && !virtual ? (
                      <div className="aa-gps-actions">
                        <button
                          type="button"
                          className="aa-tracker"
                          aria-label={`Set up GPS for ${vehicle.id}`}
                          onClick={() => open({ kind: "device", vehicleId: vehicle.id })}
                        >
                          Set up GPS
                        </button>
                        {fleet.worker && (
                          <button
                            type="button"
                            className="aa-tracker"
                            disabled={!!adding}
                            aria-label={`Simulate GPS for ${vehicle.id}`}
                            onClick={() => simulate(vehicle)}
                          >
                            {adding === vehicle.id ? "Adding…" : "Simulate GPS"}
                          </button>
                        )}
                      </div>
                    ) : (
                      "No device"
                    );
                    return (
                      <li className="aa-row" key={id}>
                        <div>{isVehicle ? vehicleLabel : <strong>{tracker}</strong>}</div>
                        <div>{isVehicle ? tracker : vehicleLabel}</div>
                        <div>
                          {route ? (
                            <span className="aa-route">
                              <i style={{ backgroundColor: route.color }} />
                              {route.code} · {route.mode}
                            </span>
                          ) : (
                            "—"
                          )}
                        </div>
                        <span className="aa-badge" data-health={status}>
                          {status}
                        </span>
                        <div>
                          {fix != null ? (
                            <time
                              title={`${stamp.format(fix)} NPT`}
                              dateTime={new Date(fix).toISOString()}
                            >
                              {age(time - fix)}
                            </time>
                          ) : (
                            "—"
                          )}
                        </div>
                        {!virtual && (
                          <button
                            type="button"
                            ref={id === (notice?.id ?? found) ? edited : undefined}
                            aria-label={`Edit ${isVehicle ? "vehicle" : "device"} ${id}`}
                            onClick={() =>
                              open(
                                isVehicle
                                  ? { kind: "vehicle", vehicle }
                                  : { kind: "device", device },
                              )
                            }
                          >
                            <Pencil />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {total > 0 && (
              <div className="aa-pagination">
                <span aria-live="polite">
                  {start + 1}–{Math.min(start + pageSize, total)} of {total}
                </span>
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={!current}
                  onClick={() => changePage(current - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={start + pageSize >= total}
                  onClick={() => changePage(current + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {suggestions && (
        <SuggestionSetup
          vehicle={suggestions}
          close={() => {
            void refresh();
            setSuggestions(undefined);
          }}
          refresh={refresh}
          onExpired={onExpired}
        />
      )}
      {edit && (
        <Editor
          edit={edit}
          fleet={fleet}
          network={network}
          onExpired={onExpired}
          onConflict={() => {
            setEdit(undefined);
            void refresh();
          }}
          close={() => setEdit(undefined)}
          saved={(message, created) => {
            if (created) {
              setVirtual(false);
              show(edit.kind === "vehicle" ? "Vehicles" : "Devices");
              if (edit.kind === "vehicle") setRegistered(created);
            }
            const existing = edit.kind === "vehicle" ? edit.vehicle : edit.device;
            setNotice({ message, id: created ?? existing?.id });
            void refresh();
          }}
          refresh={refresh}
        />
      )}
    </>
  );
}
