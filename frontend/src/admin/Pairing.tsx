import type { Fleet, PairingCode } from "@aayo/transit";
import { ExternalLink } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { useNetwork } from "../rider/network";
import { remoteSite } from "../suggestions/links";

type Props = {
  id: string;
  vehicleId: string;
  code: PairingCode;
  fleet: Fleet;
  pending: boolean;
  error: string;
  cancel: () => void;
  renew: () => void;
  done: () => void;
  refresh: () => Promise<unknown>;
};

const clock = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kathmandu", timeStyle: "medium" });

export function Pairing({
  id,
  vehicleId,
  code,
  fleet,
  pending,
  error,
  cancel,
  renew,
  done,
  refresh,
}: Props) {
  const { network } = useNetwork();
  const url = new URL("/tracker", window.location.origin);
  const local = !remoteSite(network.demo);
  const vehicle = fleet.vehicles.find((v) => v.id === vehicleId);
  const route = network.routes.find((r) => r.id === vehicle?.routeId);
  const recipient = fleet.devices.find((d) => d.id === id);
  const [initialTime] = useState(fleet.time);
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((code.expiresAt - now) / 1000));
  // A pending response can arrive just before the refresh which includes it.
  const changed =
    fleet.time > initialTime &&
    (recipient?.revision !== code.revision || recipient.pairingExpiresAt !== code.expiresAt);
  const paired =
    recipient?.senderExpiresAt &&
    recipient.revision !== code.revision &&
    recipient.vehicleId === vehicleId;
  const waiting = seconds > 0 && !changed;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [refresh, waiting]);
  return (
    <div className="aa-pair">
      <div>
        <strong>
          {vehicle?.name ?? vehicleId}
          {route ? ` · ${route.code}` : ""}
        </strong>
        <small>
          Vehicle {vehicleId} · Device {id}
        </small>
      </div>
      {waiting ? (
        <>
          {local ? (
            <p>
              Local review only. Open the sender on this computer. A separate phone needs a trusted
              HTTPS installation.
            </p>
          ) : (
            <>
              <p>
                Scan to open the sender on the fleet phone. The QR contains only the public address.
              </p>
              <QRCodeSVG
                className="aa-qr"
                role="img"
                aria-label="GPS sender address"
                value={url.href}
                marginSize={4}
                level="M"
                size={168}
              />
            </>
          )}
          <a href="/tracker" target="_blank" rel="noreferrer">
            {url.host}/tracker <ExternalLink />
          </a>
          <div className="aa-code-box">
            <small>Private one-time code</small>
            <code dir="ltr">
              {code.code.slice(0, 5)} {code.code.slice(5)}
            </code>
            <small>
              Expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} ·{" "}
              {clock.format(code.expiresAt)} NPT
            </small>
          </div>
          <p>
            Enter the code, check the vehicle and route, then select <strong>Start sharing</strong>{" "}
            while parked. Closing this dialog leaves the code valid until expiry.
          </p>
        </>
      ) : paired ? (
        <div className="aa-guide" role="status">
          <strong>Sender paired</strong>
          <p>
            {recipient.lastFix
              ? `Last fix: ${clock.format(recipient.lastFix)} NPT.`
              : "Waiting for the first GPS fix."}{" "}
            Check the feed in Devices.
          </p>
        </div>
      ) : (
        <p role="status">
          {seconds === 0
            ? "Code expired."
            : "Code no longer active. Check the assignment in Devices."}
        </p>
      )}
      {error && (
        <p role="alert" tabIndex={-1}>
          {error}
        </p>
      )}
      <div className="aa-footer">
        {waiting ? (
          <button type="button" className="aa-danger" disabled={pending} onClick={cancel}>
            Cancel code
          </button>
        ) : (
          !seconds &&
          recipient?.revision === code.revision &&
          !recipient.pairingExpiresAt && (
            <button type="button" disabled={pending} onClick={renew}>
              New code
            </button>
          )
        )}
        <button type="button" className="aa-primary" disabled={pending} onClick={done}>
          Done
        </button>
      </div>
    </div>
  );
}
