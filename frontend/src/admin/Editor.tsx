import type { Device, Fleet, FleetVehicle, Network } from "@aayo/transit";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RecordChanged, request, SessionExpired } from "./api";

export type Edit =
  { kind: "vehicle"; vehicle?: FleetVehicle } | { kind: "device"; device?: Device };
type Action = "save" | "rotate" | "delete";
type Props = {
  edit: Edit;
  fleet: Fleet;
  network: Network;
  close: () => void;
  onExpired: () => void;
  onConflict: () => void;
  saved: (message: string, created: boolean) => void;
};

export function Editor({ edit, fleet, network, close, onExpired, onConflict, saved }: Props) {
  const vehicle = edit.kind === "vehicle" ? edit.vehicle : undefined;
  const device = edit.kind === "device" ? edit.device : undefined;
  const existing = vehicle ?? device;
  const [id, setId] = useState(existing?.id ?? "");
  const [name, setName] = useState(vehicle?.name ?? "");
  const [routeId, setRoute] = useState(vehicle?.routeId ?? "");
  const [vehicleId, setVehicle] = useState(device?.vehicleId ?? "");
  const [enabled, setEnabled] = useState(device?.enabled ?? true);
  const [confirm, setConfirm] = useState<Action>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [token, setToken] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const assigned = vehicle && fleet.devices.find((d) => d.vehicleId === vehicle.id);
  const stops = new Map(network.stops.map((s) => [s.id, s.name]));
  const taken = new Set(fleet.devices.filter((d) => d.id !== device?.id).map((d) => d.vehicleId));
  const reassigned = device && (device.vehicleId ?? "") !== vehicleId;
  const disable = device?.enabled && !enabled;
  const reroute = vehicle && routeId !== vehicle.routeId;
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    if (confirm || token || error) title.current?.focus();
  }, [confirm, token, error]);

  async function submit(action: Action) {
    setError("");
    if (!confirm && (action !== "save" || reassigned || disable || reroute)) {
      setConfirm(action);
      return;
    }
    if (edit.kind === "vehicle" && action === "save" && name.trim().length < 2) {
      setError("Enter at least two characters for the vehicle name.");
      return;
    }
    const path = `${edit.kind}s${existing ? `/${encodeURIComponent(id)}` : ""}`;
    const fields =
      edit.kind === "vehicle" ? { name: name.trim(), routeId } : { vehicleId: vehicleId || null };
    setPending(true);
    try {
      const match = { revision: existing?.revision };
      let issuedToken: string | undefined;
      if (action === "delete") {
        await request(path, "DELETE", undefined, match);
      } else if (action === "rotate") {
        const result = await request<{ token: string }>(`${path}/rotate`, "POST", {}, match);
        issuedToken = result.token;
      } else if (existing) {
        await request(path, "PUT", device ? { ...fields, enabled } : fields, match);
      } else {
        const result = await request<{ token?: string }>(path, "POST", { id, ...fields });
        if (edit.kind === "device") issuedToken = result.token;
      }
      saved(
        `${id} ${action === "delete" ? "deleted" : action === "rotate" ? "token rotated" : existing ? "updated" : "added"}.`,
        !existing,
      );
      if (issuedToken) setToken(issuedToken);
      else close();
    } catch (e) {
      if (e instanceof SessionExpired) onExpired();
      else {
        setConflict(e instanceof RecordChanged);
        setError((e as Error).message);
      }
    } finally {
      setPending(false);
    }
  }
  function cancel() {
    if (conflict) onConflict();
    else if (confirm) {
      setConfirm(undefined);
      setError("");
      title.current?.focus();
    } else close();
  }
  const heading = conflict
    ? "Fleet record changed"
    : token
      ? "Device token"
      : confirm === "delete"
        ? `Delete ${edit.kind}?`
        : confirm === "rotate"
          ? "Rotate token?"
          : confirm
            ? "Confirm changes"
            : `${existing ? "Edit" : "Add"} ${edit.kind}`;
  return (
    <dialog
      className="aa-card aa-dialog"
      ref={dialog}
      aria-labelledby="aa-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending && !token) cancel();
      }}
    >
      <h2 id="aa-title" tabIndex={-1} ref={title}>
        {heading}
      </h2>
      {conflict ? (
        <>
          <p role="alert">{error}</p>
          <div className="aa-footer">
            <button type="button" className="aa-primary" onClick={onConflict}>
              Refresh fleet
            </button>
          </div>
        </>
      ) : token ? (
        <Token id={id} token={token} close={close} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(confirm ?? "save");
          }}
        >
          <fieldset disabled={pending}>
            {confirm ? (
              <>
                <strong>{id}</strong>
                {confirm === "delete" ? (
                  <p>
                    This permanently removes the {edit.kind}
                    {device ? " and revokes its token" : ""}. You can’t undo this.
                  </p>
                ) : confirm === "rotate" ? (
                  <p>
                    The current token will stop working immediately. Update the device with the new
                    token to resume reporting.
                  </p>
                ) : (
                  <>
                    {reassigned && (
                      <p>
                        Changing the assignment from {device.vehicleId || "unassigned"} to{" "}
                        {vehicleId || "unassigned"} clears the last fix.
                      </p>
                    )}
                    {disable && <p>This device will stop accepting GPS updates.</p>}
                    {reroute && (
                      <p>
                        Move this vehicle to {network.routes.find((r) => r.id === routeId)?.code}?
                        Its mode follows the new route.
                      </p>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                {existing ? (
                  <p>
                    ID: <strong>{id}</strong>
                  </p>
                ) : (
                  <label>
                    {edit.kind === "vehicle" ? "Vehicle" : "Device"} ID
                    <input
                      aria-label={edit.kind === "vehicle" ? "Vehicle ID" : "Device ID"}
                      aria-describedby="aa-id-help"
                      required
                      pattern="[a-zA-Z0-9][a-zA-Z0-9_\-]{1,31}"
                      minLength={2}
                      maxLength={32}
                      autoCapitalize="none"
                      spellCheck={false}
                      value={id}
                      onChange={(e) => setId(e.target.value)}
                    />
                    <small id="aa-id-help">
                      2–32 letters, digits, hyphens or underscores. Start with a letter or digit.
                    </small>
                  </label>
                )}
                {edit.kind === "vehicle" ? (
                  <>
                    <label>
                      Vehicle name
                      <input
                        required
                        minLength={2}
                        maxLength={48}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label>
                      Route
                      <select
                        aria-label="Route"
                        required
                        value={routeId}
                        onChange={(e) => setRoute(e.target.value)}
                      >
                        <option value="">Choose a route</option>
                        {network.routes.map((route) => (
                          <option key={route.id} value={route.id}>
                            {route.code} · {stops.get(route.stops[0])} –{" "}
                            {stops.get(route.stops[route.stops.length - 1])} · {route.mode}
                          </option>
                        ))}
                      </select>
                    </label>
                    {assigned && (
                      <p>
                        Unassign device <strong>{assigned.id}</strong> before deleting this vehicle.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <label>
                      Assigned vehicle
                      <select
                        aria-label="Assigned vehicle"
                        aria-describedby="aa-vehicle-help"
                        value={vehicleId}
                        onChange={(e) => setVehicle(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {fleet.vehicles
                          .filter((v) => !v.simulated && !taken.has(v.id))
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} · {v.id}
                            </option>
                          ))}
                      </select>
                      <small id="aa-vehicle-help">
                        Only vehicles without another device are available.
                      </small>
                    </label>
                    {device && (
                      <label className="aa-check">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => setEnabled(e.target.checked)}
                        />
                        Device enabled
                      </label>
                    )}
                  </>
                )}
                {existing && (
                  <div className="aa-actions">
                    {device && (
                      <button type="button" onClick={() => submit("rotate")}>
                        <KeyRound />
                        Rotate token
                      </button>
                    )}
                    <button
                      type="button"
                      className="aa-danger"
                      disabled={!!assigned}
                      onClick={() => submit("delete")}
                    >
                      <Trash2 />
                      Delete {edit.kind}
                    </button>
                  </div>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="aa-footer">
              <button type="button" onClick={cancel}>
                {confirm ? "Back" : "Cancel"}
              </button>
              <button type="submit" className={confirm === "delete" ? "aa-delete" : "aa-primary"}>
                {pending
                  ? "Working…"
                  : confirm === "delete"
                    ? "Confirm deletion"
                    : confirm === "rotate"
                      ? "Rotate token"
                      : existing
                        ? "Save changes"
                        : `Add ${edit.kind}`}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}

function Token({ id, token, close }: { id: string; token: string; close: () => void }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setStatus("Copied");
    } catch {
      setStatus("Select and copy the token manually.");
    }
  }
  return (
    <div className="aa-token">
      <p>
        <strong>Shown only once.</strong> Store this token securely before closing.
      </p>
      <code>{token}</code>
      <button type="button" onClick={copy}>
        {status === "Copied" ? <Check /> : <Copy />}Copy token
      </button>
      <span role="status">{status}</span>
      <p>
        Set <code>deviceId</code> to <strong>{id}</strong> in each GPS update. Send the token in the
        HTTP header:
      </p>
      <code>Authorization: Bearer &lt;token&gt;</code>
      <p>
        Using a mounted phone? Open <strong>/tracker</strong> on the authorized phone and enter the
        device ID and token there. Start sharing while parked.
      </p>
      <div className="aa-footer">
        <button type="button" className="aa-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
