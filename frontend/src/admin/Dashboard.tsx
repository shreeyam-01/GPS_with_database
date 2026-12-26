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
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { request, SessionExpired } from "./api";
import { type Edit, Editor } from "./Editor";
import { Routes } from "./Routes";
import { SuggestionSetup } from "./SuggestionSetup";

type Props = { network: Network; fleet: Fleet; refresh: () => void; onExpired: () => void };
type View = "Vehicles" | "Devices" | "Routes" | "Events";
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
  const [filter, setFilter] = useState("");
  const [lineId, setLineId] = useState("");
  const [sort, setSort] = useState(sorts[0]);
  const [page, setPage] = useState(0);
  const list = useRef<HTMLElement>(null);
  function changePage(next: number) {
    setPage(next);
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ block: "start" });
  }
  const [edit, setEdit] = useState<Edit>();
  const [suggestions, setSuggestions] = useState<FleetVehicle>();
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState("");
  async function simulate(vehicle: FleetVehicle) {
    setAdding(vehicle.id);
    setNotice("");
    setRegistered("");
    try {
      const { id } = await request<{ id: string }>(
        `vehicles/${vehicle.id}/simulate`,
        "POST",
        {},
        { revision: vehicle.revision },
      );
      setNotice(
        `Assigned ${id} to ${vehicle.name}. ${fleet.worker?.enabled ? "Waiting for its first GPS report." : "Start the simulation to receive GPS reports."}`,
      );
    } catch (error) {
      if (error instanceof SessionExpired) onExpired();
      else setNotice((error as Error).message);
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
  const query = search.trim().toLowerCase();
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
      ({ vehicle, device, route, status }) =>
        (!lineId || vehicle?.routeId === lineId) &&
        (!filter || (filter === "Rejected fix" ? !!device?.rejected : status === filter)) &&
        [vehicle?.name, vehicle?.id, device?.id, route?.code, route?.mode]
          .join(" ")
          .toLowerCase()
          .includes(query),
    );
  }, [
    devices,
    events,
    filter,
    isVehicle,
    network.routes,
    query,
    time,
    vehicles,
    lineId,
    catalogue,
  ]);
  const logs = fleet.events.filter((e) => `${e.action} ${e.subject}`.toLowerCase().includes(query));
  const total = events ? logs.length : rows.length;
  const current = Math.min(page, Math.max(0, Math.ceil(total / pageSize) - 1));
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
  function show(next: View, status = "") {
    setView(next);
    setLineId("");
    setFilter(status);
    setSearch("");
    setPage(0);
    setNotice("");
    setRegistered("");
  }
  function open(item: Edit) {
    setNotice("");
    setRegistered("");
    setEdit(item);
  }
  return (
    <>
      <div className="aa-title">
        <div>
          <h1>Fleet overview</h1>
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
            onClick={() =>
              show(
                name === "Vehicles" ? "Vehicles" : "Devices",
                name === "Vehicles" || name === "Devices" ? "" : name,
              )
            }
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
            <button key={tab} type="button" aria-pressed={view === tab} onClick={() => show(tab)}>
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
            view={(id) => {
              show("Vehicles");
              setLineId(id);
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
                  placeholder={events ? "Search events" : "Search name, ID or route"}
                  value={search}
                  onChange={(e) => {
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
                <button type="button" className="aa-tracker" onClick={() => show("Vehicles")}>
                  Show all routes
                </button>
              </p>
            )}
            {notice && (
              <p className="aa-sender">
                <span role="status">{notice}</span>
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
            {total === 0 ? (
              <div className="aa-empty">
                <strong>{search || filter ? "No matches" : `No ${view.toLowerCase()} yet`}</strong>
                {(search || filter) && (
                  <button type="button" onClick={() => show(view)}>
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
                  {table
                    .getRowModel()
                    .rows.map(({ original: { id, vehicle, device, route, status } }) => {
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
                              {device.rejected.reason === "jump" ? "GPS jump" : "Weak GPS"} ignored
                              · {age(time - device.rejected.at)}
                            </small>
                          )}
                          {device.pairingExpiresAt && <small>Code pending</small>}
                          {device.senderExpiresAt && (
                            <small>Paired until {clock.format(device.senderExpiresAt)} NPT</small>
                          )}
                        </>
                      ) : vehicle && !virtual ? (
                        <>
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
                        </>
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
            refresh();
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
            refresh();
          }}
          close={() => setEdit(undefined)}
          saved={(message, created) => {
            if (created) {
              setVirtual(false);
              show(edit.kind === "vehicle" ? "Vehicles" : "Devices");
              if (edit.kind === "vehicle") setRegistered(created);
            }
            setNotice(message);
            refresh();
          }}
          refresh={refresh}
        />
      )}
    </>
  );
}
