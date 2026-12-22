import type { Fleet, Network } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { LogOut, Map as MapIcon, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useAccount } from "../rider/account";
import { request, SessionExpired } from "./api";
import { Dashboard } from "./Dashboard";
import "./admin.css";

function signedOut() {
  window.location.replace("/login?next=%2Fadmin");
}

export default function Admin({ network }: { network: Network }) {
  const { logout } = useAccount();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fleet = useQuery({
    queryKey: ["admin", "fleet"],
    queryFn: ({ signal }) => request<Fleet>("fleet", "GET", undefined, { signal }),
    refetchInterval: 10_000,
    gcTime: 0,
    retry: false,
  });
  const expired = fleet.error instanceof SessionExpired;
  useEffect(() => {
    if (expired) signedOut();
  }, [expired]);
  if (expired) return null;
  async function signOut() {
    setBusy(true);
    try {
      await logout();
      signedOut();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="aayo-admin" lang="en">
      <header>
        <div className="aa-width aa-bar">
          <div className="aa-brand">
            <img src="/aayo.svg" width="32" height="32" alt="" />
            Aayo
          </div>
          <span className="aa-label">Operator</span>
          <a href="/">
            <MapIcon /> Rider map
          </a>
          <button type="button" disabled={busy} onClick={signOut}>
            <LogOut /> Sign out
          </button>
        </div>
      </header>
      <main className="aa-width">
        <a
          className="inline-flex min-h-11 items-center font-semibold text-accent"
          href="/contributions"
        >
          Review route and stop reports →
        </a>
        {error && <p role="alert">{error}</p>}
        {fleet.isPending && <p role="status">Loading fleet…</p>}
        {fleet.isError && (
          <div className="aa-retry">
            <p role="alert">
              {fleet.data && "Showing last update. "}
              {fleet.error.message}
            </p>
            <button type="button" onClick={() => fleet.refetch()}>
              <RefreshCw />
              Retry
            </button>
          </div>
        )}
        {fleet.data && (
          <Dashboard
            network={network}
            fleet={fleet.data}
            refresh={fleet.refetch}
            onExpired={signedOut}
          />
        )}
      </main>
    </div>
  );
}
