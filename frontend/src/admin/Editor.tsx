import type { Device, Fleet, FleetVehicle, Network, PairingCode } from "@aayo/transit";
import { Check, Copy, Cpu, KeyRound, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import { RecordChanged, request, SessionExpired } from "./api";
import { Pairing } from "./Pairing";
import { VehicleRoute } from "./Routes";
import { useFormDialog } from "./useFormDialog";

export type Edit =
  | { kind: "vehicle"; vehicle?: FleetVehicle; routeId?: string }
  | { kind: "device"; device?: Device; vehicleId?: string };
type Action = "save" | "rotate" | "delete" | "pair" | "cancel";
type Props = {
  edit: Edit;
  fleet: Fleet;
  network: Network;
  close: () => void;
  onExpired: () => void;
  onConflict: () => void;
  saved: (message: string, created?: string) => void;
  refresh: () => Promise<unknown>;
};

export function Editor({
  edit,
  fleet,
  network,
  close,
  onExpired,
  onConflict,
  saved,
  refresh,
}: Props) {
  const vehicle = edit.kind === "vehicle" ? edit.vehicle : undefined;
  const device = edit.kind === "device" ? edit.device : undefined;
  const existing = vehicle ?? device;
  const prefill = edit.kind === "device" ? edit.vehicleId : "";
  const [id, setId] = useState(existing?.id ?? (prefill ? `gps-${prefill}`.slice(0, 32) : ""));
  const [name, setName] = useState(vehicle?.name ?? "");
  const [routeId, setRoute] = useState(
    vehicle?.routeId ?? (edit.kind === "vehicle" ? edit.routeId : "") ?? "",
  );
  const [vehicleId, setVehicle] = useState(device?.vehicleId ?? prefill ?? "");
  const [browser, setBrowser] = useState(!!prefill);
  const [pairing, setPairing] = useState<PairingCode>();
  const [enabled, setEnabled] = useState(device?.enabled ?? true);
  const [confirm, setConfirm] = useState<Action>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [token, setToken] = useState("");
  const { dialog, title, backTo } = useFormDialog(
    token ? "token" : (pairing?.expiresAt ?? confirm),
    error,
  );
  const assigned = vehicle && fleet.devices.find((d) => d.vehicleId === vehicle.id);
  const taken = new Set(fleet.devices.filter((d) => d.id !== device?.id).map((d) => d.vehicleId));
  const reassigned = device && (device.vehicleId ?? "") !== vehicleId;
  const disable = device?.enabled && !enabled;
  const reroute = vehicle && routeId !== vehicle.routeId;
  const canPair = device?.enabled && enabled && !reassigned && !!vehicleId;
  const linked = fleet.vehicles.find((v) => v.id === vehicleId);
  const current = fleet.devices.find((d) => d.id === device?.id);

  async function submit(action: Action) {
    setError("");
    if (!confirm && !pairing && (action !== "save" || reassigned || disable || reroute)) {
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
      const match = { revision: pairing?.revision ?? existing?.revision };
      let issuedToken: string | undefined;
      if (action === "cancel" && pairing) {
        await request(
          `devices/${encodeURIComponent(id)}/cancel`,
          "POST",
          { code: pairing.code },
          match,
        );
        saved(`${id} pairing code cancelled.`);
        close();
        return;
      }
      if (action === "pair" || (!existing && browser)) {
        const create = !existing && !pairing;
        const issued = create
          ? await request<PairingCode>("senders", "POST", { id, vehicleId })
          : await request<PairingCode>(
              `devices/${encodeURIComponent(id)}/pair`,
              "POST",
              undefined,
              match,
            );
        setPairing(issued);
        setConfirm(undefined);
        saved(create ? `${id} added.` : `${id} pairing code issued.`, create ? id : undefined);
        return;
      }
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
        existing ? undefined : id,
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
      backTo.current =
        confirm !== "save" ? confirm : reroute ? "route" : reassigned ? "vehicle" : "enabled";
      setConfirm(undefined);
      setError("");
    } else close();
  }
  const heading = conflict
    ? "Fleet record changed"
    : token
      ? "Device token"
      : pairing
        ? "Pair GPS sender"
        : confirm === "pair"
          ? "Issue a pairing code?"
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
        if (!pending && !token && !pairing) cancel();
      }}
    >
      <h2 id="aa-title" tabIndex={-1} ref={title}>
        {heading}
      </h2>
      {conflict ? (
        <>
          <p role="alert" tabIndex={-1}>
            {error}
          </p>
          <div className="aa-footer">
            <button type="button" className="aa-primary" onClick={onConflict}>
              Refresh fleet
            </button>
          </div>
        </>
      ) : token ? (
        <Token id={id} token={token} close={close} />
      ) : pairing ? (
        <Pairing
          key={pairing.expiresAt}
          id={id}
          vehicleId={vehicleId}
          code={pairing}
          fleet={fleet}
          pending={pending}
          error={error}
          cancel={() => submit("cancel")}
          renew={() => submit("pair")}
          done={close}
          refresh={refresh}
        />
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
                {confirm === "pair" ? (
                  <p>
                    This replaces any unused code for {linked?.name ?? vehicleId}. Claiming the new
                    code disconnects the previous sender, revokes the hardware token and clears the
                    last fix. Only share it with the authorized operator.
                  </p>
                ) : confirm === "delete" ? (
                  <p>
                    This permanently removes the {edit.kind}
                    {device ? " and revokes its token" : ""}. You can’t undo this.
                  </p>
                ) : confirm === "rotate" ? (
                  <p>
                    The current token and any browser pairing will stop working immediately. Update
                    the device with the new token to resume reporting.
                  </p>
                ) : (
                  <>
                    {reassigned && (
                      <p>
                        Changing the assignment from {device.vehicleId || "unassigned"} to{" "}
                        {vehicleId || "unassigned"} clears the last fix and ends any browser
                        pairing.
                      </p>
                    )}
                    {disable && <p>This device will stop accepting GPS updates.</p>}
                    {reroute && (
                      <p>
                        Move this vehicle from{" "}
                        {network.routes.find((r) => r.id === vehicle.routeId)?.code} to{" "}
                        {network.routes.find((r) => r.id === routeId)?.code}? This clears its last
                        fix and ends any browser pairing.
                      </p>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                {edit.kind === "device" && !device && (
                  <>
                    <div className="aa-switch">
                      <button type="button" aria-pressed={browser} onClick={() => setBrowser(true)}>
                        <Smartphone />
                        Pair sender
                      </button>
                      <button
                        type="button"
                        aria-pressed={!browser}
                        onClick={() => setBrowser(false)}
                      >
                        <Cpu />
                        GPS hardware
                      </button>
                    </div>
                    <p>
                      {browser
                        ? "Use a five-minute code on an authorized phone or computer. No operator login needed on the sender."
                        : "Get a long-term token for a GPS unit that sends HTTPS updates."}
                    </p>
                  </>
                )}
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
                    <VehicleRoute routeId={routeId} setRoute={setRoute} locked={!!vehicle} />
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
                        name="vehicle"
                        aria-describedby="aa-vehicle-help"
                        value={vehicleId}
                        required={browser}
                        onChange={(e) => setVehicle(e.target.value)}
                      >
                        <option value="">{browser ? "Choose a vehicle" : "Unassigned"}</option>
                        {fleet.vehicles
                          .filter((v) => !v.simulated && !taken.has(v.id))
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} · {v.id} ·{" "}
                              {network.routes.find((r) => r.id === v.routeId)?.code}
                            </option>
                          ))}
                      </select>
                      <small id="aa-vehicle-help">Only vehicles without another device.</small>
                    </label>
                    {device && (
                      <label className="aa-check">
                        <input
                          type="checkbox"
                          name="enabled"
                          checked={enabled}
                          onChange={(e) => setEnabled(e.target.checked)}
                        />
                        Device enabled
                      </label>
                    )}
                    {canPair && (
                      <div className="aa-guide">
                        <strong>
                          {current?.senderExpiresAt
                            ? "Browser paired"
                            : current?.pairingExpiresAt
                              ? "Code pending"
                              : "Phone or computer"}
                        </strong>
                        <p>
                          {current?.senderExpiresAt
                            ? `Access expires ${new Date(current.senderExpiresAt).toLocaleString("en-US", { timeZone: "Asia/Kathmandu" })} NPT. Disable this device to revoke access.`
                            : "Issue a one-time code to pair a GPS sender on this assignment."}
                        </p>
                        <button type="button" name="pair" onClick={() => submit("pair")}>
                          <Smartphone />
                          {current?.pairingExpiresAt ? "Replace code" : "Pair sender"}
                        </button>
                      </div>
                    )}
                    {device && !canPair && (
                      <small>Save an enabled, assigned device before pairing a sender.</small>
                    )}
                  </>
                )}
                {existing && (
                  <div className="aa-actions">
                    {device && (
                      <button type="button" name="rotate" onClick={() => submit("rotate")}>
                        <KeyRound />
                        Rotate token
                      </button>
                    )}
                    <button
                      type="button"
                      className="aa-danger"
                      name="delete"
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
            {error && (
              <p role="alert" tabIndex={-1}>
                {error}
              </p>
            )}
            <div className="aa-footer">
              <button type="button" onClick={cancel}>
                {confirm ? "Back" : "Cancel"}
              </button>
              <button type="submit" className={confirm === "delete" ? "aa-delete" : "aa-primary"}>
                {pending
                  ? "Working…"
                  : confirm === "delete"
                    ? "Confirm deletion"
                    : confirm === "pair" || browser
                      ? "Get pairing code"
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
        To use a mounted phone instead, edit this device and select <strong>Pair sender</strong>.
        Claiming a code revokes this token.
      </p>
      <div className="aa-footer">
        <button type="button" className="aa-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
